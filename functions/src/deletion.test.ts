import { beforeEach, describe, expect, it } from 'vitest'
import { deleteDriver, deleteVehicle } from './deletion.js'
import { createVehicle } from './vehicles.js'
import { admin, caller, drv1, makeWorld, rejects, sup1, type World } from './test-utils.js'

let w: World
beforeEach(() => {
  w = makeWorld()
})
const officer = () => caller('officer', 'officer')
const make = async () =>
  (await createVehicle(w.deps, admin(), { contractorId: 'C1', plateNo: 'WP LJ-4821', type: 'Tipper', annualInspectionExpiry: '2099-12-31' })).vehicleId

describe('deleteVehicle', () => {
  it('is refused for a supervisor', async () => {
    const id = await make()
    await rejects(deleteVehicle(w.deps, sup1(), { vehicleId: id }), 'permission-denied', 'forbidden')
  })

  it('admin and officer delete a vehicle without history; the plate is freed and the action audited', async () => {
    for (const who of [admin(), officer()]) {
      const id = await make()
      await deleteVehicle(w.deps, who, { vehicleId: id })
      expect(w.vehicles.has(id)).toBe(false)
      expect(w.plates.size).toBe(0)
      expect(w.audits.at(-1)?.action).toBe('vehicle.delete')
    }
  })

  it('refuses a vehicle with history (suspend instead)', async () => {
    const id = await make()
    w.history.add(id)
    await rejects(deleteVehicle(w.deps, admin(), { vehicleId: id }), 'failed-precondition', 'has-history')
    expect(w.vehicles.has(id)).toBe(true)
  })

  it('treats another tenant\'s vehicle as missing', async () => {
    const id = await make()
    await rejects(deleteVehicle(w.deps, caller('officer', 'officer', null, { tenantId: 'T2' }), { vehicleId: id }), 'permission-denied')
  })
})

describe('deleteDriver', () => {
  it('deletes a driver with no history and no vehicle, removing user, driver doc and Auth user', async () => {
    await deleteDriver(w.deps, officer(), { uid: 'drv1' })
    expect(w.drivers.has('drv1')).toBe(false)
    expect(w.users.has('drv1')).toBe(false)
    expect(w.audits.at(-1)?.action).toBe('user.delete')
  })

  it('refuses a driver with history or one still on a vehicle', async () => {
    w.history.add('drv1')
    await rejects(deleteDriver(w.deps, admin(), { uid: 'drv1' }), 'failed-precondition', 'has-history')
    w.history.clear()
    const id = await make()
    w.vehicles.get(id)!.assignedDriverIds = ['drv1']
    await rejects(deleteDriver(w.deps, admin(), { uid: 'drv1' }), 'failed-precondition', 'driver-assigned')
  })

  it('is refused for a driver caller', async () => {
    await rejects(deleteDriver(w.deps, drv1(), { uid: 'drv1' }), 'permission-denied', 'forbidden')
  })
})
