import { MapPin, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { strings } from '@/lib/strings'
import { cleanUnloadLocation, MAX_UNLOAD_LOCATIONS, UNLOAD_LOCATION_MAX, UNLOAD_LOCATION_MIN } from '@/lib/visitLogic'
import { SettingsCard, settingsRowClass } from './SettingsCard'

const t = strings.admin.unloadLocations

/**
 * The named places the Yard Supervisor picks from (a dropdown) when a vehicle is unloaded. Optional: with no places the officer
 * types one, and "Other place" always lets them type a place that is not on the list. Names are stored as written.
 */
export function UnloadLocationsEditor({ items, onChange, showErrors }: { items: string[]; onChange: (items: string[]) => void; showErrors: boolean }) {
  const lowered = items.map((n) => cleanUnloadLocation(n).toLowerCase())
  return (
    <SettingsCard id="unload" title={t.title} description={t.hint} icon={<MapPin />}>
      {items.length === 0 && <p className="text-sm text-slate-600">{t.none}</p>}
      <ul className="grid gap-2 sm:grid-cols-2">
        {items.map((name, i) => {
          const clean = cleanUnloadLocation(name)
          const bad = clean.length < UNLOAD_LOCATION_MIN || clean.length > UNLOAD_LOCATION_MAX || lowered.indexOf(clean.toLowerCase()) !== i
          return (
            <li key={i} className={`flex items-start gap-2 ${settingsRowClass}`}>
              <div className="min-w-0 flex-1">
                <Input
                  label={`${t.name} ${i + 1}`}
                  hideLabel
                  value={name}
                  maxLength={UNLOAD_LOCATION_MAX}
                  placeholder={t.placeholder}
                  error={showErrors && bad ? t.nameError : undefined}
                  onChange={(e) => onChange(items.map((x, n) => (n === i ? e.target.value : x)))}
                />
              </div>
              <Button variant="ghost" size="icon" aria-label={`${t.remove}: ${name}`} onClick={() => onChange(items.filter((_, n) => n !== i))}>
                <Trash2 aria-hidden className="size-4" />
              </Button>
            </li>
          )
        })}
      </ul>
      <Button variant="secondary" icon={<Plus aria-hidden className="size-4" />} disabled={items.length >= MAX_UNLOAD_LOCATIONS} onClick={() => onChange([...items, ''])}>
        {t.add}
      </Button>
      {items.length >= MAX_UNLOAD_LOCATIONS && <p className="text-xs text-slate-500">{t.max}</p>}
    </SettingsCard>
  )
}
