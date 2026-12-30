// Module 4B: first-day heavy vehicle inspection (the 37-item paper form). A failed item does not reject the vehicle: the
// officer sets a correction deadline; corrected and re-verified in time = cleared, deadline passed with items open = the vehicle
// is suspended (`vehicles.status`, with a marker so only a passing inspection lifts it). Clients only READ
// `firstDayInspections` (rules); every change is a callable here or the scheduled `enforceFirstDayDeadlines`.
// Notifications are a Firestore trigger (firstDayNotifications.ts), never code in these functions.
//
// Pure planners (`plan*`) decide; the port (Firestore in production, fakes in tests) runs each plan in ONE transaction together
// with the vehicle's denormalised copy, the append-only event record and the audit entry.
import { audit as makeAudit, parse, requireActiveCaller, type Deps } from './core.js'
import { dateKey as computeDateKey, DEFAULT_TIMEZONE, isValidTimezone } from './dates.js'
import { fail, failWith } from './errors.js'
import { isoFromDateKey } from './expiry.js'
import {
  correctionHoursFor,
  evaluateInspection,
  expiredDocuments,
  extensionOk,
  isFinalStatus,
  isOpenStatus,
  isPassedStatus,
  settingsOf,
  type Answer,
  type CorrectionStatus,
  type DocumentFailure,
  type FirstDaySettings,
  type FirstDayStatus,
} from './firstDayLogic.js'
import { defaultFirstDayTemplate, type FirstDayTemplate, type TemplateItemDef } from './firstDayTemplate.js'
import {
  cancelInspectionSchema,
  deleteDraftSchema,
  reactivateVehicleSchema,
  draftSchema,
  extendDeadlineSchema,
  markCorrectedSchema,
  submitSchema,
  updateTemplateSchema,
  verifyCorrectionsSchema,
  type DraftInput,
} from './firstDaySchemas.js'
import { logError, logInfo } from './logger.js'
import { can, type Action } from './permissions.js'
import type { AuditEntry, Caller, DriverData, Role, TenantData, VehicleData } from './types.js'

// ---- Data -------------------------------------------------------------------------------------

export interface FirstDayAnswer {
  answer: Answer
  note?: string
  photoPaths?: string[]
}

export interface FirstDayCorrection {
  status: CorrectionStatus
  fixNote?: string
  fixPhotoPaths?: string[]
  fixedBy?: { uid: string; name: string }
  fixedAt?: number
  verifiedBy?: { uid: string; name: string }
  verifiedAt?: number
  verifyNote?: string
}

/** `firstDayInspections/{fdi_…}`. Times are milliseconds. The tenant column is `tenantId` like everywhere else in the app. */
export interface FirstDayInspectionData {
  tenantId: string
  templateId: string
  templateVersion: number
  type: 'first_day'
  referenceNo: string
  /** `YYYY-MM-DD` in the company timezone: set by the server, never by the officer. */
  inspectionDate: string
  vehicleId: string
  contractorId: string
  driverId: string | null
  /** Header values: the vehicle and driver records, copied at inspection time. */
  equipmentNo: string
  plate: string
  location: string
  section: string
  capacity: string
  fitnessCertNo: string
  fitnessCertPhotoPath: string | null
  revenueLicenceExpiry: string | null
  insuranceExpiry: string | null
  driverLicenceNo: string | null
  driverLicenceExpiry: string | null
  answers: Record<string, FirstDayAnswer>
  failedItemIds: string[]
  corrections: Record<string, FirstDayCorrection>
  result: 'pass' | 'fail' | null
  status: FirstDayStatus
  hasCriticalFailure: boolean
  documentFailures: DocumentFailure[]
  correctionDeadline: number | null
  deadlineExtensions: { by: { uid: string; name: string }; reason: string; from: number; to: number; at: number }[]
  reminderSent: boolean
  /** How many times the officer was asked to re-verify; part of the notification id so each round is announced once. */
  correctionRound: number
  /** True while this inspection's failure keeps the vehicle suspended (`vehicles.inspectionSuspension`). */
  suspensionActive: boolean
  /** Set when the suspension was lifted by hand (`reactivateVehicle`). */
  suspensionLiftedAt?: number
  parentInspectionId: string | null
  inspectorId: string
  inspectorRole: Role
  inspectorName: string
  inspectorDesignation: string
  inspectorSignaturePath: string | null
  contractorRepName: string
  contractorRepDesignation: string
  contractorRepSignaturePath: string | null
  cancelReason?: string
  createdAt: number
  submittedAt: number | null
  closedAt: number | null
  updatedAt: number
  /** The last person who changed it (`system` for the schedule): the notification trigger never tells them about their own change. */
  updatedBy: string
}

export type FirstDayRecord = FirstDayInspectionData & { id: string }

export interface FirstDayEvent {
  type: string
  actorId: string
  payload: Record<string, string | number | boolean | null | string[]>
}

export interface VehicleFirstDayPatch {
  status?: 'active' | 'suspended'
  firstDayInspection?: NonNullable<VehicleData['firstDayInspection']> | null
  inspectionSuspension?: { inspectionId: string; at: number } | null
}

export interface FirstDayWrite {
  record: FirstDayInspectionData
  events: FirstDayEvent[]
  audit?: AuditEntry
  vehicle?: VehicleFirstDayPatch
  /** The plan used the serial it was given: the port stores it as the year's counter. */
  consumeSerial?: boolean
}

export type FirstDayOutcome = { kind: 'write'; write: FirstDayWrite } | { kind: 'noop'; record: FirstDayInspectionData }

