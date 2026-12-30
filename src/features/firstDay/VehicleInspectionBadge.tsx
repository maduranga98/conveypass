import { AlertTriangle, Ban, RefreshCw } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { strings } from '@/lib/strings'
import type { Vehicle } from '@/types'

const t = strings.firstDay.vehicleBadge

/** Why a vehicle is held, or warned, by its first-day inspection. Word and icon, never colour alone. Renders nothing otherwise. */
export function VehicleInspectionBadge({ vehicle }: { vehicle: Pick<Vehicle, 'status' | 'inspectionSuspension' | 'firstDayInspection'> }) {
  const s = vehicle.firstDayInspection?.status
  if ((vehicle.status === 'suspended' && vehicle.inspectionSuspension) || s === 'suspended_uncorrected') {
    return (
      <Badge tone="danger">
        <Ban aria-hidden className="mr-1 size-3" />
        {t.suspended}
      </Badge>
    )
  }
  if (s === 'failed_open' || s === 'correction_submitted') {
    return (
      <Badge tone="accent">
        {s === 'failed_open' ? <AlertTriangle aria-hidden className="mr-1 size-3" /> : <RefreshCw aria-hidden className="mr-1 size-3" />}
        {s === 'failed_open' ? t.issues : t.recheck}
      </Badge>
    )
  }
  return null
}
