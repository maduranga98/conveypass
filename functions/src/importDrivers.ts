import { normalisePhone } from './credentials.js'
import { audit, createPinUser, parse, pepperOf, requireActiveCaller, requireActiveContractor, type Deps } from './core.js'
import type { Caller } from './types.js'
import { fail } from './errors.js'
import { isValidNic, normaliseNic } from './nic.js'
import { canCreateRole } from './permissions.js'
import { importDriversSchema } from './schemas.js'

export type DriverImportRowError = 'invalid-name' | 'invalid-phone' | 'invalid-nic' | 'invalid-license' | 'internal'

export interface DriverImportRowResult {
  /** 1-based position in the submitted `rows`. */
  row: number
  ok: boolean
  uid?: string
  /** The one-time PIN. Returned once, never stored, logged or audited here. */
  pin?: string
  error?: DriverImportRowError
}

/**
 * Bulk-creates drivers for ONE contractor (Admin, Officer, or a supervisor for their own contractor).
 * Each row goes through the same `createPinUser` as the single form (PIN, pinIndex, sealed vault, audit entry), one
 * row at a time, so one bad row never fails the batch. Expiry dates and photos are added later through the normal edit.
 */
export async function importDrivers(
  deps: Deps,
  caller: Caller,
  raw: unknown,
): Promise<{ results: DriverImportRowResult[]; created: number }> {
  const input = parse(importDriversSchema, raw)
  await requireActiveCaller(deps, caller)
  if (!canCreateRole(caller.role, 'driver')) throw fail('permission-denied', 'forbidden', 'You are not allowed to create drivers')

  // A supervisor is always forced to their own contractor, whatever the client sent.
  const contractorId = caller.role === 'supervisor' ? caller.contractorId : (input.contractorId ?? null)
  if (!contractorId) throw fail('invalid-argument', 'invalid-input', 'contractorId is required')
  await requireActiveContractor(deps, caller, contractorId)
  pepperOf(deps) // a deploy without the PIN secret fails before anything is created

  const results: DriverImportRowResult[] = []
  for (const [i, row] of input.rows.entries()) {
    const bad = (error: DriverImportRowError): DriverImportRowResult => ({ row: i + 1, ok: false, error })
    const name = row.name.trim()
    if (name.length < 1 || name.length > 100) {
      results.push(bad('invalid-name'))
      continue
    }
    const phoneRaw = (row.phone ?? '').trim()
    if (phoneRaw !== '' && !normalisePhone(phoneRaw)) {
      results.push(bad('invalid-phone'))
      continue
    }
    const nicRaw = (row.nicNo ?? '').trim()
    if (nicRaw !== '' && !isValidNic(nicRaw)) {
      results.push(bad('invalid-nic'))
      continue
    }
    const licenseNo = (row.licenseNo ?? '').trim()
    if (licenseNo.length > 30) {
      results.push(bad('invalid-license'))
      continue
    }
    try {
      const { uid, pin } = await createPinUser(
        deps,
        caller,
        {
          role: 'driver',
          name,
          ...(phoneRaw ? { phone: phoneRaw } : {}),
          ...(nicRaw ? { nicNo: normaliseNic(nicRaw) } : {}),
          ...(licenseNo ? { licenseNo } : {}),
        },
        contractorId,
      )
      results.push({ row: i + 1, ok: true, uid, pin })
    } catch {
      results.push(bad('internal'))
    }
  }

  const created = results.filter((r) => r.ok).length
  await deps.data
    .writeAudit(audit(caller, 'user.import', contractorId, { rows: input.rows.length, created, failed: results.length - created }, 'contractor'))
    .catch(() => undefined) // the per-driver entries are already written; the summary is best-effort
  return { results, created }
}
