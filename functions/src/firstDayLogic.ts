// Keep in sync with src/lib/firstDayLogic.ts (functions deploy from their own folder; src/lib/firstDayLogic.test.ts
// compares them). Pure: no firebase imports. The ONE place that decides what a first-day heavy vehicle inspection
// means: how answers become a result, which states exist, and what each state means at the gate.
// Times are milliseconds since epoch.

export type Answer = 'Y' | 'N' | 'NA'

export interface TemplateItem {
  id: string
  order: number
  passAnswer: 'Y' | 'N'
  allowNA: boolean
  critical: boolean
  requiresEvidenceOnFail: boolean
}

export interface AnswerInput {
  answer: Answer
  note?: string | undefined
  photoPaths?: string[] | undefined
}

export interface EvaluationError {
  itemId: string
  code: 'MISSING' | 'NA_NOT_ALLOWED' | 'EVIDENCE_REQUIRED'
}

export interface EvaluationResult {
  result: 'pass' | 'fail'
  failedItemIds: string[]
  hasCriticalFailure: boolean
  errors: EvaluationError[]
}

/** Server and browser run the same function: the browser to guide the officer, the server to decide. */
export function evaluateInspection(items: TemplateItem[], answers: Record<string, AnswerInput | undefined>): EvaluationResult {
  const failedItemIds: string[] = []
  const errors: EvaluationError[] = []
  let hasCriticalFailure = false

  for (const item of items) {
    const a = answers[item.id]
    if (!a) {
      errors.push({ itemId: item.id, code: 'MISSING' })
      continue
    }
    if (a.answer === 'NA') {
      if (!item.allowNA) errors.push({ itemId: item.id, code: 'NA_NOT_ALLOWED' })
      continue
    }
    if (a.answer !== item.passAnswer) {
      failedItemIds.push(item.id)
      if (item.critical) hasCriticalFailure = true
      const hasEvidence = !!a.note?.trim() || (a.photoPaths?.length ?? 0) > 0
      if (item.requiresEvidenceOnFail && !hasEvidence) errors.push({ itemId: item.id, code: 'EVIDENCE_REQUIRED' })
    }
  }

  return { result: failedItemIds.length === 0 ? 'pass' : 'fail', failedItemIds, hasCriticalFailure, errors }
}

// ---- Lifecycle -------------------------------------------------------------------------------

export const FIRST_DAY_STATUSES = [
  'draft',
  'passed',
  'failed_open',
  'correction_submitted',
  'passed_after_correction',
  'suspended_uncorrected',
  'cancelled',
] as const
export type FirstDayStatus = (typeof FIRST_DAY_STATUSES)[number]

export const CORRECTION_STATUSES = ['open', 'fixed_claimed', 'verified', 'failed_again'] as const
export type CorrectionStatus = (typeof CORRECTION_STATUSES)[number]

/** No further change is possible; a suspended vehicle needs a NEW inspection. */
export const isFinalStatus = (s: FirstDayStatus): boolean =>
  s === 'passed' || s === 'passed_after_correction' || s === 'suspended_uncorrected' || s === 'cancelled'

/** The deadline is running (or paused for re-verification) and the officer or supervisor still has work to do. */
export const isOpenStatus = (s: FirstDayStatus): boolean => s === 'failed_open' || s === 'correction_submitted'

/** Statuses that count as "a first-day inspection was passed". */
export const isPassedStatus = (s: FirstDayStatus): boolean => s === 'passed' || s === 'passed_after_correction'

// ---- Settings --------------------------------------------------------------------------------

export interface FirstDaySettings {
  /** Hours given to correct failed items when the officer picks no other period. */
  defaultCorrectionHours: number
  /** Longest total correction period (from submission), extensions included. */
  maxCorrectionHours: number
  /** May a vehicle with open failed items still enter, with a warning at the gate? */
  allowEntryDuringCorrection: boolean
  /** A vehicle without a passed first-day inspection is blocked at the gate. Off by default so existing fleets keep working. */
  requireFirstDayInspection: boolean
  /** Reminder to the supervisors this many hours before the deadline. */
  reminderHoursBeforeDeadline: number
}

export const DEFAULT_FIRST_DAY_SETTINGS: FirstDaySettings = {
  defaultCorrectionHours: 168,
  maxCorrectionHours: 336,
  allowEntryDuringCorrection: true,
  requireFirstDayInspection: false,
  reminderHoursBeforeDeadline: 24,
}

export const MIN_CORRECTION_HOURS = 1
export const MAX_CORRECTION_HOURS_LIMIT = 24 * 90
export const MAX_REMINDER_HOURS = 24 * 14
/** The quick choices the officer sees; anything else is "custom" in hours. */
export const CORRECTION_PRESET_HOURS = [24, 72, 168, 336] as const

export const FIRST_DAY_NOTE_MAX = 1000
export const FIRST_DAY_NOTE_MIN = 3
export const MAX_FIRST_DAY_PHOTOS = 3
export const MAX_FIRST_DAY_LOCATIONS = 20
export const MAX_FIRST_DAY_SECTIONS = 30
export const FIRST_DAY_LIST_ENTRY_MAX = 40
export const DOCUMENTS_EXPIRED_LABEL = 'Documents expired'

