// Who is told when a first-day inspection changes. A Firestore trigger (firstDayTriggers.ts) compares before and after; this
// pure planner decides, and the shared delivery (`deliver`, deterministic ids, push) sends. Nothing in firstDay.ts notifies.
import { DOCUMENTS_EXPIRED_LABEL, type FirstDayStatus } from './firstDayLogic.js'
import type { FirstDayInspectionData } from './firstDay.js'
import type { PlannedNotification, RecipientSpec } from './notifications.js'
import { templates } from './notificationTemplates.js'
import type { Role } from './types.js'

const DOC_LABELS: Record<string, string> = { revenueLicence: 'Revenue licence', insurance: 'Insurance', driverLicence: 'Driver licence' }

/** `yyyy-MM-dd HH:mm` in the company timezone. */
export function formatDeadline(ms: number | null, timezone: string): string {
  if (ms === null) return 'the deadline'
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(ms))
      .map((x) => [x.type, x.value]),
  )
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`
}

const link =
  (id: string) =>
  (role: Role): string =>
    role === 'driver' || role === 'officer' || role === 'security' || role === 'yard' ? (role === 'driver' ? '/driver' : '/') : `/${role}/first-day/${id}`

/**
 * What a write to `firstDayInspections/{id}` means for people. Looks at status, the correction round and the reminder flag only:
 * a draft autosave, a deadline extension or a verification of some items produces nothing.
 */
export function planFirstDayChange(
  id: string,
  before: FirstDayInspectionData | null,
  after: FirstDayInspectionData | null,
  labelOf: (itemId: string) => string,
  timezone: string,
): PlannedNotification[] {
  if (!after || after.status === 'draft') return []
  const was: FirstDayStatus | null = before?.status ?? null
  const base = { sourceId: id, vehicleId: after.vehicleId, link: link(id) }
  const supervisors: RecipientSpec = { kind: 'supervisors', contractorId: after.contractorId }
  const driver: RecipientSpec[] = after.driverId ? [{ kind: 'user', uid: after.driverId }] : []
  const plate = after.plate
  const fresh = was === null || was === 'draft'

  if (fresh && after.status === 'failed_open') {
    return [
      {
        ...base,
        event: 'firstDayFailed',
        attempt: 0,
        type: 'inspection_failed',
        to: [supervisors, ...driver],
        text: templates.inspectionFailed({
          plateNo: plate,
          failed: after.failedItemIds.length,
          top: after.failedItemIds.slice(0, 3).map(labelOf),
          deadline: formatDeadline(after.correctionDeadline, timezone),
        }),
      },
    ]
  }
  if (fresh && after.status === 'suspended_uncorrected') {
    const reason = after.documentFailures.length > 0 ? `${DOCUMENTS_EXPIRED_LABEL} (${after.documentFailures.map((d) => DOC_LABELS[d] ?? d).join(', ')})` : `critical item failed (${after.failedItemIds.slice(0, 3).map(labelOf).join(', ')})`
    return [
      { ...base, event: 'firstDayCritical', attempt: 0, type: 'inspection_critical_failure', to: [supervisors, { kind: 'safety' }, ...driver], text: templates.inspectionCritical({ plateNo: plate, reason }) },
    ]
  }
  if (was === 'failed_open' && after.status === 'suspended_uncorrected') {
    return [
      { ...base, event: 'firstDaySuspended', attempt: 0, type: 'inspection_auto_suspended', to: [supervisors, { kind: 'safety' }, { kind: 'admins' }, ...driver], text: templates.inspectionSuspended({ plateNo: plate }) },
    ]
  }
  if (after.status === 'correction_submitted' && (was !== 'correction_submitted' || before?.correctionRound !== after.correctionRound)) {
    return [
      {
        ...base,
        event: 'firstDayCorrection',
        attempt: after.correctionRound,
        type: 'inspection_correction_submitted',
        to: [{ kind: 'user', uid: after.inspectorId, role: after.inspectorRole }],
        text: templates.inspectionCorrectionSubmitted({ plateNo: plate }),
      },
    ]
  }
  if (after.status === 'passed_after_correction' && was !== 'passed_after_correction') {
    return [{ ...base, event: 'firstDayCleared', attempt: 0, type: 'inspection_passed_after_correction', to: [supervisors, ...driver], text: templates.inspectionCleared({ plateNo: plate }) }]
  }
  if (after.status === 'failed_open' && before && !before.reminderSent && after.reminderSent) {
    const open = after.failedItemIds.filter((i) => after.corrections[i]?.status === 'open' || after.corrections[i]?.status === 'failed_again').length
    return [
      { ...base, event: 'firstDayReminder', attempt: after.deadlineExtensions.length, type: 'inspection_reminder', to: [supervisors], text: templates.inspectionReminder({ plateNo: plate, open }) },
    ]
  }
  return []
}
