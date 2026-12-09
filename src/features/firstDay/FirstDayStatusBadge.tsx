import { cn } from '@/lib/cn'
import type { FirstDayStatus } from '@/lib/firstDayLogic'
import { strings } from '@/lib/strings'
import { STATUS_VIEW } from './model'

const tones = {
  neutral: 'bg-slate-100 text-slate-700',
  success: 'bg-success-strong text-on-solid',
  accent: 'bg-accent text-ink',
  danger: 'bg-danger-strong text-on-solid',
} as const

/** Passed (green), open (amber), suspended (red): always a word and an icon, never colour alone. */
export function FirstDayStatusBadge({ status, className }: { status: FirstDayStatus; className?: string }) {
  const { icon: Icon, tone } = STATUS_VIEW[status]
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold', tones[tone], className)}>
      <Icon aria-hidden className="size-3.5" />
      {strings.firstDay.status[status]}
    </span>
  )
}