export function settingsOf(raw: Partial<FirstDaySettings> | null | undefined): FirstDaySettings {
  const d = DEFAULT_FIRST_DAY_SETTINGS
  const max = clampInt(raw?.maxCorrectionHours, MIN_CORRECTION_HOURS, MAX_CORRECTION_HOURS_LIMIT, d.maxCorrectionHours)
  return {
    maxCorrectionHours: max,
    defaultCorrectionHours: Math.min(clampInt(raw?.defaultCorrectionHours, MIN_CORRECTION_HOURS, MAX_CORRECTION_HOURS_LIMIT, d.defaultCorrectionHours), max),
    allowEntryDuringCorrection: raw?.allowEntryDuringCorrection ?? d.allowEntryDuringCorrection,
    requireFirstDayInspection: raw?.requireFirstDayInspection ?? d.requireFirstDayInspection,
    reminderHoursBeforeDeadline: clampInt(raw?.reminderHoursBeforeDeadline, 1, MAX_REMINDER_HOURS, d.reminderHoursBeforeDeadline),
  }
}

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : fallback
}

/** Hours the officer asked for (or the default), never beyond the company's maximum. `null` = not allowed. */
export function correctionHoursFor(requested: number | undefined, s: FirstDaySettings): number | null {
  const hours = requested ?? s.defaultCorrectionHours
  return Number.isInteger(hours) && hours >= MIN_CORRECTION_HOURS && hours <= s.maxCorrectionHours ? hours : null
}

/** An extension may not push the deadline beyond `maxCorrectionHours` after submission, and must move it forward. */
export function extensionOk(p: { submittedAt: number; currentDeadline: number; newDeadline: number; nowMs: number }, s: FirstDaySettings): boolean {
  return (
    p.newDeadline > p.currentDeadline &&
    p.newDeadline > p.nowMs &&
    p.newDeadline - p.submittedAt <= s.maxCorrectionHours * 3_600_000
  )
}

// ---- What the status means at the gate -------------------------------------------------------

/** The slice of an inspection the gate rule reads. */
export interface FirstDayGateInput {
  status: FirstDayStatus
  correctionDeadline: number | null
}

export type FirstDayGateState = 'ok' | 'not_inspected' | 'conditional' | 'blocked' | 'suspended'

export interface FirstDayGate {
  state: FirstDayGateState
  /** True when the vehicle may enter (a `conditional` entry carries a warning). */
  allowed: boolean
  /** Why the vehicle is held or warned; null when `ok`. */
  message: string | null
  /** The correction deadline (ms) the message mentions; null otherwise. */
  deadline: number | null
}

/**
 * The gate's answer from the vehicle's current first-day inspection (`null` = none, a draft or a cancelled one).
 * `passed` and `passed_after_correction` are OK; open failures are a conditional entry while the company allows it and
 * the deadline has not passed; a suspension is always blocked.
 */
export function firstDayGate(current: FirstDayGateInput | null | undefined, settings: FirstDaySettings, nowMs: number): FirstDayGate {
  const open = current && current.status !== 'draft' && current.status !== 'cancelled' ? current : null
  if (!open) {
    return settings.requireFirstDayInspection
      ? { state: 'not_inspected', allowed: false, message: 'First-day inspection required', deadline: null }
      : { state: 'ok', allowed: true, message: null, deadline: null }
  }
  if (isPassedStatus(open.status)) return { state: 'ok', allowed: true, message: null, deadline: null }
  if (open.status === 'suspended_uncorrected') {
    return { state: 'suspended', allowed: false, message: 'Suspended: uncorrected inspection issues', deadline: null }
  }
  const deadline = open.correctionDeadline
  const within = deadline !== null && deadline > nowMs
  return settings.allowEntryDuringCorrection && within
    ? { state: 'conditional', allowed: true, message: 'Inspection issues, fix by the deadline', deadline }
    : { state: 'blocked', allowed: false, message: 'Inspection issues not corrected in time', deadline }
}

// ---- Documents expired at inspection time ---------------------------------------------------

export type DocumentFailure = 'revenueLicence' | 'insurance' | 'driverLicence'

/** `YYYY-MM-DD` dates already expired on `today` (a document is valid through its expiry day). Absent dates are not tracked. */
export function expiredDocuments(
  d: { revenueLicenceExpiry?: string | null | undefined; insuranceExpiry?: string | null | undefined; driverLicenceExpiry?: string | null | undefined },
  today: string,
): DocumentFailure[] {
  const out: DocumentFailure[] = []
  if (d.revenueLicenceExpiry && d.revenueLicenceExpiry < today) out.push('revenueLicence')
  if (d.insuranceExpiry && d.insuranceExpiry < today) out.push('insurance')
  if (d.driverLicenceExpiry && d.driverLicenceExpiry < today) out.push('driverLicence')
  return out
}
