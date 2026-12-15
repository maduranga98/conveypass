import { ClipboardList, Plus, Settings } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Trash2 } from 'lucide-react'
import { EmptyState } from '@/components/ui/EmptyState'
import { ErrorState } from '@/components/ui/ErrorState'
import { FilterSelect } from '@/components/ui/FilterSelect'
import { SearchField } from '@/components/ui/SearchField'
import { ListSkeleton } from '@/components/ui/Skeleton'
import { useNow } from '@/features/passes/useToday'
import { usePaged } from '@/features/shared/list'
import { ClearFilters, ShowMore } from '@/features/shared/ListStates'
import { useTenantTimezone } from '@/features/penalties/queries'
import { can } from '@/lib/permissions'
import { FIRST_DAY_STATUSES, type FirstDayStatus } from '@/lib/firstDayLogic'
import { cn } from '@/lib/cn'
import { strings } from '@/lib/strings'
import { useSession } from '@/features/auth/useAuth'
import { DeleteDraftDialog } from './FirstDayActions'
import { FirstDayStatusBadge } from './FirstDayStatusBadge'
import { basePath, countdown, filterRows, formatWhen, NO_FILTERS, sortRows, type FirstDayViewer, type RowFilters } from './model'
import { useFirstDayList, useFirstDayTemplate } from './queries'

const t = strings.firstDay

const linkButton =
  'inline-flex h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus'

/** Inspections of the company (admin, Safety Officer) or of one contractor (supervisor). Open ones first, soonest deadline first. */
export default function FirstDayListPage({ viewer }: { viewer: FirstDayViewer }) {
  const { claims } = useSession()
  const list = useFirstDayList()
  const template = useFirstDayTemplate()
  const tz = useTenantTimezone()
  const now = useNow()
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [filters, setFilters] = useState<RowFilters>(NO_FILTERS)
  const base = basePath(viewer)

  // A supervisor only reads results: another person's unfinished draft is not shown.
  const hideDrafts = !can(claims.role, 'firstDay.create')
  const visibleData = useMemo(() => (hideDrafts ? (list.data ?? []).filter((r) => r.status !== 'draft') : (list.data ?? [])), [list.data, hideDrafts])
  const rows = useMemo(() => sortRows(filterRows(visibleData, filters, now)), [visibleData, filters, now])
  const { visible, hasMore, remaining, showMore } = usePaged(rows)
  const set = <K extends keyof RowFilters>(k: K, v: RowFilters[K]) => setFilters((f) => ({ ...f, [k]: v }))
  const filtered = filters !== NO_FILTERS && JSON.stringify(filters) !== JSON.stringify(NO_FILTERS)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
          <p className="mt-1 text-sm text-slate-600">{t.subtitle}</p>
        </div>
        <div className="flex gap-2">
          {can(claims.role, 'firstDay.template.manage') && (
            <Link to={`${base}/settings`} className={cn(linkButton, 'border border-slate-300 bg-surface text-ink hover:bg-slate-50')}>
              <Settings aria-hidden className="size-4" />
              {t.settings}
            </Link>
          )}
          {can(claims.role, 'firstDay.create') && (
            <Link to={`${base}/new`} className={cn(linkButton, 'bg-brand text-on-solid hover:bg-brand-hover')}>
              <Plus aria-hidden className="size-4" />
              {t.newInspection}
            </Link>
          )}
        </div>
      </div>

      {list.isPending ? (
        <ListSkeleton />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : visibleData.length === 0 ? (
        <EmptyState icon={<ClipboardList aria-hidden />} title={t.empty.title} body={t.empty.hint} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <SearchField label={t.filters.search} placeholder={t.filters.search} value={filters.search} onChange={(e) => set('search', e.target.value)} />
            <FilterSelect label={t.filters.status} value={filters.status} onChange={(e) => set('status', e.target.value as FirstDayStatus | 'all')}>
              <option value="all">{t.filters.allStatuses}</option>
              {FIRST_DAY_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t.status[s]}
                </option>
              ))}
            </FilterSelect>
            <FilterSelect label={t.filters.location} value={filters.location} onChange={(e) => set('location', e.target.value)}>
              <option value="all">{t.filters.allLocations}</option>
              {(template.data?.locations ?? []).map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </FilterSelect>
            <FilterSelect label={t.filters.due} value={filters.due} onChange={(e) => set('due', e.target.value as RowFilters['due'])}>
              <option value="any">{t.filters.anyDue}</option>
              <option value="24h">{t.filters.due24}</option>
              <option value="overdue">{t.filters.overdue}</option>
            </FilterSelect>
          </div>

          {rows.length === 0 ? (
            <EmptyState title={t.emptyFiltered} action={filtered ? <ClearFilters onClick={() => setFilters(NO_FILTERS)} /> : undefined} />
          ) : (
            <>
              <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-surface">
                {visible.map((r) => {
                  const left = countdown(r, now)
                  const href = r.status === 'draft' && can(claims.role, 'firstDay.create') ? `${base}/new?draft=${r.id}` : `${base}/${r.id}`
                  return (
                    <li key={r.id} className="flex items-center">
                      <Link to={href} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus">
                        <span className="min-w-0 flex-1">
                          <span className="block font-mono text-base font-semibold tracking-wide text-ink">{r.plate}</span>
                          <span className="block text-xs text-slate-600">
                            {r.referenceNo} · {r.location || strings.common.none} · {formatWhen(r.createdAt, tz)}
                          </span>
                        </span>
                        {r.failedItemIds.length > 0 && <span className="text-sm text-slate-700">{t.failedCount(r.failedItemIds.length)}</span>}
                        {left && <span className={cn('text-sm font-medium', left.overdue ? 'text-danger' : 'text-ink')}>{left.text}</span>}
                        <FirstDayStatusBadge status={r.status} lifted={r.suspensionLiftedAt !== undefined} />
                      </Link>
                      {r.status === 'draft' && can(claims.role, 'firstDay.delete') && (
                        <button
                          type="button"
                          aria-label={`${t.actions.deleteDraft}: ${r.plate}`}
                          onClick={() => setDeleteId(r.id)}
                          className="mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
                        >
                          <Trash2 aria-hidden className="size-4" />
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
              {hasMore && <ShowMore remaining={remaining} onClick={showMore} />}
            </>
          )}
        </>
      )}
      {deleteId && <DeleteDraftDialog open onClose={() => setDeleteId(null)} inspectionId={deleteId} />}
    </div>
  )
}