export interface FirstDayCtx {
  current: FirstDayInspectionData | null
  vehicle: VehicleData | null
  /** The vehicle's current inspection (the pointer), when it is another record than `current`. */
  vehicleCurrent: FirstDayRecord | null
  /** The next reference number for the year (`INS-YYYY-00001`). */
  serial: number
}

export interface FirstDayPort {
  listTenants(): Promise<{ id: string; data: TenantData }[]>
  getTemplate(tenantId: string): Promise<FirstDayTemplate | null>
  /** `create()`: false when it already exists. */
  createTemplate(template: FirstDayTemplate): Promise<boolean>
  /** ONE transaction: refuses (false) when the stored version is not `expectedVersion`. */
  saveTemplate(p: { template: FirstDayTemplate; expectedVersion: number; audit: AuditEntry }): Promise<boolean>
  getInspection(id: string): Promise<FirstDayRecord | null>
  /**
   * ONE transaction: reads the record, the vehicle (`vehicleId`, else the record's), the vehicle's current inspection and the
   * year's counter, hands them to `plan` (pure; throws HttpsError to refuse) and writes the record, the event records, the
   * vehicle patch and the audit entry together.
   */
  writeTx(p: { id: string; tenantId: string; vehicleId?: string; year: string; plan: (ctx: FirstDayCtx) => FirstDayOutcome | null }): Promise<FirstDayOutcome | null>
  /** Ids of this tenant's `failed_open` inspections whose deadline is at or before `deadlineAtOrBefore`, soonest first. */
  listOpenDue(tenantId: string, deadlineAtOrBefore: number, limit: number): Promise<string[]>
  /**
   * ONE transaction: reads the record, lets `plan` refuse (throws) or return the audit entry, then deletes the record and writes
   * the audit entry. The record's events and its photo folder are removed afterwards. false = no such record.
   */
  deleteDraft(p: { id: string; tenantId: string; plan: (current: FirstDayRecord) => AuditEntry }): Promise<boolean>
}

// ---- Shared helpers ------------------------------------------------------------------------------

const HOUR = 3_600_000
export const FIRST_DAY_BATCH = 200

function requireCan(caller: Caller, action: Action): void {
  if (!can(caller.role, action)) throw fail('permission-denied', 'forbidden', 'You are not allowed to do that')
}

const timezoneOf = (tenant: TenantData | null): string =>
  tenant?.timezone && isValidTimezone(tenant.timezone) ? tenant.timezone : DEFAULT_TIMEZONE

const missing = () => fail('not-found', 'inspection-not-found', 'Inspection not found')

/** A supervisor sees their own contractor's inspections only; anything else looks like a missing record. */
function inScope(caller: Caller, r: { tenantId: string; contractorId: string }): boolean {
  return r.tenantId === caller.tenantId && (caller.role !== 'supervisor' || (caller.contractorId !== null && r.contractorId === caller.contractorId))
}

/** The only place an inspection photo or signature may live: this inspection's folder. Storage rules accept the same folder. */
export const firstDayFolder = (tenantId: string, inspectionId: string): string => `tenants/${tenantId}/firstDay/${inspectionId}/`

function assertPaths(tenantId: string, inspectionId: string, paths: (string | null | undefined)[]): void {
  const folder = firstDayFolder(tenantId, inspectionId)
  for (const p of paths) {
    if (p == null) continue
    if (!p.startsWith(folder) || p.includes('..') || p.length > 200 || p.slice(folder.length).includes('/')) {
      throw fail('invalid-argument', 'inspection-evidence-invalid', 'Invalid photo')
    }
  }
}

const allPhotoPaths = (answers: Record<string, { photoPaths?: string[] | undefined }>): string[] => Object.values(answers).flatMap((a) => a.photoPaths ?? [])

const tzAndToday = (tenant: TenantData | null, nowMs: number): { today: string; year: string } => {
  const today = isoFromDateKey(computeDateKey(timezoneOf(tenant), new Date(nowMs)))
  return { today, year: today.slice(0, 4) }
}

const referenceNo = (year: string, serial: number): string => `INS-${year}-${String(serial).padStart(5, '0')}`

/** The vehicle's copy after a change to the inspection it points at. */
const pointer = (id: string, status: FirstDayStatus, deadline: number | null, at: number): NonNullable<VehicleData['firstDayInspection']> => ({
  inspectionId: id,
  status,
  correctionDeadline: deadline,
  at,
})

async function loadTemplate(port: FirstDayPort, tenantId: string): Promise<FirstDayTemplate> {
  const stored = await port.getTemplate(tenantId)
  return stored ?? defaultFirstDayTemplate(tenantId, 0)
}

const toEvalItems = (items: TemplateItemDef[]) => items.map(({ id, order, passAnswer, allowNA, critical, requiresEvidenceOnFail }) => ({ id, order, passAnswer, allowNA, critical, requiresEvidenceOnFail }))

const openLike = (c: FirstDayCorrection | undefined): boolean => c?.status === 'open' || c?.status === 'failed_again'

// ---- Templates -----------------------------------------------------------------------------------

/** The company's template; the defaults are stored on first use (so every later inspection points at a stored version). */
export async function getFirstDayTemplate(deps: Deps, port: FirstDayPort, caller: Caller): Promise<FirstDayTemplate> {
  requireCan(caller, 'firstDay.template.view')
  await requireActiveCaller(deps, caller)
  const stored = await port.getTemplate(caller.tenantId)
  if (stored) return stored
  const fresh = defaultFirstDayTemplate(caller.tenantId, deps.now() * 1000)
  await port.createTemplate(fresh)
  return (await port.getTemplate(caller.tenantId)) ?? fresh
}

