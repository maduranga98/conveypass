// In-memory fake of the first-day inspection port, on top of the World of test-utils. Not part of the build (see tsconfig.json).
import type { FirstDayCtx, FirstDayEvent, FirstDayInspectionData, FirstDayPort, FirstDayRecord } from './firstDay.js'
import { firstDayItemId } from './firstDayTemplate.js'
import { NOW, type World } from './test-utils.js'
import type { AnswerInput } from './firstDayLogic.js'
import type { VehicleData } from './types.js'

export interface FirstDayWorld {
  port: FirstDayPort
  counters: Map<string, number>
  events: (FirstDayEvent & { inspectionId: string })[]
}

export function makeFirstDayWorld(w: World): FirstDayWorld {
  const fw: FirstDayWorld = { port: undefined as unknown as FirstDayPort, counters: new Map(), events: [] }
  const rec = (id: string): FirstDayRecord | null => {
    const r = w.firstDayInspections.get(id)
    return r ? { ...structuredClone(r), id } : null
  }
  fw.port = {
    listTenants: async () => [...w.tenants].map(([id, data]) => ({ id, data })),
    getTemplate: async (t) => structuredClone(w.firstDayTemplates.get(t) ?? null),
    createTemplate: async (tpl) => {
      if (w.firstDayTemplates.has(tpl.tenantId)) return false
      w.firstDayTemplates.set(tpl.tenantId, structuredClone(tpl))
      return true
    },
    saveTemplate: async ({ template, expectedVersion, audit }) => {
      const stored = w.firstDayTemplates.get(template.tenantId)?.version ?? 1
      if (stored !== expectedVersion) return false
      w.firstDayTemplates.set(template.tenantId, structuredClone(template))
      w.audits.push(audit)
      return true
    },
    getInspection: async (id) => rec(id),
    // Synchronous from the reads to the writes, which models the transaction.
    writeTx: async ({ id, tenantId, vehicleId, year, plan }) => {
      const current = w.firstDayInspections.get(id)
      const vid = vehicleId ?? current?.vehicleId
      const vehicle = vid ? w.vehicles.get(vid) ?? null : null
      const pointer = vehicle?.firstDayInspection?.inspectionId
      const key = `${tenantId}_${year}`
      const serial = (fw.counters.get(key) ?? 0) + 1
      const ctx: FirstDayCtx = {
        current: structuredClone(current ?? null),
        vehicle: structuredClone(vehicle),
        vehicleCurrent: pointer && pointer !== id ? rec(pointer) : null,
        serial,
      }
      const out = plan(ctx)
      if (!out || out.kind !== 'write') return out
      const wr = out.write
      w.firstDayInspections.set(id, structuredClone(wr.record))
      if (wr.consumeSerial) fw.counters.set(key, serial)
      for (const e of wr.events) fw.events.push({ inspectionId: id, ...structuredClone(e) })
      if (wr.vehicle && vid && vehicle) {
        const next: VehicleData = { ...vehicle }
        if (wr.vehicle.status) next.status = wr.vehicle.status
        if (wr.vehicle.firstDayInspection === null) delete next.firstDayInspection
        else if (wr.vehicle.firstDayInspection) next.firstDayInspection = wr.vehicle.firstDayInspection
        if (wr.vehicle.inspectionSuspension === null) delete next.inspectionSuspension
        else if (wr.vehicle.inspectionSuspension) next.inspectionSuspension = wr.vehicle.inspectionSuspension
        w.vehicles.set(vid, next)
      }
      if (wr.audit) w.audits.push(wr.audit)
      return out
    },
    deleteDraft: async ({ id, tenantId, plan }) => {
      const cur = w.firstDayInspections.get(id)
      if (!cur || cur.tenantId !== tenantId) return false
      w.audits.push(plan({ ...structuredClone(cur), id }))
      w.firstDayInspections.delete(id)
      fw.events = fw.events.filter((e) => e.inspectionId !== id)
      return true
    },
    listOpenDue: async (tenantId, at, limit) =>
      [...w.firstDayInspections]
        .filter(([, r]) => r.tenantId === tenantId && r.status === 'failed_open' && r.correctionDeadline !== null && r.correctionDeadline <= at)
        .sort((a, b) => (a[1].correctionDeadline ?? 0) - (b[1].correctionDeadline ?? 0))
        .slice(0, limit)
        .map(([id]) => id),
  }
  return fw
}

export const FD_ID = 'fdi_aaaaaaaaaa'
export const FD_ID2 = 'fdi_bbbbbbbbbb'
export const FD_VEHICLE = 'veh_aaaaaaaaaa'
export const NOW_MS = NOW * 1000

/** Answers for all 37 items: everything passes (`Y`, and `N` for the inverted item 37), unless overridden. */
export function allPass(over: Record<string, AnswerInput> = {}): Record<string, AnswerInput> {
  const out: Record<string, AnswerInput> = {}
  for (let i = 1; i <= 37; i++) out[firstDayItemId(i)] = { answer: i === 37 ? 'N' : 'Y' }
  return { ...out, ...over }
}

/** The body of a draft / submit call. */
export const form = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  inspectionId: FD_ID,
  vehicleId: FD_VEHICLE,
  location: 'PCW',
  contractorRepName: 'K. Perera',
  contractorRepDesignation: 'Foreman',
  inspectorDesignation: 'Safety Officer',
  answers: allPass(),
  ...over,
})

export type { FirstDayInspectionData }
