import { ArrowLeft, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { ErrorState } from '@/components/ui/ErrorState'
import { NotificationBanner } from '@/components/ui/NotificationBanner'
import { ListSkeleton } from '@/components/ui/Skeleton'
import { useSession } from '@/features/auth/useAuth'
import { PenaltyPhoto } from '@/features/penalties/PenaltyPhoto'
import { useTenantTimezone } from '@/features/penalties/queries'
import { useNow } from '@/features/passes/useToday'
import { cn } from '@/lib/cn'
import { isFinalStatus, isOpenStatus } from '@/lib/firstDayLogic'
import { can } from '@/lib/permissions'
import { strings } from '@/lib/strings'
import type { FirstDayCorrection, TemplateItem } from '@/types/firstDay'
import { CancelDialog, ExtendDialog, ReactivateDialog, VerifyDialog } from './FirstDayActions'
import { FirstDayStatusBadge } from './FirstDayStatusBadge'
import { basePath, countdown, formatWhen, type FirstDayViewer } from './model'
import { useFirstDay, useFirstDayEvents, useFirstDayTemplate, useVehiclePointsAt } from './queries'

const t = strings.firstDay
const d = t.detail

const chipTone: Record<FirstDayCorrection['status'], string> = {
  open: 'bg-accent text-ink',
  fixed_claimed: 'bg-slate-200 text-ink',
  verified: 'bg-success-strong text-on-solid',
  failed_again: 'bg-danger-strong text-on-solid',
}

type Dialog = 'verify' | 'extend' | 'cancel' | 'reactivate' | null

/** One inspection: header, documents, failed items with their correction state, the timeline and the actions the role may take. */
export default function FirstDayDetailPage({ viewer }: { viewer: FirstDayViewer }) {
  const { id } = useParams()
  const { claims } = useSession()
  const row = useFirstDay(id)
  const events = useFirstDayEvents(id)
  const template = useFirstDayTemplate()
  const tz = useTenantTimezone()
  const now = useNow()
  const [dialog, setDialog] = useState<Dialog>(null)
  const base = basePath(viewer)
  const items: TemplateItem[] = useMemo(() => template.data?.items ?? [], [template.data])

  const suspendedResult = row.data?.status === 'suspended_uncorrected'
  const pointedAt = useVehiclePointsAt(row.data?.vehicleId, row.data?.id, suspendedResult)

  const back = (
    <Link to={base} className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 hover:text-ink focus-visible:outline-2 focus-visible:outline-focus">
      <ArrowLeft aria-hidden className="size-4" />
      {t.back}
    </Link>
  )

  if (row.isPending || template.isPending) return <ListSkeleton />
  if (row.isError || template.isError) return <ErrorState error={row.error ?? template.error} onRetry={() => void Promise.all([row.refetch(), template.refetch()])} />
  const r = row.data
  if (!r) {
    return (
      <div className="space-y-4">
        {back}
        <EmptyState title={strings.apiErrors['inspection-not-found']} />
      </div>
    )
  }

  const left = countdown(r, now)
  const open = isOpenStatus(r.status)
  const hasOpenItems = r.failedItemIds.some((i) => ['open', 'failed_again'].includes(r.corrections[i]?.status ?? 'open'))
  const hasClaimed = r.failedItemIds.some((i) => r.corrections[i]?.status === 'fixed_claimed')
  const role = claims.role
  // A supervisor sees only what failed and why: no full checklist, signatures, documents or timeline.
  const justFailed = !can(role, 'firstDay.create') && !can(role, 'firstDay.verify')
  const failedItems = items.filter((i) => r.failedItemIds.includes(i.id))

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {back}
      <header className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-mono text-2xl font-semibold tracking-wide">{r.plate}</h1>
          <FirstDayStatusBadge status={r.status} lifted={r.suspensionLiftedAt !== undefined} />
        </div>
        <p className="text-sm text-slate-600">
          {r.referenceNo} · {r.location || strings.common.none} · {formatWhen(r.createdAt, tz)}
        </p>
        <p className="text-sm text-slate-600">{r.suspensionLiftedAt !== undefined && r.status === 'suspended_uncorrected' ? t.statusHint.lifted : t.statusHint[r.status]}</p>
        {r.status === 'cancelled' && r.cancelReason && <p className="text-sm text-slate-700">{d.cancelledReason(r.cancelReason)}</p>}
      </header>

      {(r.suspensionActive || (suspendedResult && pointedAt)) && (
        <NotificationBanner
          tone="error"
          action={
            <div className="flex flex-wrap gap-2">
              {can(role, 'firstDay.reactivate') && (
                <Button variant="secondary" onClick={() => setDialog('reactivate')}>
                  {t.actions.reactivate}
                </Button>
              )}
              {can(role, 'firstDay.create') && (
                <Link to={`${base}/new`} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-surface px-3 text-sm font-medium text-ink hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-focus">
                  <Plus aria-hidden className="size-4" />
                  {d.newInspection}
                </Link>
              )}
            </div>
          }
        >
          {d.vehicleSuspended}
        </NotificationBanner>
      )}
      {r.documentFailures.length > 0 && (
        <NotificationBanner tone="error" title={strings.firstDay.form.docsExpiredTitle}>
          {strings.firstDay.form.docsExpired(r.documentFailures.map((x) => strings.firstDay.form.docNames[x]).join(', '))}
        </NotificationBanner>
      )}

      {open && (
        <section className="space-y-3 rounded-xl border border-slate-200 bg-surface p-4" aria-label={d.deadline}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm text-slate-600">{d.deadline}</p>
            <p className="text-sm font-medium text-ink">{formatWhen(r.correctionDeadline, tz)}</p>
          </div>
          {left && <p className={cn('text-lg font-semibold', left.overdue ? 'text-danger' : 'text-ink')}>{left.text}</p>}
          {r.deadlineExtensions.length > 0 && (
            <div>
              <p className="text-xs font-medium text-slate-600">{d.extensions}</p>
              <ul className="mt-1 space-y-0.5 text-sm text-slate-700">
                {r.deadlineExtensions.map((x) => (
                  <li key={x.at}>{d.extensionLine(x.by.name, formatWhen(x.to, tz), x.reason)}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            {can(role, 'firstDay.verify') && (hasOpenItems || hasClaimed) && <Button onClick={() => setDialog('verify')}>{t.actions.verify}</Button>}
            {can(role, 'firstDay.extend') && (
              <Button variant="secondary" onClick={() => setDialog('extend')}>
                {t.actions.extend}
              </Button>
            )}
          </div>
        </section>
      )}

      {!justFailed && (
      <section className="space-y-3" aria-labelledby="fd-docs">
        <h2 id="fd-docs" className="text-lg font-semibold">
          {d.documents}
        </h2>
        <dl className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-3">
          <Fact label={t.form.revenueLicence} value={r.revenueLicenceExpiry ?? t.form.notTracked} />
          <Fact label={t.form.insurance} value={r.insuranceExpiry ?? t.form.notTracked} />
          <Fact label={t.form.driverLicenceNo} value={r.driverLicenceNo ?? t.form.notTracked} />
          <Fact label={t.form.capacity} value={r.capacity || strings.common.none} />
          <Fact label={t.form.fitnessCertNo} value={r.fitnessCertNo || strings.common.none} />
          <Fact label={t.form.section} value={r.section || strings.common.none} />
        </dl>
        {r.fitnessCertPhotoPath && <PenaltyPhoto path={r.fitnessCertPhotoPath} alt={t.form.fitnessCertPhoto} className="size-24" />}
      </section>
      )}

      {failedItems.length > 0 && (
        <section className="space-y-3" aria-labelledby="fd-failed">
          <h2 id="fd-failed" className="text-lg font-semibold">
            {d.failedItems}
          </h2>
          <ul className="space-y-3">
            {failedItems.map((i) => {
              const a = r.answers[i.id]
              const c = r.corrections[i.id]
              const status = c?.status ?? 'open'
              return (
                <li key={i.id} className="space-y-2 rounded-xl border border-slate-200 bg-surface p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="font-medium text-ink">
                      {i.order}. {i.textEn}
                      <span className="block text-sm font-normal text-slate-600">{i.textSi}</span>
                    </p>
                    <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', chipTone[status])}>{d.correction[status]}</span>
                  </div>
                  {a?.note && <p className="text-sm text-slate-700">{a.note}</p>}
                  {(a?.photoPaths?.length ?? 0) > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {a?.photoPaths?.map((p, n) => <PenaltyPhoto key={p} path={p} alt={d.photoAlt(n + 1)} className="size-20" />)}
                    </div>
                  )}
                  {c?.fixedBy && (
                    <div className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm">
                      <p className="font-medium text-ink">{d.fix}</p>
                      <p className="text-slate-600">{d.fixedBy(c.fixedBy.name, formatWhen(c.fixedAt, tz))}</p>
                      {c.fixNote && <p className="text-slate-700">{c.fixNote}</p>}
                      {(c.fixPhotoPaths?.length ?? 0) > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {c.fixPhotoPaths?.map((p, n) => <PenaltyPhoto key={p} path={p} alt={d.photoAlt(n + 1)} className="size-20" />)}
                        </div>
                      )}
                      {c.verifiedBy && <p className="text-slate-600">{d.verifiedBy(c.verifiedBy.name, formatWhen(c.verifiedAt, tz))}</p>}
                      {c.verifyNote && <p className="text-slate-700">{c.verifyNote}</p>}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {!justFailed && (
      <section className="space-y-2" aria-labelledby="fd-all">
        <details className="rounded-xl border border-slate-200 bg-surface">
          <summary id="fd-all" className="cursor-pointer px-4 py-3 text-lg font-semibold focus-visible:outline-2 focus-visible:outline-focus">
            {d.allItems}
          </summary>
          <ul className="divide-y divide-slate-100">
            {items.map((i) => {
              const a = r.answers[i.id]
              return (
                <li key={i.id} className="flex items-start justify-between gap-3 px-4 py-2.5 text-sm">
                  <span className="text-ink">
                    {i.order}. {i.textEn}
                    {a?.note && <span className="block text-slate-600">{a.note}</span>}
                  </span>
                  <span className="shrink-0 font-semibold text-ink">{a ? (a.answer === 'Y' ? t.form.yes : a.answer === 'N' ? t.form.no : t.form.na) : strings.common.none}</span>
                </li>
              )
            })}
          </ul>
        </details>
      </section>
      )}

      {!justFailed && (
      <>
      <section className="space-y-3" aria-labelledby="fd-sign">
        <h2 id="fd-sign" className="text-lg font-semibold">
          {t.form.inspector} / {t.form.contractorRep}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Signed name={r.inspectorName} designation={r.inspectorDesignation} path={r.inspectorSignaturePath} label={d.sig.inspector} />
          <Signed name={r.contractorRepName} designation={r.contractorRepDesignation} path={r.contractorRepSignaturePath} label={d.sig.contractor} />
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="fd-time">
        <h2 id="fd-time" className="text-lg font-semibold">
          {d.timeline}
        </h2>
        {events.isPending ? (
          <ListSkeleton />
        ) : events.isError ? (
          <ErrorState error={events.error} onRetry={() => void events.refetch()} />
        ) : (events.data ?? []).length === 0 ? (
          <p className="text-sm text-slate-600">{d.noTimeline}</p>
        ) : (
          <ol className="space-y-2 border-l-2 border-slate-200 pl-4">
            {events.data?.map((e, n) => (
              <li key={`${e.at}-${n}`} className="text-sm">
                <p className="font-medium text-ink">{d.events[e.type] ?? e.type}</p>
                <p className="text-xs text-slate-600">{formatWhen(e.at, tz)}</p>
                {typeof e.payload['reason'] === 'string' && <p className="text-slate-700">{e.payload['reason']}</p>}
              </li>
            ))}
          </ol>
        )}
      </section>
      </>
      )}

      {can(role, 'firstDay.cancel') && !isFinalStatus(r.status) && r.status !== 'draft' && (
        <div>
          <Button variant="secondary" onClick={() => setDialog('cancel')}>
            {t.actions.cancel}
          </Button>
        </div>
      )}

      <VerifyDialog open={dialog === 'verify'} onClose={() => setDialog(null)} row={r} items={items} />
      <ExtendDialog open={dialog === 'extend'} onClose={() => setDialog(null)} row={r} maxHours={template.data?.settings.maxCorrectionHours ?? 336} />
      <CancelDialog open={dialog === 'cancel'} onClose={() => setDialog(null)} row={r} />
      <ReactivateDialog open={dialog === 'reactivate'} onClose={() => setDialog(null)} row={r} />
    </div>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-slate-600">{label}</dt>
      <dd className="font-medium text-ink">{value}</dd>
    </div>
  )
}

function Signed({ name, designation, path, label }: { name: string; designation: string; path: string | null; label: string }) {
  return (
    <div className="space-y-2 rounded-xl border border-slate-200 bg-surface p-4">
      <p className="text-xs text-slate-600">{label}</p>
      <p className="font-medium text-ink">{name || strings.common.none}</p>
      {designation && <p className="text-sm text-slate-600">{designation}</p>}
      {path ? <PenaltyPhoto path={path} alt={label} className="h-20 w-full bg-surface" /> : <p className="text-xs text-slate-600">{d.sig.none}</p>}
    </div>
  )
}