export async function updateFirstDayTemplate(deps: Deps, port: FirstDayPort, caller: Caller, raw: unknown): Promise<{ version: number }> {
  const input = parse(updateTemplateSchema, raw)
  requireCan(caller, 'firstDay.template.manage')
  await requireActiveCaller(deps, caller)
  const base = await loadTemplate(port, caller.tenantId)
  if (base.version !== input.expectedVersion) throw fail('failed-precondition', 'request-conflict', 'Settings changed. Reload and try again.')
  const flags = new Map(input.items.map((i) => [i.id, i]))
  if (flags.size !== input.items.length || flags.size !== base.items.length || base.items.some((i) => !flags.has(i.id))) {
    throw fail('invalid-argument', 'invalid-input', 'Invalid request')
  }
  const keys = input.locations.map((l) => l.toLowerCase())
  if (new Set(keys).size !== keys.length) throw fail('invalid-argument', 'invalid-input', 'Invalid request')
  const sectionKeys = input.sections.map((l) => l.toLowerCase())
  if (new Set(sectionKeys).size !== sectionKeys.length) throw fail('invalid-argument', 'invalid-input', 'Invalid request')
  const settings = settingsOf(input.settings)
  if (input.settings.defaultCorrectionHours > input.settings.maxCorrectionHours) throw fail('invalid-argument', 'invalid-input', 'Invalid request')
  const next: FirstDayTemplate = {
    ...base,
    version: base.version + 1,
    items: base.items.map((i) => {
      const f = flags.get(i.id)
      return f ? { ...i, critical: f.critical, allowNA: f.allowNA, requiresEvidenceOnFail: f.requiresEvidenceOnFail } : i
    }),
    locations: input.locations,
    sections: input.sections,
    settings,
    updatedAt: deps.now() * 1000,
    updatedBy: caller.uid,
  }
  const ok = await port.saveTemplate({
    template: next,
    expectedVersion: input.expectedVersion,
    audit: makeAudit(caller, 'firstDay.template.update', next.tenantId, { version: next.version, critical: next.items.filter((i) => i.critical).length }, 'inspection'),
  })
  if (!ok) throw fail('failed-precondition', 'request-conflict', 'Settings changed. Reload and try again.')
  return { version: next.version }
}

// ---- Draft and submit ----------------------------------------------------------------------------

interface Env {
  caller: Caller
  actorName: string
  nowMs: number
  today: string
  year: string
  template: FirstDayTemplate
  settings: FirstDaySettings
  driver: (DriverData & { id: string }) | null
}

const driverFor = async (deps: Deps, vehicle: VehicleData, tenantId: string, wanted: string | undefined): Promise<(DriverData & { id: string }) | null> => {
  const id = wanted ?? vehicle.assignedDriverIds[0]
  if (!id) return null
  // Only a driver assigned to this vehicle can be named on its form; anything else is dropped, not trusted.
  if (!vehicle.assignedDriverIds.includes(id)) throw fail('invalid-argument', 'driver-not-assigned', 'This driver is not assigned to the vehicle')
  const d = await deps.data.getDriver(id)
  return d && d.tenantId === tenantId ? { ...d, id } : null
}

function mergeAnswers(template: FirstDayTemplate, answers: DraftInput['answers']): Record<string, FirstDayAnswer> {
  const known = new Set(template.items.map((i) => i.id))
  const out: Record<string, FirstDayAnswer> = {}
  for (const [id, a] of Object.entries(answers)) {
    if (!known.has(id)) continue
    out[id] = { answer: a.answer, ...(a.note ? { note: a.note } : {}), ...(a.photoPaths && a.photoPaths.length > 0 ? { photoPaths: a.photoPaths } : {}) }
  }
  return out
}

/** The header and answers of a draft, from the form and the server's own records. Throws for a vehicle or paths that are not allowed. */
function buildDraft(input: DraftInput, ctx: FirstDayCtx, env: Env): FirstDayInspectionData {
  const { caller, nowMs } = env
  const vehicle = ctx.vehicle
  if (!vehicle || vehicle.tenantId !== caller.tenantId) throw fail('not-found', 'vehicle-not-found', 'Vehicle not found')
  if (caller.role === 'supervisor' && vehicle.contractorId !== caller.contractorId) throw fail('not-found', 'vehicle-not-found', 'Vehicle not found')
  const current = ctx.current
  if (current && (current.tenantId !== caller.tenantId || current.vehicleId !== input.vehicleId || current.inspectorId !== caller.uid)) {
    throw fail('already-exists', 'request-conflict', 'This request was already used')
  }
  if (current && current.status !== 'draft') throw fail('failed-precondition', 'inspection-not-draft', 'This inspection was already submitted')
  if (ctx.vehicleCurrent && isOpenStatus(ctx.vehicleCurrent.status)) {
    throw failWith('failed-precondition', 'inspection-open', 'This vehicle has an inspection with open issues', { inspectionId: ctx.vehicleCurrent.id })
  }
  const answers = mergeAnswers(env.template, input.answers)
  assertPaths(caller.tenantId, input.inspectionId, [...allPhotoPaths(answers), input.fitnessCertPhotoPath, input.inspectorSignaturePath, input.contractorRepSignaturePath])
  const driver = env.driver
  const ref = input.referenceNo?.trim() || current?.referenceNo || referenceNo(env.year, ctx.serial)
  return {
    tenantId: caller.tenantId,
    templateId: env.template.tenantId + '_first_day',
    templateVersion: env.template.version,
    type: 'first_day',
    referenceNo: ref,
    inspectionDate: env.today,
    vehicleId: input.vehicleId,
    contractorId: vehicle.contractorId,
    driverId: driver?.id ?? null,
    equipmentNo: vehicle.plateNo,
    plate: vehicle.plateNo,
    location: input.location,
    section: input.section,
    capacity: input.capacity,
    fitnessCertNo: input.fitnessCertNo,
    fitnessCertPhotoPath: input.fitnessCertPhotoPath ?? null,
    revenueLicenceExpiry: vehicle.registrationExpiry ?? null,
    insuranceExpiry: vehicle.insuranceExpiry ?? null,
    driverLicenceNo: driver?.licenseNo ?? null,
    driverLicenceExpiry: driver?.licenseExpiry ?? null,
    answers,
    failedItemIds: [],
    corrections: {},
    result: null,
    status: 'draft',
    hasCriticalFailure: false,
    documentFailures: [],
    correctionDeadline: null,
    deadlineExtensions: [],
    reminderSent: false,
    correctionRound: 0,
    suspensionActive: false,
    parentInspectionId: null,
    inspectorId: caller.uid,
    inspectorRole: caller.role,
    inspectorName: env.actorName,
    inspectorDesignation: input.inspectorDesignation,
    inspectorSignaturePath: input.inspectorSignaturePath ?? null,
    contractorRepName: input.contractorRepName,
    contractorRepDesignation: input.contractorRepDesignation,
    contractorRepSignaturePath: input.contractorRepSignaturePath ?? null,
    createdAt: current?.createdAt ?? nowMs,
    submittedAt: null,
    closedAt: null,
    updatedAt: nowMs,
    updatedBy: caller.uid,
  }
}

