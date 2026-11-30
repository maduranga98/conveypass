import type { ReactNode } from 'react'
import { strings } from '@/lib/strings'

/**
 * One block of Settings: icon, title, what it does, a "Default" chip while the company still uses the built-in values,
 * then the fields. Every editor uses it so the page reads as one list of cards.
 */
export function SettingsCard({ id, title, description, icon, isDefault, defaultNote, children }: {
  /** Prefix for the heading id (`${id}-title`), which labels the section. */
  id: string
  title: string
  description?: ReactNode
  icon?: ReactNode
  /** True while the stored value is absent and the defaults are shown. */
  isDefault?: boolean
  /** Explains what saving does to the defaults. Shown with the chip. */
  defaultNote?: string
  children: ReactNode
}) {
  return (
    <section aria-labelledby={`${id}-title`} className="rounded-2xl border border-slate-200 bg-surface">
      <header className="flex items-start gap-3 border-b border-slate-100 px-4 py-4 sm:px-5">
        {icon && (
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-700 [&>svg]:size-5">
            {icon}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={`${id}-title`} className="text-base font-semibold text-ink">{title}</h2>
            {isDefault && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">{strings.admin.settings.defaultChip}</span>}
          </div>
          {description && <div className="mt-0.5 text-sm text-slate-600">{description}</div>}
          {isDefault && defaultNote && <p className="mt-1 text-xs text-slate-600">{defaultNote}</p>}
        </div>
      </header>
      <div className="space-y-4 px-4 py-4 sm:px-5">{children}</div>
    </section>
  )
}

/** A row inside a card's list: a light panel, not another card. */
export const settingsRowClass = 'rounded-xl border border-slate-200 bg-slate-50 p-3'
