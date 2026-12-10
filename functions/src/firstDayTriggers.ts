// Firestore trigger and schedule of Module 4B. Separate from the callables on purpose (like the pass notifications): the
// callables only write; this reacts. `retry: true` is safe: notification ids are deterministic and created with `create()`.
import { onDocumentWritten } from 'firebase-functions/v2/firestore'
import { onSchedule } from 'firebase-functions/v2/scheduler'
import { REGION } from './config.js'
import { DEFAULT_TIMEZONE, isValidTimezone } from './dates.js'
import { enforceFirstDayDeadlines, type FirstDayInspectionData } from './firstDay.js'
import { planFirstDayChange } from './firstDayNotifications.js'
import { firstDayPort } from './firstDayPort.js'
import { notifyDeps } from './notificationTriggers.js'
import { deliver } from './notifications.js'

const TRIGGER_REGION = process.env.FIRESTORE_TRIGGER_REGION || REGION

export const onFirstDayInspectionWritten = onDocumentWritten({ document: 'firstDayInspections/{id}', region: TRIGGER_REGION, retry: true }, async (event) => {
  const before = event.data?.before.exists ? (event.data.before.data() as FirstDayInspectionData) : null
  const after = event.data?.after.exists ? (event.data.after.data() as FirstDayInspectionData) : null
  if (!after || after.status === 'draft') return
  const deps = notifyDeps()
  const [tenant, template] = await Promise.all([deps.data.getTenant(after.tenantId), firstDayPort().getTemplate(after.tenantId)])
  const items = new Map((template?.items ?? []).map((i) => [i.id, i.textEn]))
  const tz = tenant?.timezone && isValidTimezone(tenant.timezone) ? tenant.timezone : DEFAULT_TIMEZONE
  const planned = planFirstDayChange(event.params.id, before, after, (id) => items.get(id) ?? id, tz)
  if (planned.length === 0) return
  const actor = after.updatedBy && after.updatedBy !== 'system' ? after.updatedBy : null
  await deliver(deps, after.tenantId, planned, actor, { fn: 'onFirstDayInspectionWritten', tenantId: after.tenantId })
})

/** Every 30 minutes: suspends vehicles whose correction deadline passed with items open, and reminds before the deadline. */
export const enforceFirstDayDeadlinesScheduled = onSchedule({ schedule: 'every 30 minutes', timeZone: 'Asia/Colombo', timeoutSeconds: 300 }, async () => {
  await enforceFirstDayDeadlines(firstDayPort(), Date.now())
})