export function planDraft(input: DraftInput, ctx: FirstDayCtx, env: Env): FirstDayOutcome {
  const record = buildDraft(input, ctx, env)
  return {
    kind: 'write',
    write: {
      record,
      events: ctx.current ? [] : [{ type: 'draft_created', actorId: env.caller.uid, payload: { vehicleId: input.vehicleId } }],
      consumeSerial: !ctx.current && !input.referenceNo?.trim(),
    },
  }
}

/** What a submitted inspection leaves on the vehicle: its pointer, a suspension, or the lifting of an earlier inspection suspension. */
function vehicleAfter(vehicle: VehicleData | null, id: string, status: FirstDayStatus, deadline: number | null, at: number, suspend: boolean): { patch: VehicleFirstDayPatch; suspended: boolean } {
  const patch: VehicleFirstDayPatch = { firstDayInspection: pointer(id, status, deadline, at) }
  let suspended = false
  if (suspend && vehicle?.status === 'active') {
    // Only a vehicle that was active is suspended by the inspection; one an admin already suspended stays the admin's call.
    patch.status = 'suspended'
    patch.inspectionSuspension = { inspectionId: id, at }
    suspended = true
  } else if (isPassedStatus(status) && vehicle?.status === 'suspended' && vehicle.inspectionSuspension) {
    patch.status = 'active'
    patch.inspectionSuspension = null
  }
  return { patch, suspended }
}

export interface SubmitResult {
  inspectionId: string
  referenceNo: string
  status: FirstDayStatus
  result: 'pass' | 'fail'
  failedItemIds: string[]
  correctionDeadline: number | null
  suspended: boolean
}

const resultOf = (r: FirstDayInspectionData): SubmitResult => ({
  inspectionId: '',
  referenceNo: r.referenceNo,
  status: r.status,
  result: r.result ?? 'pass',
  failedItemIds: r.failedItemIds,
  correctionDeadline: r.correctionDeadline,
  suspended: r.suspensionActive,
})

export function planSubmit(id: string, input: DraftInput & { correctionHours?: number | undefined }, ctx: FirstDayCtx, env: Env): FirstDayOutcome {
  const { caller, nowMs, template, settings } = env
  // A retry of a call that already went through (same id, same officer, same vehicle) returns what was stored.
  if (ctx.current && ctx.current.status !== 'draft') {
    const c = ctx.current
    if (c.tenantId === caller.tenantId && c.inspectorId === caller.uid && c.vehicleId === input.vehicleId && c.submittedAt !== null) return { kind: 'noop', record: c }
    throw fail('already-exists', 'request-conflict', 'This request was already used')
  }
  const draft = buildDraft(input, ctx, env)
  // Typed name is required even when the signature is skipped.
  if (draft.contractorRepName.trim().length < 2) throw fail('invalid-argument', 'inspection-name-required', 'Enter the contractor in-charge name')

  const evaluation = evaluateInspection(toEvalItems(template.items), draft.answers)
  if (evaluation.errors.length > 0) {
    throw failWith('invalid-argument', 'inspection-incomplete', 'The form is not complete', {
      errorItems: evaluation.errors.slice(0, 40).map((e) => `${e.itemId}:${e.code}`).join(','),
    })
  }
  const documentFailures = expiredDocuments(
    { revenueLicenceExpiry: draft.revenueLicenceExpiry, insuranceExpiry: draft.insuranceExpiry, driverLicenceExpiry: draft.driverLicenceExpiry },
    env.today,
  )
  const failed = evaluation.result === 'fail' || documentFailures.length > 0
  // Expired documents and (when the company flagged them) critical items give NO correction period.
  const immediate = documentFailures.length > 0 || evaluation.hasCriticalFailure

  let status: FirstDayStatus = 'passed'
  let deadline: number | null = null
  if (failed && immediate) {
    status = 'suspended_uncorrected'
  } else if (failed) {
    const hours = correctionHoursFor(input.correctionHours, settings)
    if (hours === null) throw fail('invalid-argument', 'inspection-deadline-invalid', 'That correction period is not allowed')
    status = 'failed_open'
    deadline = nowMs + hours * HOUR
  }

  // A new inspection of a suspended vehicle continues the one that suspended it.
  const prior = ctx.vehicleCurrent ?? null
  const parent = prior && prior.status === 'suspended_uncorrected' ? prior.id : null
  const { patch, suspended } = vehicleAfter(ctx.vehicle, id, status, deadline, nowMs, status === 'suspended_uncorrected')
  const record: FirstDayInspectionData = {
    ...draft,
    failedItemIds: evaluation.failedItemIds,
    corrections: Object.fromEntries(evaluation.failedItemIds.map((i) => [i, { status: 'open' as const }])),
    result: failed ? 'fail' : 'pass',
    status,
    hasCriticalFailure: evaluation.hasCriticalFailure,
    documentFailures,
    correctionDeadline: deadline,
    suspensionActive: suspended,
    parentInspectionId: parent,
    submittedAt: nowMs,
    closedAt: isFinalStatus(status) ? nowMs : null,
  }
  const type = status === 'passed' ? 'passed' : status === 'failed_open' ? 'failed' : documentFailures.length > 0 ? 'documents_expired' : 'critical_failure'
  return {
    kind: 'write',
    write: {
      record,
      events: [
        ...(ctx.current ? [] : [{ type: 'draft_created', actorId: caller.uid, payload: { vehicleId: input.vehicleId } }]),
        {
          type,
          actorId: caller.uid,
          payload: { failedItemIds: record.failedItemIds, documentFailures, correctionDeadline: deadline, suspended },
        },
      ],
      audit: makeAudit(caller, 'firstDay.submit', id, { vehicleId: input.vehicleId, status, failed: record.failedItemIds.length, suspended }, 'inspection'),
      vehicle: patch,
      consumeSerial: !ctx.current && !input.referenceNo?.trim(),
    },
  }
}

