import { GraduationCap, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import {
  MAX_QUALIFICATION_TYPES,
  MAX_QUALIFICATION_VALID_MONTHS,
  MIN_QUALIFICATION_VALID_MONTHS,
  QUALIFICATION_NAME_MAX,
  QUALIFICATION_VALID_MONTHS,
  validMonthsOk,
  type QualificationTypeDef,
} from '@/lib/requirementLogic'
import { strings } from '@/lib/strings'
import { newQualificationId, qualificationNameOk } from './reasons'
import { SettingsCard, settingsRowClass } from './SettingsCard'

const t = strings.qualifications.settings

/**
 * Add, rename and remove the qualifications every driver must hold, each with how many months one completion stays valid
 * (default 12). The months set the due date when a completion is recorded; it can still be changed per driver there.
 * Removing a type stops requiring it.
 */
export function QualificationTypesEditor({ items, onChange, showErrors, usingDefaults }: {
  items: QualificationTypeDef[]
  onChange: (items: QualificationTypeDef[]) => void
  showErrors: boolean
  usingDefaults: boolean
}) {
  const lowered = items.map((i) => i.name.trim().toLowerCase())
  const patch = (index: number, next: Partial<QualificationTypeDef>) => onChange(items.map((x, n) => (n === index ? { ...x, ...next } : x)))
  return (
    <SettingsCard id="qual" title={t.title} description={t.hint} icon={<GraduationCap />} isDefault={usingDefaults} defaultNote={t.usingDefaults}>
      {items.length === 0 && <p className="text-sm text-slate-600">{t.none}</p>}
      {items.length > 0 && (
        <div aria-hidden className="hidden grid-cols-[1fr_9rem_2.75rem] gap-2 px-3 text-xs font-medium text-slate-600 sm:grid">
          <span>{t.name}</span>
          <span>{t.validFor}</span>
        </div>
      )}
      <ul className="space-y-2">
        {items.map((item, i) => {
          const duplicate = item.name.trim() !== '' && lowered.indexOf(item.name.trim().toLowerCase()) !== i
          const months = item.validMonths ?? QUALIFICATION_VALID_MONTHS
          return (
            <li key={item.id} className={`grid grid-cols-[1fr_2.75rem] gap-2 sm:grid-cols-[1fr_9rem_2.75rem] ${settingsRowClass}`}>
              <div className="min-w-0">
                <Input
                  label={t.name}
                  hideLabel
                  value={item.name}
                  maxLength={QUALIFICATION_NAME_MAX}
                  error={showErrors && (!qualificationNameOk(item.name) || duplicate) ? t.nameError : undefined}
                  onChange={(e) => patch(i, { name: e.target.value })}
                />
              </div>
              <div className="order-3 col-span-2 sm:order-none sm:col-span-1">
                <Input
                  label={`${t.validFor}: ${item.name || t.name}`}
                  hideLabel
                  type="number"
                  inputMode="numeric"
                  min={MIN_QUALIFICATION_VALID_MONTHS}
                  max={MAX_QUALIFICATION_VALID_MONTHS}
                  step={1}
                  value={Number.isNaN(months) ? '' : String(months)}
                  trailing={<span aria-hidden className="mr-2 text-xs text-slate-600">{strings.common.monthsShort}</span>}
                  error={showErrors && !validMonthsOk(months) ? t.validForError : undefined}
                  onChange={(e) => patch(i, { validMonths: e.target.value === '' ? Number.NaN : Number(e.target.value) })}
                />
              </div>
              <Button variant="ghost" size="icon" aria-label={`${t.remove}: ${item.name}`} onClick={() => onChange(items.filter((_, n) => n !== i))}>
                <Trash2 aria-hidden className="size-4" />
              </Button>
            </li>
          )
        })}
      </ul>
      {items.length > 0 && <p className="text-xs text-slate-600">{t.validForHint}</p>}
      <Button
        variant="secondary"
        icon={<Plus aria-hidden className="size-4" />}
        disabled={items.length >= MAX_QUALIFICATION_TYPES}
        onClick={() => onChange([...items, { id: newQualificationId(), name: '', validMonths: QUALIFICATION_VALID_MONTHS }])}
      >
        {t.add}
      </Button>
      {items.length >= MAX_QUALIFICATION_TYPES && <p className="text-xs text-slate-500">{t.max}</p>}
    </SettingsCard>
  )
}
