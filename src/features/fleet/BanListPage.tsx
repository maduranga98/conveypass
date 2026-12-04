import { useQueryClient } from '@tanstack/react-query'
import { Ban, Play } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { EmptyState } from '@/components/ui/EmptyState'
import { ErrorState } from '@/components/ui/ErrorState'
import { Input } from '@/components/ui/Input'
import { ListSkeleton } from '@/components/ui/Skeleton'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { useSession } from '@/features/auth/useAuth'
import { setVehicleStatus, updateUser } from '@/lib/api'
import { apiErrorMessage } from '@/lib/errors'
import { can } from '@/lib/permissions'
import { cn } from '@/lib/cn'
import { strings } from '@/lib/strings'
import { matchesSearch, usePaged } from '@/features/shared/list'
import { CapNotice, ShowMore } from '@/features/shared/ListStates'
import { useContractorList, useDrivers, useVehicles } from '@/features/shared/queries'

const t = strings.banList

type Tab = 'vehicles' | 'drivers'
interface Row {
  id: string
  title: string
  sub: string
  contractor: string
}

/**
 * Admin and Officer: every suspended vehicle and driver in one place. A suspended vehicle or driver is refused by the
 * approval flow and at the gate. Only the Admin can reinstate (the same actions as the Vehicles and Drivers screens).
 */
export default function BanListPage() {
  const { claims } = useSession()
  const queryClient = useQueryClient()
  const vehicles = useVehicles('admin')
  const drivers = useDrivers('admin')
  const contractors = useContractorList('admin')
  const [tab, setTab] = useState<Tab>('vehicles')
  const [search, setSearch] = useState('')
  const [target, setTarget] = useState<{ tab: Tab; id: string; title: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const canReinstate = can(claims.role, 'vehicle.setStatus')

  const names = useMemo(() => new Map((contractors.data ?? []).map((c) => [c.id, c.name])), [contractors.data])
  const vehicleRows = useMemo<Row[]>(
    () => (vehicles.data?.items ?? []).filter((v) => v.status === 'suspended').map((v) => ({ id: v.id, title: v.plateNo, sub: v.type, contractor: names.get(v.contractorId) ?? '' })),
    [vehicles.data, names],
  )
  const driverRows = useMemo<Row[]>(
    () => (drivers.data?.items ?? []).filter((d) => d.status === 'disabled').map((d) => ({ id: d.id, title: d.name, sub: '', contractor: names.get(d.contractorId) ?? '' })),
    [drivers.data, names],
  )
  // usePaged restarts whenever it gets a new array, so this must be stable between renders.
  const rows = useMemo(
    () => (tab === 'vehicles' ? vehicleRows : driverRows).filter((r) => matchesSearch(`${r.title} ${r.sub} ${r.contractor}`, search)),
    [tab, vehicleRows, driverRows, search],
  )
  const { visible, hasMore, remaining, showMore } = usePaged(rows)

  const reinstate = async () => {
    if (!target) return
    setBusy(true)
    try {
      if (target.tab === 'vehicles') await setVehicleStatus({ vehicleId: target.id, status: 'active' })
      else await updateUser({ uid: target.id, status: 'active' })
      await queryClient.invalidateQueries({ queryKey: [target.tab] })
      toast.success(t.reinstated)
    } catch (e) {
      toast.error(apiErrorMessage(e))
    } finally {
      setBusy(false)
      setTarget(null)
    }
  }

  const loading = vehicles.isPending || drivers.isPending || contractors.isPending
  const failed = vehicles.isError || drivers.isError || contractors.isError
  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: 'vehicles', label: t.vehicles, count: vehicleRows.length },
    { id: 'drivers', label: t.drivers, count: driverRows.length },
  ]

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
        <p className="mt-1 text-sm text-slate-600">{t.intro}</p>
      </div>

      {loading ? (
        <ListSkeleton />
      ) : failed ? (
        <ErrorState error={vehicles.error ?? drivers.error ?? contractors.error} onRetry={() => void Promise.all([vehicles.refetch(), drivers.refetch(), contractors.refetch()])} />
      ) : (
        <>
          <CapNotice show={vehicles.data?.capped === true || drivers.data?.capped === true} />
          <div role="tablist" aria-label={t.tabsLabel} className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
            {tabs.map((x) => (
              <button
                key={x.id}
                role="tab"
                type="button"
                aria-selected={tab === x.id}
                onClick={() => setTab(x.id)}
                className={cn(
                  'min-h-11 rounded-lg px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                  tab === x.id ? 'bg-surface text-ink shadow-sm' : 'text-slate-600 hover:text-ink',
                )}
              >
                {x.label} ({x.count})
              </button>
            ))}
          </div>
          <Input label={t.searchLabel} type="search" value={search} placeholder={t.searchPlaceholder} onChange={(e) => setSearch(e.target.value)} />
          {(tab === 'vehicles' ? vehicleRows : driverRows).length === 0 ? (
            <EmptyState icon={<Ban aria-hidden />} title={tab === 'vehicles' ? t.emptyVehicles : t.emptyDrivers} />
          ) : rows.length === 0 ? (
            <p role="status" className="rounded-xl border border-dashed border-slate-300 bg-surface px-4 py-8 text-center text-sm text-slate-600">
              {t.noMatch}
            </p>
          ) : (
            <ul role="tabpanel" className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-surface">
              {visible.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <p className={cn('truncate text-ink', tab === 'vehicles' ? 'font-mono text-base font-semibold tracking-wide' : 'font-medium')}>{r.title}</p>
                    <p className="truncate text-xs text-slate-600">{[r.sub, r.contractor].filter(Boolean).join(' · ')}</p>
                  </div>
                  <StatusBadge status={tab === 'vehicles' ? 'suspended' : 'disabled'} />
                  {canReinstate && (
                    <Button variant="secondary" size="sm" icon={<Play aria-hidden className="size-4" />} onClick={() => setTarget({ tab, id: r.id, title: r.title })}>
                      {t.reinstate}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {hasMore && <ShowMore remaining={remaining} onClick={showMore} />}
        </>
      )}

      <ConfirmDialog
        open={target !== null}
        title={t.reinstate}
        body={target ? (target.tab === 'vehicles' ? t.reinstateVehicleBody(target.title) : t.reinstateDriverBody(target.title)) : ''}
        confirmLabel={t.reinstate}
        loading={busy}
        onConfirm={() => void reinstate()}
        onCancel={() => setTarget(null)}
      />
    </div>
  )
}