async function envFor(deps: Deps, port: FirstDayPort, caller: Caller, vehicleId: string | undefined, wantedDriver: string | undefined): Promise<Env & { vehicle: VehicleData | null }> {
  const actor = await requireActiveCaller(deps, caller)
  const nowMs = deps.now() * 1000
  const [tenant, template, vehicle] = await Promise.all([
    deps.data.getTenant(caller.tenantId),
    loadTemplate(port, caller.tenantId),
    vehicleId ? deps.data.getVehicle(vehicleId) : Promise.resolve(null),
  ])
  const { today, year } = tzAndToday(tenant, nowMs)
  const driver = vehicle && vehicle.tenantId === caller.tenantId ? await driverFor(deps, vehicle, caller.tenantId, wantedDriver) : null
  return { caller, actorName: actor.name, nowMs, today, year, template, settings: settingsOf(template.settings), driver, vehicle }
}

export async function saveInspectionDraft(deps: Deps, port: FirstDayPort, caller: Caller, raw: unknown): Promise<{ inspectionId: string; referenceNo: string }> {
  const input = parse(draftSchema, raw)
  requireCan(caller, 'firstDay.create')
  const env = await envFor(deps, port, caller, input.vehicleId, input.driverId)
  let reference = ''
  await port.writeTx({
    id: input.inspectionId,
    tenantId: caller.tenantId,
    vehicleId: input.vehicleId,
    year: env.year,
    plan: (ctx) => {
      const out = planDraft(input, ctx, env)
      if (out.kind === 'write') reference = out.write.record.referenceNo
      return out
    },
  })
  return { inspectionId: input.inspectionId, referenceNo: reference }
}

export async function submitInspection(deps: Deps, port: FirstDayPort, caller: Caller, raw: unknown): Promise<SubmitResult> {
  const input = parse(submitSchema, raw)
  requireCan(caller, 'firstDay.create')
  const env = await envFor(deps, port, caller, input.vehicleId, input.driverId)
  const out = await port.writeTx({
    id: input.inspectionId,
    tenantId: caller.tenantId,
    vehicleId: input.vehicleId,
    year: env.year,
    plan: (ctx) => planSubmit(input.inspectionId, input, ctx, env),
  })
  if (!out) throw fail('internal', 'internal', 'Could not save the inspection')
  const record = out.kind === 'write' ? out.write.record : out.record
  return { ...resultOf(record), inspectionId: input.inspectionId }
}

// ---- Corrections ---------------------------------------------------------------------------------

/** The record a correction call works on; another tenant's or contractor's looks missing. */
function ownRecord(caller: Caller, current: FirstDayInspectionData | null): FirstDayInspectionData {
  if (!current || !inScope(caller, current)) throw missing()
  return current
}

