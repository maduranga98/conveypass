import { beforeEach, describe, expect, it } from 'vitest'
import { importDrivers } from './importDrivers.js'
import { pinKey } from './pin.js'
import { admin, caller, makeWorld, rejects, sup1, TEST_PEPPER, type World } from './test-utils.js'

let w: World
beforeEach(() => {
  w = makeWorld()
})

const rows = [
  { name: 'Sunil Perera', phone: '0771234567', nicNo: '901234567v', licenseNo: 'B1234567' },
  { name: 'Nimal Silva' },
]

describe('importDrivers', () => {
  it('creates a driver with a PIN per valid row for the chosen contractor', async () => {
    const { results, created } = await importDrivers(w.deps, admin(), { contractorId: 'C1', rows })
    expect(created).toBe(2)
    for (const r of results) {
      expect(r.ok).toBe(true)
      expect(r.pin).toMatch(/^\d{8}$/)
      expect(w.claims.get(r.uid as string)).toEqual({ role: 'driver', tenantId: 'T1', contractorId: 'C1' })
      expect(w.pins.get(pinKey(r.pin as string, TEST_PEPPER))).toMatchObject({ uid: r.uid, tenantId: 'T1', role: 'driver' })
    }
    expect(w.users.get(results[0]?.uid as string)).toMatchObject({ role: 'driver', name: 'Sunil Perera', loginType: 'pin', contractorId: 'C1' })
    expect(new Set(results.map((r) => r.pin)).size).toBe(2)
  })

  it('one bad row never fails the batch; each gets a typed error', async () => {
    const { results, created } = await importDrivers(w.deps, admin(), {
      contractorId: 'C1',
      rows: [{ name: '  ' }, { name: 'A', phone: '0112345678' }, { name: 'B', nicNo: '123' }, { name: 'C', licenseNo: 'x'.repeat(31) }, { name: 'Good' }],
    })
    expect(results.map((r) => r.error)).toEqual(['invalid-name', 'invalid-phone', 'invalid-nic', 'invalid-license', undefined])
    expect(created).toBe(1)
  })

  it('a supervisor is forced to their own contractor, whatever they send', async () => {
    const { results } = await importDrivers(w.deps, sup1(), { contractorId: 'C2', rows: [{ name: 'Mine' }] })
    expect(w.claims.get(results[0]?.uid as string)).toMatchObject({ contractorId: 'C1' })
  })

  it('refuses other roles, a suspended or foreign contractor, and bad shapes', async () => {
    await rejects(importDrivers(w.deps, caller('sec', 'security'), { contractorId: 'C1', rows }), 'permission-denied', 'forbidden')
    await rejects(importDrivers(w.deps, admin(), { contractorId: 'CS', rows }), 'failed-precondition', 'contractor-invalid')
    await rejects(importDrivers(w.deps, admin(), { contractorId: 'CX', rows }), 'permission-denied', 'tenant-mismatch')
    await rejects(importDrivers(w.deps, admin(), { rows }), 'invalid-argument')
    await rejects(importDrivers(w.deps, admin(), { contractorId: 'C1', rows: [] }), 'invalid-argument')
    await rejects(importDrivers(w.deps, admin(), { contractorId: 'C1', rows: Array(51).fill({ name: 'x' }) }), 'invalid-argument')
    expect(w.authUsers.size).toBe(0)
  })
})
