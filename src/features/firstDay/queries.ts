import { useQuery } from '@tanstack/react-query'
import { collection, doc, limit, orderBy, query, where } from 'firebase/firestore'
import { useSession } from '@/features/auth/useAuth'
import { db } from '@/lib/firebase'
import { getFirstDayTemplate } from '@/lib/api'
import { liveDoc, liveQuery, useLiveQuery } from '@/lib/liveQuery'
import type { Vehicle } from '@/types'
import type { FirstDayEvent, FirstDayInspection } from '@/types/firstDay'
import type { FirstDayRow } from './model'

/** The newest inspections (bounded: no unbounded listeners). A supervisor's query carries their contractor, as the rules require. */
export const LIST_LIMIT = 100

export function useFirstDayList() {
  const { claims } = useSession()
  const contractorId = claims.role === 'supervisor' ? claims.contractorId : null
  return useLiveQuery(
    ['firstDay', claims.tenantId, contractorId ?? 'all'],
    liveQuery(
      query(
        collection(db, 'firstDayInspections'),
        where('tenantId', '==', claims.tenantId),
        ...(contractorId ? [where('contractorId', '==', contractorId)] : []),
        orderBy('createdAt', 'desc'),
        limit(LIST_LIMIT),
      ),
      (snap): FirstDayRow[] => snap.docs.map((d) => ({ ...(d.data() as FirstDayInspection), id: d.id })),
    ),
    claims.role !== 'supervisor' || contractorId !== null,
  )
}

export function useFirstDay(id: string | undefined) {
  const { claims } = useSession()
  return useLiveQuery(
    ['firstDay', 'one', claims.tenantId, id ?? ''],
    liveDoc(doc(db, 'firstDayInspections', id ?? '_'), (snap): FirstDayRow | null => (snap.exists() ? { ...(snap.data() as FirstDayInspection), id: snap.id } : null)),
    Boolean(id),
  )
}

/** True while the vehicle still points at this inspection, so its result still counts at the gate. */
export function useVehiclePointsAt(vehicleId: string | undefined, inspectionId: string | undefined, enabled: boolean): boolean {
  const { claims } = useSession()
  const row = useLiveQuery(
    ['firstDay', 'vehiclePointer', claims.tenantId, vehicleId ?? ''],
    liveDoc(doc(db, 'vehicles', vehicleId ?? '_'), (snap): string | null => (snap.data() as Pick<Vehicle, 'firstDayInspection'> | undefined)?.firstDayInspection?.inspectionId ?? null),
    enabled && Boolean(vehicleId),
  )
  return inspectionId !== undefined && row.data === inspectionId
}

/** The inspection's event record, oldest first. The query carries the same clauses as the rules. */
export function useFirstDayEvents(id: string | undefined) {
  const { claims } = useSession()
  const contractorId = claims.role === 'supervisor' ? claims.contractorId : null
  return useLiveQuery(
    ['firstDay', 'events', claims.tenantId, id ?? ''],
    liveQuery(
      query(
        collection(db, 'firstDayInspectionEvents'),
        where('tenantId', '==', claims.tenantId),
        ...(contractorId ? [where('contractorId', '==', contractorId)] : []),
        where('inspectionId', '==', id ?? '_'),
        orderBy('at', 'asc'),
        limit(100),
      ),
      (snap): FirstDayEvent[] => snap.docs.map((d) => d.data() as FirstDayEvent),
    ),
    // A supervisor reads only the failed points, not the timeline (and needs no extra index for it).
    Boolean(id) && claims.role !== 'supervisor',
  )
}

/** The company's template (read through the callable: the first call stores the defaults). Cached for five minutes. */
export function useFirstDayTemplate() {
  const { claims } = useSession()
  return useQuery({ queryKey: ['firstDayTemplate', claims.tenantId], queryFn: () => getFirstDayTemplate(undefined), staleTime: 5 * 60_000 })
}
