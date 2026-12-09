import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/Button'
import { ErrorState } from '@/components/ui/ErrorState'
import { Input } from '@/components/ui/Input'
import { NotificationBanner } from '@/components/ui/NotificationBanner'
import { ListSkeleton } from '@/components/ui/Skeleton'
import { useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/features/auth/useAuth'
import { updateFirstDayTemplate } from '@/lib/api'
import { apiErrorReason, apiErrorMessage } from '@/lib/errors'
import type { FirstDaySettings } from '@/lib/firstDayLogic'
import { strings } from '@/lib/strings'
import type { FirstDayTemplate } from '@/types/firstDay'
import { groupByCategory, SUGGESTED_CRITICAL_ITEM_IDS } from './model'
import { useFirstDayTemplate } from './queries'

const t = strings.firstDay.settingsPage

type Flags = { critical: boolean; allowNA: boolean; requiresEvidenceOnFail: boolean }

/** Admin: item flags (the wording is the paper form's and fixed), locations, sections and timing. Saved with the version it was loaded at. */
export default function FirstDaySettingsPage() {
  const template = useFirstDayTemplate()
  if (template.isPending) return <ListSkeleton />
  if (template.isError || !template.data) return <ErrorState error={template.error} onRetry={() => void template.refetch()} />
  return <SettingsForm data={template.data} />
}

function SettingsForm({ data }: { data: FirstDayTemplate }) {
  const { claims } = useSession()
  const qc = useQueryClient()
  const [flags, setFlags] = useState<Record<string, Flags>>(() =>
    Object.fromEntries(data.items.map((i) => [i.id, { critical: i.critical, allowNA: i.allowNA, requiresEvidenceOnFail: i.requiresEvidenceOnFail }])),
  )
  const [locations, setLocations] = useState<string[]>(data.locations)
  const [sections, setSections] = useState<string[]>(data.sections)
  const [settings, setSettings] = useState<FirstDaySettings>(data.settings)
  const [version, setVersion] = useState(data.version)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const patchFlag = (id: string, p: Partial<Flags>) => setFlags((f) => ({ ...f, [id]: { ...(f[id] as Flags), ...p } }))
  const setNum = (k: 'defaultCorrectionHours' | 'maxCorrectionHours' | 'reminderHoursBeforeDeadline', v: string) => setSettings({ ...settings, [k]: Number(v.replace(/\D/g, '')) })
  const valid = settings.defaultCorrectionHours >= 1 && settings.defaultCorrectionHours <= settings.maxCorrectionHours && settings.reminderHoursBeforeDeadline >= 1 && locations.length > 0

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const res = await updateFirstDayTemplate({
        expectedVersion: version,
        items: data.items.map((i) => ({ id: i.id, ...(flags[i.id] as Flags) })),
        locations,
        sections,
        settings,
      })
      toast.success(t.saved)
      setVersion(res.version)
      await qc.invalidateQueries({ queryKey: ['firstDayTemplate', claims.tenantId] })
    } catch (e) {
      setError(apiErrorReason(e) === 'invalid-input' ? t.invalid : apiErrorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8 pb-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
        <p className="mt-1 text-sm text-slate-600">{t.subtitle}</p>
      </div>
      {error && <NotificationBanner tone="error">{error}</NotificationBanner>}

      <section className="space-y-3" aria-labelledby="fds-items">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="fds-items" className="text-lg font-semibold">
              {t.items}
            </h2>
            <p className="text-sm text-slate-600">{t.itemsHint}</p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setFlags((f) => Object.fromEntries(Object.entries(f).map(([id, v]) => [id, SUGGESTED_CRITICAL_ITEM_IDS.includes(id) ? { ...v, critical: true } : v])))}
          >
            {t.applySuggested}
          </Button>
        </div>
        <p className="text-xs text-slate-600">{t.suggested}</p>
        {groupByCategory(data.items).map((g) => (
          <div key={g.category} className="overflow-hidden rounded-xl border border-slate-200 bg-surface">
            <h3 className="bg-slate-50 px-4 py-2 text-sm font-semibold text-ink">{g.category}</h3>
            <ul className="divide-y divide-slate-100">
              {g.items.map((i) => {
                const f = flags[i.id]
                if (!f) return null
                return (
                  <li key={i.id} className="space-y-2 px-4 py-3">
                    <p className="text-sm text-ink">
                      {i.order}. {i.textEn}
                      <span className="block text-slate-600">{i.textSi}</span>
                    </p>
                    <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
                      {(
                        [
                          ['critical', t.critical],
                          ['allowNA', t.allowNA],
                          ['requiresEvidenceOnFail', t.evidence],
                        ] as const
                      ).map(([k, label]) => (
                        <label key={k} className="inline-flex min-h-8 items-center gap-2">
                          <input type="checkbox" className="size-5 accent-brand" checked={f[k]} onChange={(e) => patchFlag(i.id, { [k]: e.target.checked })} />
                          {label}
                        </label>
                      ))}
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </section>

      <ListEditor title={t.locations} hint={t.locationsHint} values={locations} onChange={setLocations} />
      <ListEditor title={t.sections} hint={t.sectionsHint} values={sections} onChange={setSections} />

      <section className="space-y-3" aria-labelledby="fds-time">
        <h2 id="fds-time" className="text-lg font-semibold">
          {t.timing}
        </h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <Input label={t.defaultHours} inputMode="numeric" value={String(settings.defaultCorrectionHours)} onChange={(e) => setNum('defaultCorrectionHours', e.target.value)} />
          <Input label={t.maxHours} inputMode="numeric" value={String(settings.maxCorrectionHours)} onChange={(e) => setNum('maxCorrectionHours', e.target.value)} />
          <Input label={t.reminderHours} inputMode="numeric" value={String(settings.reminderHoursBeforeDeadline)} onChange={(e) => setNum('reminderHoursBeforeDeadline', e.target.value)} />
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="fds-gate">
        <h2 id="fds-gate" className="text-lg font-semibold">
          {t.gate}
        </h2>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-5 accent-brand" checked={settings.allowEntryDuringCorrection} onChange={(e) => setSettings({ ...settings, allowEntryDuringCorrection: e.target.checked })} />
          {t.allowEntry}
        </label>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-5 accent-brand" checked={settings.requireFirstDayInspection} onChange={(e) => setSettings({ ...settings, requireFirstDayInspection: e.target.checked })} />
          <span>
            {t.requireFirst}
            <span className="block text-xs text-slate-600">{t.requireHint}</span>
          </span>
        </label>
      </section>

      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-slate-600">{t.version(version)}</p>
        <Button loading={busy} disabled={!valid} onClick={() => void save()}>
          {t.save}
        </Button>
      </div>
    </div>
  )
}

/** A short list of names: add with Enter or the button, remove with the X. */
function ListEditor({ title, hint, values, onChange }: { title: string; hint: string; values: string[]; onChange: (v: string[]) => void }) {
  const [draft, setDraft] = useState('')
  const add = () => {
    const v = draft.trim()
    if (v && !values.some((x) => x.toLowerCase() === v.toLowerCase())) onChange([...values, v])
    setDraft('')
  }
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-sm text-slate-600">{hint}</p>
      </div>
      {values.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {values.map((v) => (
            <li key={v} className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-surface py-1 pr-1 pl-3 text-sm">
              {v}
              <button type="button" aria-label={t.removeEntry(v)} onClick={() => onChange(values.filter((x) => x !== v))} className="grid size-7 place-items-center rounded-full text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-focus">
                <X aria-hidden className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Input
          label={title}
          hideLabel
          placeholder={t.entryPlaceholder}
          value={draft}
          maxLength={40}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add()
            }
          }}
        />
        <Button variant="secondary" icon={<Plus aria-hidden className="size-4" />} onClick={add} disabled={!draft.trim()}>
          {t.addEntry}
        </Button>
      </div>
    </section>
  )
}