export function planMarkCorrected(id: string, input: { items: { itemId: string; fixNote: string; fixPhotoPaths: string[] }[] }, ctx: FirstDayCtx, env: Pick<Env, 'caller' | 'actorName' | 'nowMs'>): FirstDayOutcome {
  const { caller, nowMs } = env
  const r = ownRecord(caller, ctx.current)
  if (r.status !== 'failed_open') throw failWith('failed-precondition', 'inspection-wrong-status', 'This inspection is not waiting for corrections', { status: r.status })
  if (r.correctionDeadline !== null && r.correctionDeadline <= nowMs) throw fail('failed-precondition', 'inspection-deadline-passed', 'The correction deadline has passed')
  const corrections = { ...r.corrections }
  const by = { uid: caller.uid, name: env.actorName }
  for (const item of input.items) {
    if (!r.failedItemIds.includes(item.itemId) || !openLike(corrections[item.itemId])) throw fail('failed-precondition', 'inspection-wrong-status', 'That item is not open')
    const hasFix = item.fixNote.trim().length >= 3 || item.fixPhotoPaths.length > 0
    if (!hasFix) throw fail('invalid-argument', 'notes-required', 'Say what was done or add a photo')
    assertPaths(caller.tenantId, id, item.fixPhotoPaths)
    corrections[item.itemId] = { status: 'fixed_claimed', ...(item.fixNote.trim() ? { fixNote: item.fixNote.trim() } : {}), ...(item.fixPhotoPaths.length > 0 ? { fixPhotoPaths: item.fixPhotoPaths } : {}), fixedBy: by, fixedAt: nowMs }
  }
  // The deadline only pauses once EVERY failed item is claimed; otherwise the contractor could stop the clock with one item.
  const stillOpen = r.failedItemIds.some((i) => openLike(corrections[i]))
  const status: FirstDayStatus = stillOpen ? 'failed_open' : 'correction_submitted'
  const record: FirstDayInspectionData = { ...r, corrections, status, correctionRound: status === 'correction_submitted' ? r.correctionRound + 1 : r.correctionRound, updatedAt: nowMs, updatedBy: caller.uid }
  return {
    kind: 'write',
    write: {
      record,
      events: [{ type: 'correction_claimed', actorId: caller.uid, payload: { itemIds: input.items.map((i) => i.itemId), allClaimed: !stillOpen } }],
      audit: makeAudit(caller, 'firstDay.markCorrected', id, { items: input.items.length, status }, 'inspection'),
      vehicle: followVehicle(ctx, id, record),
    },
  }
}

/** The vehicle's pointer follows the inspection it points at (a newer inspection of another record is left alone). */
function followVehicle(ctx: FirstDayCtx, id: string, record: FirstDayInspectionData): VehicleFirstDayPatch | undefined {
  if (!ctx.vehicle || ctx.vehicle.firstDayInspection?.inspectionId !== id) return undefined
  const patch: VehicleFirstDayPatch = { firstDayInspection: pointer(id, record.status, record.correctionDeadline, record.updatedAt) }
  if (isPassedStatus(record.status) && ctx.vehicle.status === 'suspended' && ctx.vehicle.inspectionSuspension) {
    patch.status = 'active'
    patch.inspectionSuspension = null
  }
  return patch
}

export function planVerify(id: string, input: { results: { itemId: string; verified: boolean; note: string }[] }, ctx: FirstDayCtx, env: Pick<Env, 'caller' | 'actorName' | 'nowMs'>): FirstDayOutcome {
  const { caller, nowMs } = env
  const r = ownRecord(caller, ctx.current)
  if (!isOpenStatus(r.status)) throw failWith('failed-precondition', 'inspection-wrong-status', 'This inspection is not waiting for verification', { status: r.status })
  const corrections = { ...r.corrections }
  const by = { uid: caller.uid, name: env.actorName }
  for (const res of input.results) {
    const c = corrections[res.itemId]
    // The inspector checks the vehicle in person: an item needs no "corrected" claim first.
    if (!r.failedItemIds.includes(res.itemId) || !c || !(c.status === 'fixed_claimed' || openLike(c))) throw fail('failed-precondition', 'inspection-wrong-status', 'That item cannot be verified')
    if (!res.verified && res.note.trim().length < 3) throw fail('invalid-argument', 'notes-required', 'Say what is still wrong')
    corrections[res.itemId] = { ...c, status: res.verified ? 'verified' : 'failed_again', verifiedBy: by, verifiedAt: nowMs, ...(res.note.trim() ? { verifyNote: res.note.trim() } : {}) }
  }
  const allVerified = r.failedItemIds.every((i) => corrections[i]?.status === 'verified')
  const anyOpen = r.failedItemIds.some((i) => openLike(corrections[i]))
  // Items that were not claimed (or failed again) put the inspection back on the deadline; claimed ones wait for the officer.
  const status: FirstDayStatus = allVerified ? 'passed_after_correction' : anyOpen ? 'failed_open' : 'correction_submitted'
  const record: FirstDayInspectionData = { ...r, corrections, status, closedAt: allVerified ? nowMs : null, updatedAt: nowMs, updatedBy: caller.uid }
  return {
    kind: 'write',
    write: {
      record,
      events: [{ type: allVerified ? 'passed_after_correction' : 'verified', actorId: caller.uid, payload: { verified: input.results.filter((x) => x.verified).map((x) => x.itemId), failedAgain: input.results.filter((x) => !x.verified).map((x) => x.itemId) } }],
      audit: makeAudit(caller, 'firstDay.verify', id, { verified: input.results.filter((x) => x.verified).length, failedAgain: input.results.filter((x) => !x.verified).length, status }, 'inspection'),
      vehicle: followVehicle(ctx, id, record),
    },
  }
}

export function planExtend(id: string, input: { hours: number; reason: string }, ctx: FirstDayCtx, env: Pick<Env, 'caller' | 'actorName' | 'nowMs' | 'settings'>): FirstDayOutcome {
  const { caller, nowMs } = env
  const r = ownRecord(caller, ctx.current)
  if (!isOpenStatus(r.status) || r.correctionDeadline === null || r.submittedAt === null) {
    throw failWith('failed-precondition', 'inspection-wrong-status', 'This inspection has no running deadline', { status: r.status })
  }
  // From the current deadline, or from now when it already passed but the schedule has not suspended the vehicle yet.
  const newDeadline = Math.max(r.correctionDeadline, nowMs) + input.hours * HOUR
  if (!extensionOk({ submittedAt: r.submittedAt, currentDeadline: r.correctionDeadline, newDeadline, nowMs }, env.settings)) {
    throw fail('invalid-argument', 'inspection-deadline-invalid', 'That extension is not allowed')
  }
  const record: FirstDayInspectionData = {
    ...r,
    correctionDeadline: newDeadline,
    // A new deadline gets its own reminder.
    reminderSent: false,
    deadlineExtensions: [...r.deadlineExtensions, { by: { uid: caller.uid, name: env.actorName }, reason: input.reason.trim(), from: r.correctionDeadline, to: newDeadline, at: nowMs }],
    updatedAt: nowMs,
    updatedBy: caller.uid,
  }
  return {
    kind: 'write',
    write: {
      record,
      events: [{ type: 'deadline_extended', actorId: caller.uid, payload: { from: r.correctionDeadline, to: newDeadline, reason: input.reason.trim() } }],
      audit: makeAudit(caller, 'firstDay.extend', id, { from: r.correctionDeadline, to: newDeadline }, 'inspection'),
      vehicle: followVehicle(ctx, id, record),
    },
  }
}

