import { AlertTriangle, Ban, CheckCircle2, CircleDashed, Clock, RefreshCw, XCircle, type LucideIcon } from 'lucide-react'
import { DEFAULT_TIMEZONE } from '@/lib/dates'
import { evaluateInspection, isOpenStatus, type AnswerInput, type FirstDayStatus } from '@/lib/firstDayLogic'
import { strings } from '@/lib/strings'
import type { FirstDayInspection, TemplateItem } from '@/types/firstDay'

const t = strings.firstDay

/** Which screens a first-day list serves: the whole company (admin, Safety Officer) or one contractor (supervisor). */
export type FirstDayViewer = 'admin' | 'officer' | 'safety' | 'supervisor'

export const basePath = (viewer: FirstDayViewer): string => `/${viewer}/first-day`

export type FirstDayRow = FirstDayInspection & { id: string }

const dateTime = (tz: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
export const formatWhen = (ms: number | null | undefined, tz = DEFAULT_TIMEZONE): string => (ms ? dateTime(tz).format(ms) : strings.common.none)

/** Status as a word, an icon and a tone (never colour alone). */
export const STATUS_VIEW: Record<FirstDayStatus, { icon: LucideIcon; tone: 'neutral' | 'success' | 'accent' | 'danger' }> = {
  draft: { icon: CircleDashed, tone: 'neutral' },
  passed: { icon: CheckCircle2, tone: 'success' },
  failed_open: { icon: AlertTriangle, tone: 'accent' },
  correction_submitted: { icon: RefreshCw, tone: 'accent' },
  passed_after_correction: { icon: CheckCircle2, tone: 'success' },
  suspended_uncorrected: { icon: Ban, tone: 'danger' },
  cancelled: { icon: XCircle, tone: 'neutral' },
}
export { Clock }

/** "2 d 4 h", "5 h 10 min", "12 min": the two largest units. */
export function spanText(ms: number): string {
  const min = Math.max(1, Math.round(Math.abs(ms) / 60_000))
  const d = Math.floor(min / 1440)
  const h = Math.floor((min % 1440) / 60)
  const m = min % 60
  if (d > 0) return h > 0 ? `${d} d ${h} h` : `${d} d`
  if (h > 0) return m > 0 ? `${h} h ${m} min` : `${h} h`
  return `${m} min`
}

/** The deadline as a countdown while the inspection is open, "" otherwise. */
export function countdown(r: Pick<FirstDayInspection, 'status' | 'correctionDeadline'>, nowMs: number): { text: string; overdue: boolean } | null {
  if (!isOpenStatus(r.status) || r.correctionDeadline === null) return null
  const left = r.correctionDeadline - nowMs
  return left >= 0 ? { text: t.left(spanText(left)), overdue: false } : { text: t.overdueBy(spanText(left)), overdue: true }
}

/** Open inspections first, soonest deadline first; everything else newest first. */
export function sortRows(rows: FirstDayRow[]): FirstDayRow[] {
  const open = (r: FirstDayRow) => isOpenStatus(r.status) && r.correctionDeadline !== null
  return [...rows].sort((a, b) => {
    if (open(a) !== open(b)) return open(a) ? -1 : 1
    if (open(a) && open(b)) return (a.correctionDeadline ?? 0) - (b.correctionDeadline ?? 0)
    return b.createdAt - a.createdAt
  })
}

export interface RowFilters {
  status: FirstDayStatus | 'all'
  location: string
  due: 'any' | '24h' | 'overdue'
  search: string
}
export const NO_FILTERS: RowFilters = { status: 'all', location: 'all', due: 'any', search: '' }

export function filterRows(rows: FirstDayRow[], f: RowFilters, nowMs: number): FirstDayRow[] {
  const q = f.search.trim().toLowerCase()
  return rows.filter((r) => {
    if (f.status !== 'all' && r.status !== f.status) return false
    if (f.location !== 'all' && r.location !== f.location) return false
    if (f.due !== 'any') {
      if (!isOpenStatus(r.status) || r.correctionDeadline === null) return false
      const left = r.correctionDeadline - nowMs
      if (f.due === 'overdue' ? left >= 0 : left < 0 || left > 24 * 3_600_000) return false
    }
    return !q || r.plate.toLowerCase().includes(q) || r.referenceNo.toLowerCase().includes(q)
  })
}

/** Items grouped by category in form order: one step per category. */
export function groupByCategory(items: TemplateItem[]): { category: string; items: TemplateItem[] }[] {
  const out: { category: string; items: TemplateItem[] }[] = []
  for (const item of [...items].sort((a, b) => a.order - b.order)) {
    const last = out.find((g) => g.category === item.category)
    if (last) last.items.push(item)
    else out.push({ category: item.category, items: [item] })
  }
  return out
}

/** The same evaluator as the server: which items still need an answer or a note, and which would fail. */
export function checkForm(items: TemplateItem[], answers: Record<string, AnswerInput | undefined>) {
  return evaluateInspection(items, answers)
}

export const answeredCount = (items: TemplateItem[], answers: Record<string, AnswerInput | undefined>): number => items.filter((i) => answers[i.id] !== undefined).length

/** Photo and signature paths live in the inspection's own folder (Storage rules and the server accept exactly this). */
export const inspectionFolder = (tenantId: string, id: string): string => `tenants/${tenantId}/firstDay/${id}/`

/** Brakes, handbrake, steering, tyres and seat belts: the suggestion on the settings page (same ids as the server's `SUGGESTED_CRITICAL_ITEM_IDS`). */
export const SUGGESTED_CRITICAL_ITEM_IDS: readonly string[] = ['i05', 'i06', 'i17', 'i18', 'i24']
