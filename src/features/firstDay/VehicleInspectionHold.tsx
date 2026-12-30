import { Link } from 'react-router-dom'
import { NotificationBanner } from '@/components/ui/NotificationBanner'
import { useSession } from '@/features/auth/useAuth'
import { useTenantTimezone } from '@/features/penalties/queries'
import { can } from '@/lib/permissions'
import { strings } from '@/lib/strings'
import type { Vehicle } from '@/types'
import { formatWhen } from './model'
import { useFirstDay, useFirstDayTemplate } from './queries'

const t = strings.firstDay.hold

type Held = Pick<Vehicle, 'status' | 'inspectionSuspension' | 'firstDayInspection'>

/** Which inspection holds or warns the vehicle, if any. */
const heldBy = (v: Held): string | null => {
  if (v.status === 'suspended' && v.inspectionSuspension) return v.inspectionSuspension.inspectionId
  const s = v.firstDayInspection?.status
  return s === 'failed_open' || s === 'correction_submitted' || s === 'suspended_uncorrected' ? (v.firstDayInspection?.inspectionId ?? null) : null
}

/** Tells a reader of a vehicle (supervisor included) WHY it is suspended or in a correction period. Read only. */
export function VehicleInspectionHold({ vehicle }: { vehicle: Held }) {
  const { claims } = useSession()
  const id = heldBy(vehicle)
  const allowed = can(claims.role, 'firstDay.view') && id !== null
  const row = useFirstDay(allowed ? (id ?? undefined) : undefined)
  const template = useFirstDayTemplate()
  const tz = useTenantTimezone()
  if (!allowed || !row.data) return null
  const r = row.data
  const names = (template.data?.items ?? []).filter((i) => r.failedItemIds.includes(i.id))
  const suspended = (vehicle.status === 'suspended' && Boolean(vehicle.inspectionSuspension)) || vehicle.firstDayInspection?.status === 'suspended_uncorrected'
  const base = claims.role === 'safety' ? '/safety' : `/${claims.role}`
  return (
    <section className="space-y-2" aria-label={t.title}>
      <NotificationBanner tone={suspended ? 'error' : 'warning'} title={t.title}>
        <div className="space-y-2">
          <p>{suspended ? t.suspended : t.correcting(formatWhen(r.correctionDeadline, tz))}</p>
          {r.documentFailures.length > 0 && <p>{t.docs(r.documentFailures.map((x) => strings.firstDay.form.docNames[x]).join(', '))}</p>}
          {names.length > 0 && (
            <div>
              <p className="font-medium">{t.failedItems}</p>
              <ul className="list-disc pl-5">
                {names.map((i) => (
                  <li key={i.id}>
                    {i.order}. {i.textEn}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p>{t.who}</p>
          <Link to={`${base}/first-day/${r.id}`} className="font-medium underline focus-visible:outline-2 focus-visible:outline-focus">
            {t.open}
          </Link>
        </div>
      </NotificationBanner>
    </section>
  )
}