export function planCancel(id: string, input: { reason: string }, ctx: FirstDayCtx, env: Pick<Env, 'caller' | 'actorName' | 'nowMs'>): FirstDayOutcome {
  const { caller, nowMs } = env
  const r = ownRecord(caller, ctx.current)
  if (isFinalStatus(r.status)) throw failWith('failed-precondition', 'inspection-wrong-status', 'This inspection is already closed', { status: r.status })
  const record: FirstDayInspectionData = { ...r, status: 'cancelled', cancelReason: input.reason.trim(), closedAt: nowMs, updatedAt: nowMs, updatedBy: caller.uid }
  return {
    kind: 'write',
    write: {
      record,
      events: [{ type: 'cancelled', actorId: caller.uid, payload: { reason: input.reason.trim() } }],
      audit: makeAudit(caller, 'firstDay.cancel', id, { from: r.status }, 'inspection'),
      vehicle: followVehicle(ctx, id, record),
    },
  }
}

async function runOn(
  deps: Deps,
  port: FirstDayPort,
  caller: Caller,
  id: string,
  action: Action,
  plan: (ctx: FirstDayCtx, env: Env) => FirstDayOutcome,
): Promise<FirstDayRecord> {
  requireCan(caller, action)
  const env = await envFor(deps, port, caller, undefined, undefined)
  const out = await port.writeTx({ id, tenantId: caller.tenantId, year: env.year, plan: (ctx) => plan(ctx, env) })
  if (!out) throw missing()
  return { ...(out.kind === 'write' ? out.write.record : out.record), id }
}

export async function markItemsCorrected(deps: Deps, port: FirstDayPort, caller: Caller, raw: unknown): Promise<{ status: FirstDayStatus }> {
  const input = parse(markCorrectedSchema, raw)
  const r = await runOn(deps, port, caller, input.inspectionId, 'firstDay.correct', (ctx, env) => planMarkCorrected(input.inspectionId, input, ctx, env))
  return { status: r.status }
}

export async function verifyCorrections(deps: Deps, port: FirstDayPort, caller: Caller, raw: unknown): Promise<{ status: FirstDayStatus }> {
  const input = parse(verifyCorrectionsSchema, raw)
  const r = await runOn(deps, port, caller, input.inspectionId, 'firstDay.verify', (ctx, env) => planVerify(input.inspectionId, input, ctx, env))
  return { status: r.status }
}

export async function extendCorrectionDeadline(deps: Deps, port: FirstDayPort, caller: Caller, raw: unknown): Promise<{ correctionDeadline: number | null }> {
  const input = parse(extendDeadlineSchema, raw)
  const r = await runOn(deps, port, caller, input.inspectionId, 'firstDay.extend', (ctx, env) => planExtend(input.inspectionId, input, ctx, env))
  return { correctionDeadline: r.correctionDeadline }
}

export async function cancelInspection(deps: Deps, port: FirstDayPort, caller: Caller, raw: unknown): Promise<{ status: FirstDayStatus }> {
  const input = parse(cancelInspectionSchema, raw)
  const r = await runOn(deps, port, caller, input.inspectionId, 'firstDay.cancel', (ctx, env) => planCancel(input.inspectionId, input, ctx, env))
  return { status: r.status }
}

/**
 * Lifts the suspension an uncorrected inspection caused, once the problems were fixed on site. Admin or Safety Officer, note
 * required. The inspection holds the vehicle while its suspension is active OR the vehicle still points at it (older records
 * and hand-edited vehicles have no active suspension, yet the gate reads the pointer). A manual suspension (no inspection
 * marker) and a newer inspection's pointer stay. Clearing the pointer stops the suspended result holding the gate.
 */
export function planReactivate(id: string, input: { note: string }, ctx: FirstDayCtx, env: Pick<Env, 'caller' | 'actorName' | 'nowMs'>): FirstDayOutcome {
  const { caller, nowMs } = env
  const r = ownRecord(caller, ctx.current)
  const v = ctx.vehicle
  const pointed = v?.firstDayInspection?.inspectionId === id
  if (r.status !== 'suspended_uncorrected' || !(r.suspensionActive || pointed)) {
    throw failWith('failed-precondition', 'inspection-wrong-status', 'This inspection is not holding a suspension', { status: r.status })
  }
  const marker = v?.inspectionSuspension
  const clearsMarker = Boolean(marker) && (pointed || marker?.inspectionId === id)
  const lifts = clearsMarker && v?.status === 'suspended'
  const patch: VehicleFirstDayPatch = {
    ...(lifts ? { status: 'active' as const } : {}),
    ...(clearsMarker ? { inspectionSuspension: null } : {}),
    ...(pointed ? { firstDayInspection: null } : {}),
  }
  const note = input.note.trim()
  const record: FirstDayInspectionData = { ...r, suspensionActive: false, suspensionLiftedAt: nowMs, updatedAt: nowMs, updatedBy: caller.uid }
  return {
    kind: 'write',
    write: {
      record,
      events: [{ type: 'reactivated', actorId: caller.uid, payload: { note, vehicleLifted: lifts } }],
      audit: makeAudit(caller, 'firstDay.reactivate', id, { vehicleLifted: lifts }, 'inspection'),
      ...(Object.keys(patch).length > 0 ? { vehicle: patch } : {}),
    },
  }
}

