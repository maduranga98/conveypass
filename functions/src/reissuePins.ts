import { audit, parse, reissuePin, requireActiveCaller, type Deps } from './core.js'
import { HttpsError } from 'firebase-functions/v2/https'
import { fail } from './errors.js'
import { can } from './permissions.js'
import { reissuePinsSchema } from './schemas.js'
import type { Caller } from './types.js'

export interface ReissuePinResult {
  uid: string
  ok: boolean
  /** The one-time PIN. Returned once, never stored, logged or audited here. */
  pin?: string
  /** The typed refusal (`details.reason`), or `internal`. */
  error?: string
}

const reasonOf = (e: unknown): string => {
  const details = e instanceof HttpsError ? (e.details as { reason?: unknown } | undefined) : undefined
  return typeof details?.reason === 'string' ? details.reason : 'internal'
}

/**
 * Bulk "Reissue PIN" (e.g. after the PIN length changed): the same scope, checks and effects as `reissuePin` for every uid,
 * one at a time, so one refusal (a driver of another contractor, a missing user) never fails the batch. Each person gets a
 * new PIN, is signed out everywhere, and has an individual `user.reissuePin` audit entry; one `user.reissuePins` summary
 * entry (counts only) is added. The PINs are in the response only.
 */
export async function reissuePins(deps: Deps, caller: Caller, raw: unknown): Promise<{ results: ReissuePinResult[]; reissued: number }> {
  const input = parse(reissuePinsSchema, raw)
  await requireActiveCaller(deps, caller)
  if (!can(caller.role, 'user.pin.reissue')) throw fail('permission-denied', 'forbidden', 'You are not allowed to do that')

  const results: ReissuePinResult[] = []
  for (const uid of new Set(input.uids)) {
    try {
      const { pin } = await reissuePin(deps, caller, { uid })
      results.push({ uid, ok: true, pin })
    } catch (e) {
      results.push({ uid, ok: false, error: reasonOf(e) })
    }
  }

  const reissued = results.filter((r) => r.ok).length
  await deps.data
    .writeAudit(audit(caller, 'user.reissuePins', caller.tenantId, { requested: results.length, reissued, failed: results.length - reissued }, 'tenant'))
    .catch(() => undefined) // the per-person entries are already written; the summary is best-effort
  return { results, reissued }
}
