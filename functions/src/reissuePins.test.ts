import { beforeEach, describe, expect, it } from 'vitest'
import { createUser } from './core.js'
import { pinKey } from './pin.js'
import { reissuePins } from './reissuePins.js'
import { admin, caller, makeWorld, rejects, sup1, TEST_PEPPER, type World } from './test-utils.js'

let w: World
beforeEach(() => {
  w = makeWorld()
})

const make = async (name: string): Promise<{ uid: string; pin: string }> => {
  const r = await createUser(w.deps, admin(), { role: 'driver', name, contractorId: 'C1' })
  return { uid: r.uid, pin: r.pin as string }
}

describe('reissuePins', () => {
  it('gives every driver a new 6-digit PIN, retires the old ones and audits without any PIN', async () => {
    const a = await make('Driver A')
    const b = await make('Driver B')
    const { results, reissued } = await reissuePins(w.deps, admin(), { uids: [a.uid, b.uid, a.uid] })
    expect(reissued).toBe(2)
    expect(results.map((r) => r.uid)).toEqual([a.uid, b.uid]) // duplicates collapse
    for (const [r, old] of [[results[0], a.pin], [results[1], b.pin]] as const) {
      expect(r?.pin).toMatch(/^\d{6}$/)
      expect(r?.pin).not.toBe(old)
      expect(w.pins.has(pinKey(old, TEST_PEPPER))).toBe(false)
      expect(w.pins.get(pinKey(r?.pin as string, TEST_PEPPER))?.uid).toBe(r?.uid)
      expect(w.revoked).toContain(r?.uid)
    }
    expect(w.audits.filter((x) => x.action === 'user.reissuePin')).toHaveLength(2)
    expect(w.audits.at(-1)).toMatchObject({ action: 'user.reissuePins', meta: { requested: 2, reissued: 2, failed: 0 } })
    expect(JSON.stringify(w.audits)).not.toMatch(new RegExp(results.map((r) => r.pin).join('|')))
  })

  it('one refusal never fails the batch (foreign uid, officer account); a supervisor stays in their own contractor', async () => {
    const mine = await make('Mine')
    const { results, reissued } = await reissuePins(w.deps, admin(), { uids: [mine.uid, 'foreign', 'officer'] })
    expect(reissued).toBe(1)
    expect(results.find((r) => r.uid === 'foreign')).toMatchObject({ ok: false, error: 'tenant-mismatch' })
    expect(results.find((r) => r.uid === 'officer')).toMatchObject({ ok: false, error: 'not-pin-user' })

    const own = await reissuePins(w.deps, sup1(), { uids: ['drv1', 'drv2', 'sec'] })
    expect(own.results.find((r) => r.uid === 'drv1')?.ok).toBe(true)
    expect(own.results.find((r) => r.uid === 'drv2')).toMatchObject({ ok: false, error: 'forbidden' })
    expect(own.results.find((r) => r.uid === 'sec')).toMatchObject({ ok: false, error: 'forbidden' })
  })

  it('refuses callers without the permission and bad input', async () => {
    await rejects(reissuePins(w.deps, caller('drv1', 'driver', 'C1'), { uids: ['drv1'] }), 'permission-denied', 'forbidden')
    await rejects(reissuePins(w.deps, caller('officer', 'officer'), { uids: ['drv1'] }), 'permission-denied', 'forbidden')
    await rejects(reissuePins(w.deps, admin(), { uids: [] }), 'invalid-argument')
    await rejects(reissuePins(w.deps, admin(), { uids: Array.from({ length: 51 }, (_, i) => `u${i}`) }), 'invalid-argument')
  })
})
