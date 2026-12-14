// "Export expired": the drivers whose licence or a required qualification has expired, and the vehicles with an expired
// insurance, registration or annual inspection, as CSV. Pure: computed from the stored dates against today (tenant timezone),
// not from the denormalised `eligibilityStatus`, which the daily job refreshes only once a night.
import { daysUntil } from '@/lib/expiry'
import { effectiveQualificationTypes, qualificationState, type QualificationTypeDef } from '@/lib/requirementLogic'
import type { Driver, Vehicle, WithId } from '@/types'
import { toCsv } from '@/features/vehicles/csv'

const expired = (date: string | null | undefined, today: string): date is string => !!date && daysUntil(date, today) < 0

export const DRIVER_EXPORT_COLUMNS = ['Name', 'Contractor', 'Phone', 'NIC', 'Licence no', 'Licence expiry', 'Expired qualifications', 'Status']
export const VEHICLE_EXPORT_COLUMNS = ['Plate', 'Type', 'Make / model', 'Contractor', 'Insurance expiry', 'Registration expiry', 'Annual inspection expiry', 'Expired documents', 'Status']

export function expiredDriverRows(
  drivers: readonly WithId<Driver>[],
  contractorName: (id: string) => string,
  types: readonly QualificationTypeDef[],
  today: string,
): Record<string, string>[] {
  const required = effectiveQualificationTypes(types as QualificationTypeDef[])
  const rows: Record<string, string>[] = []
  for (const d of drivers) {
    const licenceExpired = expired(d.licenseExpiry, today)
    const lapsed = required.flatMap((t) => {
      const record = d.qualifications?.[t.id]
      return qualificationState(record, today, 0) === 'expired' && record ? [`${t.name} (${record.expiresOn})`] : []
    })
    if (!licenceExpired && lapsed.length === 0) continue
    rows.push({
      Name: d.name,
      Contractor: contractorName(d.contractorId),
      Phone: d.phone ?? '',
      NIC: d.nicNo ?? '',
      'Licence no': d.licenseNo ?? '',
      'Licence expiry': licenceExpired ? `${d.licenseExpiry} (expired)` : (d.licenseExpiry ?? ''),
      'Expired qualifications': lapsed.join('; '),
      Status: d.status,
    })
  }
  return rows.sort((a, b) => (a.Contractor ?? '').localeCompare(b.Contractor ?? '') || (a.Name ?? '').localeCompare(b.Name ?? ''))
}

export function expiredVehicleRows(
  vehicles: readonly WithId<Vehicle>[],
  contractorName: (id: string) => string,
  today: string,
): Record<string, string>[] {
  const rows: Record<string, string>[] = []
  for (const v of vehicles) {
    const lapsed = [
      ['Insurance', v.insuranceExpiry],
      ['Registration', v.registrationExpiry],
      ['Annual inspection', v.annualInspectionExpiry],
    ].flatMap(([label, date]) => (expired(date, today) ? [`${label} (${date})`] : []))
    if (lapsed.length === 0) continue
    rows.push({
      Plate: v.plateNo,
      Type: v.type,
      'Make / model': v.makeModel ?? '',
      Contractor: contractorName(v.contractorId),
      'Insurance expiry': v.insuranceExpiry ?? '',
      'Registration expiry': v.registrationExpiry ?? '',
      'Annual inspection expiry': v.annualInspectionExpiry ?? '',
      'Expired documents': lapsed.join('; '),
      Status: v.status,
    })
  }
  return rows.sort((a, b) => (a.Contractor ?? '').localeCompare(b.Contractor ?? '') || (a.Plate ?? '').localeCompare(b.Plate ?? ''))
}

/** UTF-8 with a BOM so Excel reads names correctly; formula-like cells are escaped by `toCsv`. */
export const expiredCsv = (rows: Record<string, string>[], columns: string[]): string => String.fromCharCode(0xfeff) + toCsv(rows, columns)
