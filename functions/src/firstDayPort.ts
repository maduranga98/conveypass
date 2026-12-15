// Firestore implementation of the first-day inspection port (Admin SDK). The decisions live in firstDay.ts; this file reads and
// writes. Times are stored as plain milliseconds (like `vehicles.clearance`), so there is nothing to convert.
import { FieldValue, getFirestore, type DocumentData } from 'firebase-admin/firestore'
import { getStorage } from 'firebase-admin/storage'
import type { FirstDayCtx, FirstDayPort, FirstDayRecord, FirstDayWrite } from './firstDay.js'
import { firstDayTemplateId, type FirstDayTemplate } from './firstDayTemplate.js'
import { newAuditDoc } from './ports.js'
import type { TenantData, VehicleData } from './types.js'

const COLLECTION = 'firstDayInspections'

const record = (id: string, raw: DocumentData): FirstDayRecord => ({ ...(raw as FirstDayRecord), id })

/** Writes the vehicle patch: `null` removes a field. */
function vehicleUpdate(patch: NonNullable<FirstDayWrite['vehicle']>): Record<string, unknown> {
  const out: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() }
  if (patch.status) out.status = patch.status
  if (patch.firstDayInspection !== undefined) out.firstDayInspection = patch.firstDayInspection ?? FieldValue.delete()
  if (patch.inspectionSuspension !== undefined) out.inspectionSuspension = patch.inspectionSuspension ?? FieldValue.delete()
  return out
}

export const firstDayPort = (): FirstDayPort => {
  const db = getFirestore()
  const col = db.collection(COLLECTION)
  return {
    listTenants: async () => (await db.collection('tenants').get()).docs.map((d) => ({ id: d.id, data: d.data() as TenantData })),
    getTemplate: async (tenantId) => {
      const snap = await db.doc(`inspectionTemplates/${firstDayTemplateId(tenantId)}`).get()
      return snap.exists ? (snap.data() as FirstDayTemplate) : null
    },
    createTemplate: async (template) => {
      try {
        await db.doc(`inspectionTemplates/${firstDayTemplateId(template.tenantId)}`).create(template)
        return true
      } catch (e) {
        if (typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 6) return false
        throw e
      }
    },
    saveTemplate: ({ template, expectedVersion, audit }) =>
      db.runTransaction(async (tx) => {
        const ref = db.doc(`inspectionTemplates/${firstDayTemplateId(template.tenantId)}`)
        const snap = await tx.get(ref)
        // A template that was never stored is version 1 (the defaults); the first save creates it.
        const stored = snap.exists ? (snap.data() as FirstDayTemplate).version : 1
        if (stored !== expectedVersion) return false
        tx.set(ref, template)
        tx.create(newAuditDoc(db), { ...audit, createdAt: FieldValue.serverTimestamp() })
        return true
      }),
    getInspection: async (id) => {
      const snap = await col.doc(id).get()
      return snap.exists ? record(snap.id, snap.data() as DocumentData) : null
    },
    writeTx: ({ id, tenantId, vehicleId, year, plan }) =>
      db.runTransaction(async (tx) => {
        const ref = col.doc(id)
        const counterRef = db.doc(`firstDayCounters/${tenantId}_${year}`)
        const snap = await tx.get(ref)
        const current = snap.exists ? (snap.data() as FirstDayRecord) : null
        const vid = vehicleId ?? current?.vehicleId
        const vehicleRef = vid ? db.doc(`vehicles/${vid}`) : null
        const [vSnap, cSnap] = await Promise.all([vehicleRef ? tx.get(vehicleRef) : Promise.resolve(null), tx.get(counterRef)])
        const vehicle = vSnap?.exists ? (vSnap.data() as VehicleData) : null
        const pointerId = vehicle?.firstDayInspection?.inspectionId
        const pSnap = pointerId && pointerId !== id ? await tx.get(col.doc(pointerId)) : null
        const serial = ((cSnap.data() as { n?: number } | undefined)?.n ?? 0) + 1
        const ctx: FirstDayCtx = { current, vehicle, vehicleCurrent: pSnap?.exists ? record(pSnap.id, pSnap.data() as DocumentData) : null, serial }
        const out = plan(ctx)
        if (!out || out.kind !== 'write') return out
        const w = out.write
        // Only this tenant's own vehicle is ever patched.
        if (current && current.tenantId !== tenantId) return null
        tx.set(ref, w.record)
        if (w.consumeSerial) tx.set(counterRef, { n: serial, tenantId })
        for (const ev of w.events) {
          tx.create(db.collection('firstDayInspectionEvents').doc(), { inspectionId: id, tenantId: w.record.tenantId, contractorId: w.record.contractorId, ...ev, at: Date.now() })
        }
        if (w.vehicle && vehicleRef && vehicle && vehicle.tenantId === w.record.tenantId) tx.update(vehicleRef, vehicleUpdate(w.vehicle))
        if (w.audit) tx.create(newAuditDoc(db), { ...w.audit, createdAt: FieldValue.serverTimestamp() })
        return out
      }),
    deleteDraft: async ({ id, tenantId, plan }) => {
      const found = await db.runTransaction(async (tx) => {
        const ref = col.doc(id)
        const snap = await tx.get(ref)
        if (!snap.exists || (snap.data() as FirstDayRecord).tenantId !== tenantId) return null
        const r = record(snap.id, snap.data() as DocumentData)
        const audit = plan(r)
        tx.delete(ref)
        tx.create(newAuditDoc(db), { ...audit, createdAt: FieldValue.serverTimestamp() })
        return r
      })
      if (!found) return false
      // Best effort: a leftover event or photo of a deleted draft is harmless and nothing reads it.
      try {
        const events = await db.collection('firstDayInspectionEvents').where('tenantId', '==', tenantId).where('inspectionId', '==', id).get()
        await Promise.all(events.docs.map((d) => d.ref.delete()))
        await getStorage().bucket().deleteFiles({ prefix: `tenants/${tenantId}/firstDay/${id}/` })
      } catch {
        // ignored on purpose
      }
      return true
    },
    listOpenDue: async (tenantId, deadlineAtOrBefore, limit) => {
      const snap = await col
        .where('tenantId', '==', tenantId)
        .where('status', '==', 'failed_open')
        .where('correctionDeadline', '<=', deadlineAtOrBefore)
        .orderBy('correctionDeadline')
        .limit(limit)
        .get()
      return snap.docs.map((d) => d.id)
    },
  }
}
