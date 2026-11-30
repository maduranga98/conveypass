import { DoorOpen, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { GATE_NAME_MAX, MAX_GATES, MIN_GATES, type GateDef } from '@/lib/gates'
import { strings } from '@/lib/strings'
import { gateNameOk, newGateId } from './reasons'
import { SettingsCard, settingsRowClass } from './SettingsCard'

const t = strings.admin.gates


/** Add, rename and remove gates. At least one always remains. */
export function GatesEditor({ items, onChange, showErrors, usingDefaults }: {
  items: GateDef[]
  onChange: (items: GateDef[]) => void
  showErrors: boolean
  usingDefaults: boolean
}) {
  return (
    <SettingsCard id="gates" title={t.title} description={t.hint} icon={<DoorOpen />} isDefault={usingDefaults} defaultNote={t.usingDefaults}>
      <ul className="space-y-2">
        {items.map((g, i) => (
          <li key={g.id} className={`flex items-start gap-2 ${settingsRowClass}`}>
            <div className="flex-1">
              <Input
                label={`${t.name} ${i + 1}`}
                hideLabel
                value={g.name}
                maxLength={GATE_NAME_MAX}
                error={showErrors && !gateNameOk(g.name) ? t.nameError : undefined}
                onChange={(e) => onChange(items.map((x, n) => (n === i ? { ...x, name: e.target.value } : x)))}
              />
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`${t.remove}: ${g.name}`}
              disabled={items.length <= MIN_GATES}
              onClick={() => onChange(items.filter((_, n) => n !== i))}
            >
              <Trash2 aria-hidden className="size-4" />
            </Button>
          </li>
        ))}
      </ul>
      {items.length < MIN_GATES && <p role="alert" className="text-sm text-danger">{t.min}</p>}
      <Button
        variant="secondary"
        icon={<Plus aria-hidden className="size-4" />}
        disabled={items.length >= MAX_GATES}
        onClick={() => onChange([...items, { id: newGateId(), name: '' }])}
      >
        {t.add}
      </Button>
      {items.length >= MAX_GATES && <p className="text-xs text-slate-500">{t.max}</p>}
    </SettingsCard>
  )
}
