import { Truck, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/Badge'
import { EmptyState } from '@/components/ui/EmptyState'
import { ErrorState } from '@/components/ui/ErrorState'
import { Input } from '@/components/ui/Input'
import { ListSkeleton } from '@/components/ui/Skeleton'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { deleteDriver, deleteVehicle } from '@/lib/api'
import { strings } from '@/lib/strings'
import { DeleteRecordButton } from '@/features/shared/DeleteRecordButton'
import { matchesSearch, usePaged } from '@/features/shared/list'
import { CapNotice, ShowMore } from '@/features/shared/ListStates'
import { useContractorList, useDrivers, useVehicles } from '@/features/shared/queries'

const t = strings.fleet

/**
 * Officer: the company's vehicles or drivers with one action, Delete (the server refuses anything with history).
 * Everything else about these records (add, edit, suspend) stays with the Admin and supervisors.
 */
export default function FleetPage({ kind }: { kind: 'vehicles' | 'drivers' }) {
  const vehicles = useVehicles('admin', { enabled: kind === 'vehicles' })
  const drivers = useDrivers('admin', { enabled: kind === 'drivers' })
  const contractors = useContractorList('admin')
  const [search, setSearch] = useState('')
  const list = kind === 'vehicles' ? vehicles : drivers
  const contractorNames = useMemo(() => new Map((contractors.data ?? []).map((c) => [c.id, c.name])), [contractors.data])

  const rows = useMemo(() => {
    const items =
      kind === 'vehicles'
        ? (vehicles.data?.items ?? []).map((v) => ({ id: v.id, title: v.plateNo, mono: true, sub: v.type, contractorId: v.contractorId, status: v.status }))
        : (drivers.data?.items ?? []).map((d) => ({ id: d.id, title: d.name, mono: false, sub: '', contractorId: d.contractorId, status: d.status }))
    return items.filter((r) => matchesSearch(`${r.title} ${r.sub} ${contractorNames.get(r.contractorId) ?? ''}`, search))
  }, [kind, vehicles.data, drivers.data, contractorNames, search])
  const { visible, hasMore, remaining, showMore } = usePaged(rows)

  const Icon = kind === 'vehicles' ? Truck : Users
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{kind === 'vehicles' ? t.vehiclesTitle : t.driversTitle}</h1>
        <p className="mt-1 text-sm text-slate-600">{t.intro}</p>
      </div>
      {list.isPending || contractors.isPending ? (
        <ListSkeleton />
      ) : list.isError || contractors.isError ? (
        <ErrorState error={list.error ?? contractors.error} onRetry={() => void Promise.all([list.refetch(), contractors.refetch()])} />
      ) : (list.data?.items ?? []).length === 0 ? (
        <EmptyState icon={<Icon aria-hidden />} title={strings.list.noMatchTitle} body={strings.list.noMatchBody} />
      ) : (
        <>
          <CapNotice show={list.data?.capped === true} />
          <Input label={strings.banList.searchLabel} type="search" value={search} placeholder={strings.banList.searchPlaceholder} onChange={(e) => setSearch(e.target.value)} />
          {rows.length === 0 ? (
            <p role="status" className="rounded-xl border border-dashed border-slate-300 bg-surface px-4 py-8 text-center text-sm text-slate-600">
              {strings.banList.noMatch}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-surface">
              {visible.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <p className={r.mono ? 'truncate font-mono text-base font-semibold tracking-wide text-ink' : 'truncate font-medium text-ink'}>{r.title}</p>
                    <p className="truncate text-xs text-slate-600">{[r.sub, contractorNames.get(r.contractorId)].filter(Boolean).join(' · ')}</p>
                  </div>
                  {r.sub !== '' && <Badge>{r.sub}</Badge>}
                  <StatusBadge status={r.status} />
                  <DeleteRecordButton
                    queryKey={kind}
                    title={kind === 'vehicles' ? strings.deletion.vehicleTitle : strings.deletion.driverTitle}
                    body={kind === 'vehicles' ? strings.deletion.vehicleBody(r.title) : strings.deletion.driverBody(r.title)}
                    doneMessage={kind === 'vehicles' ? strings.deletion.vehicleDone : strings.deletion.driverDone}
                    run={() => (kind === 'vehicles' ? deleteVehicle({ vehicleId: r.id }) : deleteDriver({ uid: r.id }))}
                    onDeleted={() => undefined}
                  />
                </li>
              ))}
            </ul>
          )}
          {hasMore && <ShowMore remaining={remaining} onClick={showMore} />}
        </>
      )}
    </div>
  )
}
