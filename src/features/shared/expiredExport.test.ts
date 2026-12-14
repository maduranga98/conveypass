import { describe, expect, it } from 'vitest'
import type { Driver, Vehicle, WithId } from '@/types'
import { expiredCsv, expiredDriverRows, expiredVehicleRows, DRIVER_EXPORT_COLUMNS } from './expiredExport'

const TODAY = '2026-12-14'
const types = [{ id: 'safety', name: 'Safety induction' }, { id: 'dd', name: 'Defensive driving (DD)' }]
const qual = (expiresOn: string) => ({ completedOn: '2025-01-01', expiresOn, recordedByUid: 'a', recordedByName: 'A', recordedAt: 0 })
const driver = (id: string, over: Partial<Driver>) => ({ id, tenantId: 'T', contractorId: 'C1', name: id, phone: '0771234567', status: 'active', ...over }) as WithId<Driver>
const vehicle = (id: string, over: Partial<Vehicle>) => ({ id, tenantId: 'T', contractorId: 'C1', plateNo: id, plateKey: id, type: 'Lorry', assignedDriverIds: [], status: 'active', ...over }) as WithId<Vehicle>
const name = () => 'Haul Co'

describe('expiredDriverRows', () => {
  it('lists licence-expired and qualification-expired drivers only; today is still valid, missing is not expired', () => {
    const rows = expiredDriverRows(
      [
        driver('licOld', { licenseExpiry: '2026-12-13' }),
        driver('licToday', { licenseExpiry: TODAY }),
        driver('qualOld', { qualifications: { safety: qual('2026-01-01'), dd: qual('2027-01-01') } }),
        driver('qualMissing', { qualifications: {} }),
        driver('both', { licenseExpiry: '2026-01-01', qualifications: { dd: qual('2026-06-30') } }),
      ],
      name, types, TODAY,
    )
    expect(rows.map((r) => r.Name)).toEqual(['both', 'licOld', 'qualOld'])
    expect(rows.find((r) => r.Name === 'qualOld')?.['Expired qualifications']).toBe('Safety induction (2026-01-01)')
    expect(rows.find((r) => r.Name === 'both')).toMatchObject({ 'Licence expiry': '2026-01-01 (expired)', 'Expired qualifications': 'Defensive driving (DD) (2026-06-30)' })
  })
  it('ignores a qualification the company no longer requires', () => {
    expect(expiredDriverRows([driver('d', { qualifications: { old: qual('2020-01-01') } })], name, types, TODAY)).toEqual([])
  })
})

describe('expiredVehicleRows', () => {
  it('lists vehicles with an expired insurance, registration or annual inspection', () => {
    const rows = expiredVehicleRows(
      [
        vehicle('A1', { insuranceExpiry: '2026-12-01', registrationExpiry: '2027-01-01' }),
        vehicle('B2', { annualInspectionExpiry: '2026-11-30', insuranceExpiry: '2026-01-01' }),
        vehicle('C3', { insuranceExpiry: TODAY }),
        vehicle('D4', {}),
      ],
      name, TODAY,
    )
    expect(rows.map((r) => r.Plate)).toEqual(['A1', 'B2'])
    expect(rows[1]?.['Expired documents']).toBe('Insurance (2026-01-01); Annual inspection (2026-11-30)')
  })
})

describe('expiredCsv', () => {
  it('has a BOM, a header row and neutralises formulas', () => {
    const csv = expiredCsv([{ Name: '=cmd()', Contractor: 'X' }], ['Name', 'Contractor'])
    expect(csv.startsWith('﻿Name,Contractor')).toBe(true)
    expect(csv).toContain("'=cmd()")
    expect(DRIVER_EXPORT_COLUMNS[0]).toBe('Name')
  })
})
