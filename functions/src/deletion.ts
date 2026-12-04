// Deleting a vehicle or a driver (Admin and Officer). Only a record with NO history can be removed (a vehicle or driver
// added by mistake): anything that ever had a pass, visit, monthly pass, penalty or inspection is suspended instead, which
// puts it on the ban list and keeps the audit trail's subject. The checks run on the server; the UI only mirrors them.
import { audit, parse, requireActiveCaller, type Deps } from './core.js'
import { fail } from './errors.js'
import { can } from './permissions.js'
import { deleteDriverSchema, deleteVehicleSchema } from './schemas.js'
import type { Caller } from './types.js'

export async function deleteVehicle(deps: Deps, caller: Caller, raw: unknown): Promise<{ ok: true }> {
  const input = parse(deleteVehicleSchema, raw)
  await requireActiveCaller(deps, caller)
  if (!can(caller.role, 'vehicle.delete')) throw fail('permission-denied', 'forbidden', 'You are not allowed to delete vehicles')
  const vehicle = await deps.data.getVehicle(input.vehicleId)
  if (!vehicle || vehicle.tenantId !== caller.tenantId) throw fail('not-found', 'vehicle-not-found', 'Vehicle not found')
  if (await deps.data.vehicleHasHistory(input.vehicleId)) {
    throw fail('failed-precondition', 'has-history', 'This vehicle has history. Suspend it instead')
  }
  await deps.data.deleteVehicleTx({
    vehicleId: input.vehicleId,
    audit: audit(caller, 'vehicle.delete', input.vehicleId, { contractorId: vehicle.contractorId }, 'vehicle'),
  })
  return { ok: true }
}

export async function deleteDriver(deps: Deps, caller: Caller, raw: unknown): Promise<{ ok: true }> {
  const input = parse(deleteDriverSchema, raw)
  await requireActiveCaller(deps, caller)
  if (!can(caller.role, 'driver.delete')) throw fail('permission-denied', 'forbidden', 'You are not allowed to delete drivers')
  const driver = await deps.data.getDriver(input.uid)
  const user = await deps.data.getUser(input.uid)
  if (!driver || !user || driver.tenantId !== caller.tenantId || user.tenantId !== caller.tenantId || user.role !== 'driver') {
    throw fail('not-found', 'user-not-found', 'Driver not found')
  }
  const assigned = await deps.data.findDriverAssignments({ tenantId: caller.tenantId, driverIds: [input.uid] })
  if (assigned.has(input.uid)) throw fail('failed-precondition', 'driver-assigned', 'Remove this driver from their vehicle first')
  if (await deps.data.driverHasHistory(input.uid)) {
    throw fail('failed-precondition', 'has-history', 'This driver has history. Suspend them instead')
  }
  // Sign-in stops first: if a later step fails the account is dead, never half alive.
  await deps.auth.updateUser(input.uid, { disabled: true }).catch(() => undefined)
  await deps.auth.revokeRefreshTokens(input.uid).catch(() => undefined)
  await deps.data.deleteDriverTx({
    uid: input.uid,
    audit: audit(caller, 'user.delete', input.uid, { role: 'driver', contractorId: driver.contractorId }),
  })
  await deps.auth.deleteUser(input.uid).catch(() => undefined)
  return { ok: true }
}