export async function reactivateVehicle(deps: Deps, port: FirstDayPort, caller: Caller, raw: unknown): Promise<{ ok: true }> {
  const input = parse(reactivateVehicleSchema, raw)
  await runOn(deps, port, caller, input.inspectionId, 'firstDay.reactivate', (ctx, env) => planReactivate(input.inspectionId, input, ctx, env))
  return { ok: true }
}

/** Removes a draft for good (nothing was submitted, so nothing else refers to it). Anyone who may create inspections, own contractor only. */
export async function deleteInspectionDraft(deps: Deps, port: FirstDayPort, caller: Caller, raw: unknown): Promise<{ ok: true }> {
  const input = parse(deleteDraftSchema, raw)
  requireCan(caller, 'firstDay.delete')
  await envFor(deps, port, caller, undefined, undefined)
  const found = await port.deleteDraft({
    id: input.inspectionId,
    tenantId: caller.tenantId,
    plan: (r) => {
      if (!inScope(caller, r)) throw missing()
      if (r.status !== 'draft') throw failWith('failed-precondition', 'inspection-wrong-status', 'Only a draft can be deleted', { status: r.status })
      return makeAudit(caller, 'firstDay.deleteDraft', input.inspectionId, { vehicleId: r.vehicleId }, 'inspection')
    },
  })
  if (!found) throw missing()
  return { ok: true }
}

// ---- Scheduled enforcement ----------------------------------------------------------------------

const systemAudit = (tenantId: string, action: string, id: string, meta: Record<string, string | number | boolean | null>): AuditEntry => ({
  tenantId,
  action,
  actorUid: 'system',
  actorRole: 'system',
  targetType: 'inspection',
  targetId: id,
  meta,
})

/**
 * The deadline rule for one inspection, re-read inside the transaction (so an extension, a correction or a cancellation that
 * landed in between wins). Overdue and still `failed_open` = suspended; inside the reminder window and not reminded = reminded.
 * `correction_submitted` never suspends: a slow re-verification is the officer's delay, not the contractor's.
 */
export function planEnforcement(id: string, ctx: FirstDayCtx, nowMs: number, settings: FirstDaySettings): FirstDayOutcome | null {
  const r = ctx.current
  if (!r || r.status !== 'failed_open' || r.correctionDeadline === null) return null
  if (r.correctionDeadline <= nowMs) {
    const { patch, suspended } = vehicleAfter(ctx.vehicle, id, 'suspended_uncorrected', null, nowMs, true)
    const openItems = r.failedItemIds.filter((i) => openLike(r.corrections[i]))
    return {
      kind: 'write',
      write: {
        record: { ...r, status: 'suspended_uncorrected', suspensionActive: suspended, closedAt: nowMs, updatedAt: nowMs, updatedBy: 'system' },
        events: [{ type: 'auto_suspended', actorId: 'system', payload: { openItems, suspended } }],
        audit: systemAudit(r.tenantId, 'firstDay.autoSuspend', id, { vehicleId: r.vehicleId, openItems: openItems.length, suspended }),
        // Only the vehicle's own pointer is rewritten (a newer inspection of the same vehicle keeps its pointer).
        vehicle: ctx.vehicle?.firstDayInspection?.inspectionId === id ? patch : undefined,
      },
    }
  }
  if (!r.reminderSent && r.correctionDeadline - nowMs <= settings.reminderHoursBeforeDeadline * HOUR) {
    return {
      kind: 'write',
      write: {
        record: { ...r, reminderSent: true, updatedAt: nowMs, updatedBy: 'system' },
        events: [{ type: 'reminder_sent', actorId: 'system', payload: { deadline: r.correctionDeadline } }],
      },
    }
  }
  return null
}

export interface EnforcementSummary {
  tenants: number
  suspended: number
  reminded: number
  failedTenants: number
}

/** Idempotent: a second run changes nothing. A tenant that fails is logged and retried by the next run. */
export async function enforceFirstDayDeadlines(port: FirstDayPort, nowMs: number): Promise<EnforcementSummary> {
  const summary: EnforcementSummary = { tenants: 0, suspended: 0, reminded: 0, failedTenants: 0 }
  for (const tenant of await port.listTenants()) {
    summary.tenants++
    try {
      const template = await port.getTemplate(tenant.id)
      const settings = settingsOf(template?.settings)
      const { year } = tzAndToday(tenant.data, nowMs)
      const ids = await port.listOpenDue(tenant.id, nowMs + settings.reminderHoursBeforeDeadline * HOUR, FIRST_DAY_BATCH)
      for (const id of ids) {
        const out = await port.writeTx({ id, tenantId: tenant.id, year, plan: (ctx) => planEnforcement(id, ctx, nowMs, settings) })
        if (out?.kind !== 'write') continue
        if (out.write.record.status === 'suspended_uncorrected') summary.suspended++
        else summary.reminded++
      }
    } catch (e) {
      summary.failedTenants++
      logError({ fn: 'enforceFirstDayDeadlines', tenantId: tenant.id }, e)
    }
  }
  logInfo({ fn: 'enforceFirstDayDeadlines' }, 'ok', { ...summary })
  return summary
}

