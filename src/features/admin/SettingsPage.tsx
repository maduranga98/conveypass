import { useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Building2, ClipboardList, DoorOpen, Globe, Plus, SlidersHorizontal, Trash2, Truck } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useBlocker, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { ErrorState } from '@/components/ui/ErrorState'
import { Input, Select } from '@/components/ui/Input'
import { NotificationBanner } from '@/components/ui/NotificationBanner'
import { Skeleton } from '@/components/ui/Skeleton'
import { useSession } from '@/features/auth/useAuth'
import { markSettingsVisited } from '@/features/onboarding/storage'
import { useTenant } from '@/features/passes/queries'
import { useVehicles } from '@/features/shared/queries'
import { updateTenantSettings } from '@/lib/api'
import { cn } from '@/lib/cn'
import { DEFAULT_TIMEZONE } from '@/lib/dates'
import { DEFAULT_CHECKLIST, DEFAULT_PASS_SETTINGS, type ChecklistItemDef, type PassSettings } from '@/lib/defaultChecklist'
import { DEFAULT_REJECTION_REASONS, type RejectionReasonDef } from '@/lib/defaultRejectionReasons'
import { slaOf, type SlaSettings } from '@/lib/defaultSla'
import { apiErrorMessage } from '@/lib/errors'
import { DEFAULT_EXPIRY_WARNING_DAYS } from '@/lib/expiry'
import { DEFAULT_GATES, MIN_GATES, type GateDef } from '@/lib/gates'
import { effectiveQualificationTypes, type QualificationTypeDef } from '@/lib/requirementLogic'
import { strings } from '@/lib/strings'
import { effectiveVehicleTypes } from '@/lib/vehicleTypes'
import { cleanUnloadLocation, dwellLimitHoursOf, dwellLimitOk, unloadLocationsOf, unloadLocationsOk } from '@/lib/visitLogic'
import type { Tenant } from '@/types'
import { AdminsCard } from './AdminsCard'
import { DwellEditor } from './DwellEditor'
import { ExpiryEditor } from './ExpiryEditor'
import { GatesEditor } from './GatesEditor'
import { QualificationTypesEditor } from './QualificationTypesEditor'
import { expiryDaysOk, gateNameOk, MAX_REASONS, MIN_REASONS, qualificationTypesOk, reasonLabelOk, retentionOk, slaOk, vehicleTypesOk } from './reasons'
import { RejectionReasonsEditor } from './RejectionReasonsEditor'
import { RetentionEditor } from './RetentionEditor'
import { SettingsCard, settingsRowClass } from './SettingsCard'
import { SlaEditor } from './SlaEditor'
import { UnloadLocationsEditor } from './UnloadLocationsEditor'
import { VehicleTypesEditor } from './VehicleTypesEditor'

const t = strings.admin.settings
const MAX_ITEMS = 12

const TABS = ['passes', 'gate', 'fleet', 'workspace'] as const
type TabId = (typeof TABS)[number]
const isTab = (v: string | null): v is TabId => TABS.some((x) => x === v)
const TAB_ICONS: Record<TabId, ReactNode> = {
  passes: <ClipboardList aria-hidden className="size-5" />,
  gate: <DoorOpen aria-hidden className="size-5" />,
  fleet: <Truck aria-hidden className="size-5" />,
  workspace: <Building2 aria-hidden className="size-5" />,
}

/** Ids are generated once, when an item is added, and never edited: passes keep answers by id. */
const newId = (): string => `custom_${Math.random().toString(36).slice(2, 8)}`
const labelOk = (label: string): boolean => label.trim().length >= 3 && label.trim().length <= 60
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

interface Values {
  checklist: ChecklistItemDef[]
  settings: PassSettings
  reasons: RejectionReasonDef[]
  gates: GateDef[]
  unloadLocations: string[]
  sla: SlaSettings
  retentionDays: number
  vehicleTypes: string[]
  expiryWarningDays: number
  dwellLimitHours: number
  qualificationTypes: QualificationTypeDef[]
}

const valuesOf = (tenant: Tenant | null): Values => ({
  checklist: tenant?.checklist && tenant.checklist.length > 0 ? tenant.checklist : [...DEFAULT_CHECKLIST],
  settings: { ...DEFAULT_PASS_SETTINGS, ...tenant?.passSettings },
  reasons: tenant?.rejectionReasons && tenant.rejectionReasons.length > 0 ? tenant.rejectionReasons : [...DEFAULT_REJECTION_REASONS],
  gates: tenant?.gates && tenant.gates.length > 0 ? tenant.gates : [...DEFAULT_GATES],
  unloadLocations: unloadLocationsOf(tenant),
  sla: slaOf(tenant),
  retentionDays: tenant?.retentionDays ?? 0,
  vehicleTypes: effectiveVehicleTypes(tenant?.vehicleTypes),
  expiryWarningDays: tenant?.expiryWarningDays ?? DEFAULT_EXPIRY_WARNING_DAYS,
  dwellLimitHours: dwellLimitHoursOf(tenant),
  qualificationTypes: effectiveQualificationTypes(tenant?.qualificationTypes),
})

/** Which fields belong to which tab: drives the "unsaved" dots and the "needs attention" chips. */
const TAB_FIELDS: Record<TabId, (keyof Values)[]> = {
  passes: ['checklist', 'settings', 'reasons'],
  gate: ['gates', 'unloadLocations', 'dwellLimitHours', 'sla'],
  fleet: ['vehicleTypes', 'expiryWarningDays', 'qualificationTypes'],
  workspace: ['retentionDays'],
}

function problemsOf(v: Values): Record<TabId, boolean> {
  return {
    passes:
      v.checklist.length === 0 ||
      v.checklist.some((i) => !labelOk(i.label)) ||
      v.reasons.some((r) => !reasonLabelOk(r.label)) ||
      v.reasons.length < MIN_REASONS ||
      v.reasons.length > MAX_REASONS,
    gate: v.gates.some((g) => !gateNameOk(g.name)) || v.gates.length < MIN_GATES || !unloadLocationsOk(v.unloadLocations) || !slaOk(v.sla) || !dwellLimitOk(v.dwellLimitHours),
    fleet: !vehicleTypesOk(v.vehicleTypes) || !expiryDaysOk(v.expiryWarningDays) || !qualificationTypesOk(v.qualificationTypes),
    workspace: !retentionOk(v.retentionDays),
  }
}

function SettingsForm({ tenant, tenantId }: { tenant: Tenant | null; tenantId: string }) {
  const [params, setParams] = useSearchParams()
  const requested = params.get('tab')
  const tab: TabId = isTab(requested) ? requested : 'passes'
  const selectTab = (next: TabId) => setParams({ tab: next }, { replace: true })
  const queryClient = useQueryClient()

  const [baseline, setBaseline] = useState<Values>(() => valuesOf(tenant))
  const [values, setValues] = useState<Values>(baseline)
  const set = useCallback(<K extends keyof Values>(key: K) => (next: Values[K] | ((prev: Values[K]) => Values[K])) => {
    setValues((v) => ({ ...v, [key]: typeof next === 'function' ? (next as (prev: Values[K]) => Values[K])(v[key]) : next }))
  }, [])

  // What the company never saved: shown as defaults, and not written until changed.
  const usingDefaults = {
    checklist: !tenant?.checklist || tenant.checklist.length === 0,
    reasons: !tenant?.rejectionReasons || tenant.rejectionReasons.length === 0,
    gates: !tenant?.gates || tenant.gates.length === 0,
    sla: !tenant?.sla,
    types: !tenant?.vehicleTypes || tenant.vehicleTypes.length === 0,
    quals: tenant?.qualificationTypes === undefined,
  }

  const vehicles = useVehicles('admin')
  const typesInUse = new Set((vehicles.data?.items ?? []).map((v) => v.type))
  const [confirmRetention, setConfirmRetention] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [touched, setTouched] = useState(false)

  const changed = (key: keyof Values) => !same(values[key], baseline[key])
  const tabDirty = Object.fromEntries(TABS.map((id) => [id, TAB_FIELDS[id].some(changed)])) as Record<TabId, boolean>
  const dirty = TABS.some((id) => tabDirty[id])
  const problems = problemsOf(values)
  const invalid = TABS.some((id) => problems[id])

  const discard = () => {
    setValues(baseline)
    setTouched(false)
    setError(null)
  }

  // On phones the tab row scrolls: keep the open section's tab visible (also after a deep link).
  useEffect(() => {
    document.getElementById(`settings-tab-${tab}`)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [tab])

  const onTabKey = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = TABS[(index + step + TABS.length) % TABS.length]
    if (next) {
      selectTab(next)
      document.getElementById(`settings-tab-${next}`)?.focus()
    }
  }

  const save = async () => {
    setConfirmRetention(false)
    setTouched(true)
    if (invalid) return
    setSaving(true)
    setError(null)
    const v = values
    const checklist = v.checklist.map((i) => ({ ...i, label: i.label.trim() }))
    const reasons = v.reasons.map((r) => ({ ...r, label: r.label.trim() }))
    const gates = v.gates.map((g) => ({ ...g, name: g.name.trim() }))
    const vehicleTypes = v.vehicleTypes.map((n) => n.trim())
    const qualificationTypes = v.qualificationTypes.map((q) => ({ id: q.id, name: q.name.trim(), ...(q.validMonths !== undefined ? { validMonths: q.validMonths } : {}) }))
    const unloadLocations = v.unloadLocations.map(cleanUnloadLocation)
    try {
      // Defaults are written only once the admin changes them (or already has their own).
      await updateTenantSettings({
        passSettings: v.settings,
        checklist,
        ...(changed('reasons') || !usingDefaults.reasons ? { rejectionReasons: reasons } : {}),
        ...(changed('gates') || !usingDefaults.gates ? { gates } : {}),
        ...(changed('sla') || !usingDefaults.sla ? { sla: v.sla } : {}),
        ...(changed('retentionDays') ? { retentionDays: v.retentionDays } : {}),
        ...(changed('vehicleTypes') ? { vehicleTypes } : {}),
        ...(changed('expiryWarningDays') ? { expiryWarningDays: v.expiryWarningDays } : {}),
        ...(changed('dwellLimitHours') ? { dwellLimitHours: v.dwellLimitHours } : {}),
        ...(changed('qualificationTypes') ? { qualificationTypes } : {}),
        ...(changed('unloadLocations') ? { unloadLocations } : {}),
      })
      const saved: Values = { ...v, checklist, reasons, gates, vehicleTypes, qualificationTypes, unloadLocations }
      setValues(saved)
      setBaseline(saved)
      setTouched(false)
      await queryClient.invalidateQueries({ queryKey: ['tenant', tenantId] })
      toast.success(t.saved)
    } catch (e) {
      setError(apiErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  // Turning deletion on, or shortening the limit, asks first: it removes photos for good.
  const askOrSave = () => {
    setTouched(true)
    if (invalid) {
      // Open the first tab that needs a fix, so the admin sees why nothing happened.
      const first = TABS.find((id) => problems[id])
      if (first && first !== tab) selectTab(first)
      return
    }
    const r = values.retentionDays
    if (changed('retentionDays') && r !== 0 && (baseline.retentionDays === 0 || r < baseline.retentionDays)) setConfirmRetention(true)
    else void save()
  }

  // Ctrl/Cmd + S saves, like a document.
  const saveRef = useRef(askOrSave)
  useEffect(() => {
    saveRef.current = askOrSave
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        saveRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Unsaved changes: ask before leaving the page (in-app links) or closing the tab. Switching tabs never asks.
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !saving && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (!dirty) return
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
    }
    window.addEventListener('beforeunload', onUnload)
    return () => window.removeEventListener('beforeunload', onUnload)
  }, [dirty])

  const items = values.checklist
  const setItems = set('checklist')
  const updateItem = (index: number, patch: Partial<ChecklistItemDef>) => setItems((list) => list.map((it, i) => (i === index ? { ...it, ...patch } : it)))
  const moveItem = (index: number, by: -1 | 1) =>
    setItems((list) => {
      const target = index + by
      if (target < 0 || target >= list.length) return list
      const next = [...list]
      const [moved] = next.splice(index, 1)
      if (moved) next.splice(target, 0, moved)
      return next
    })

  return (
    <div className="lg:grid lg:grid-cols-[15rem_1fr] lg:gap-8">
      {/* Sections: a sidebar on desktop, a scrolling tab row on phones. */}
      <div className="-mx-4 overflow-x-auto px-4 lg:mx-0 lg:overflow-visible lg:px-0">
        <div
          role="tablist"
          aria-label={t.tabsLabel}
          aria-orientation="horizontal"
          className="flex min-w-max gap-1 border-b border-slate-200 lg:sticky lg:top-6 lg:min-w-0 lg:flex-col lg:gap-1 lg:border-b-0"
        >
          {TABS.map((id, index) => {
            const active = id === tab
            const attention = touched && problems[id]
            return (
              <button
                key={id}
                type="button"
                role="tab"
                id={`settings-tab-${id}`}
                aria-selected={active}
                aria-controls={`settings-panel-${id}`}
                tabIndex={active ? 0 : -1}
                onClick={() => selectTab(id)}
                onKeyDown={(e) => onTabKey(e, index)}
                className={cn(
                  '-mb-px flex min-h-11 items-center gap-2.5 border-b-2 px-3 text-left text-sm font-medium outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-focus',
                  'lg:mb-0 lg:rounded-xl lg:border-b-0 lg:px-3 lg:py-2.5',
                  active ? 'border-accent text-ink lg:bg-surface lg:shadow-sm lg:ring-1 lg:ring-slate-200' : 'border-transparent text-slate-600 hover:text-ink lg:hover:bg-slate-100',
                )}
              >
                <span className={cn('hidden size-9 shrink-0 place-items-center rounded-lg lg:grid', active ? 'bg-accent text-ink' : 'bg-slate-100 text-slate-700')}>{TAB_ICONS[id]}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    {t.tabs[id]}
                    {tabDirty[id] && (
                      <span className="inline-flex items-center" title={t.changedDot}>
                        <span aria-hidden className="size-2 rounded-full bg-accent" />
                        <span className="sr-only">({t.changedDot})</span>
                      </span>
                    )}
                  </span>
                  <span className="hidden truncate text-xs font-normal text-slate-600 lg:block">{t.tabSummaries[id]}</span>
                </span>
                {attention && <span className="rounded-full bg-danger-soft px-2 py-0.5 text-xs text-danger-ink">{t.needsAttention}</span>}
              </button>
            )
          })}
        </div>
      </div>

      <div className="mt-5 min-w-0 space-y-5 lg:mt-0">
        <div role="tabpanel" id={`settings-panel-${tab}`} aria-labelledby={`settings-tab-${tab}`} className="space-y-5">
          <p className="text-sm text-slate-600">{t.tabHints[tab]}</p>

          {tab === 'passes' && (
            <>
              <SettingsCard id="chk" title={t.checklistTitle} description={t.checklistHint} icon={<ClipboardList />} isDefault={usingDefaults.checklist && !changed('checklist')} defaultNote={t.usingDefaults}>
                <ol className="space-y-2">
                  {items.map((item, i) => (
                    <li key={item.id} className={cn('space-y-2', settingsRowClass)}>
                      <div className="flex items-start gap-2">
                        <span aria-hidden className="mt-2.5 grid size-6 shrink-0 place-items-center rounded-full bg-surface text-xs font-semibold text-slate-700 ring-1 ring-slate-200">{i + 1}</span>
                        <div className="min-w-0 flex-1">
                          <Input
                            label={`${t.label} ${i + 1}`}
                            hideLabel
                            value={item.label}
                            maxLength={60}
                            placeholder={t.newItem}
                            error={touched && !labelOk(item.label) ? t.labelError : undefined}
                            onChange={(e) => updateItem(i, { label: e.target.value })}
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 pl-8">
                        <label className="flex min-h-10 items-center gap-2 text-sm">
                          <input type="checkbox" className="size-4 accent-brand" checked={item.failBlocks} onChange={(e) => updateItem(i, { failBlocks: e.target.checked })} />
                          <span><span className="font-medium">{t.blocks}</span> <span className="text-slate-600">· {t.blocksHint}</span></span>
                        </label>
                        <div className="flex gap-1">
                          <Button variant="ghost" size="icon" aria-label={`${t.moveUp}: ${item.label}`} disabled={i === 0} onClick={() => moveItem(i, -1)}>
                            <ArrowUp aria-hidden className="size-4" />
                          </Button>
                          <Button variant="ghost" size="icon" aria-label={`${t.moveDown}: ${item.label}`} disabled={i === items.length - 1} onClick={() => moveItem(i, 1)}>
                            <ArrowDown aria-hidden className="size-4" />
                          </Button>
                          <Button variant="ghost" size="icon" aria-label={`${t.remove}: ${item.label}`} onClick={() => setItems((l) => l.filter((_, n) => n !== i))}>
                            <Trash2 aria-hidden className="size-4" />
                          </Button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>
                {items.length === 0 && <NotificationBanner tone="error">{t.needOne}</NotificationBanner>}
                <Button
                  variant="secondary"
                  icon={<Plus aria-hidden className="size-4" />}
                  disabled={items.length >= MAX_ITEMS}
                  onClick={() => setItems((l) => [...l, { id: newId(), label: '', failBlocks: false }])}
                >
                  {t.add}
                </Button>
                {items.length >= MAX_ITEMS && <p className="text-xs text-slate-500">{t.max}</p>}
              </SettingsCard>

              <RejectionReasonsEditor items={values.reasons} onChange={set('reasons')} showErrors={touched} usingDefaults={usingDefaults.reasons && !changed('reasons')} />

              <SettingsCard id="opts" title={t.passOptionsTitle} description={t.passOptionsHint} icon={<SlidersHorizontal />}>
                <label className="flex min-h-10 items-start gap-3 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 accent-brand"
                    checked={values.settings.requireLocation}
                    onChange={(e) => set('settings')((s) => ({ ...s, requireLocation: e.target.checked }))}
                  />
                  <span><span className="font-medium">{t.requireLocation}</span><br /><span className="text-slate-600">{t.requireLocationHint}</span></span>
                </label>
                <div className="max-w-60">
                  <Select label={t.maxExtra} value={String(values.settings.maxExtraPhotos)} onChange={(e) => set('settings')((s) => ({ ...s, maxExtraPhotos: Number(e.target.value) }))}>
                    {[0, 1, 2].map((n) => <option key={n} value={n}>{n}</option>)}
                  </Select>
                </div>
              </SettingsCard>
            </>
          )}

          {tab === 'gate' && (
            <>
              <GatesEditor items={values.gates} onChange={set('gates')} showErrors={touched} usingDefaults={usingDefaults.gates && !changed('gates')} />
              <UnloadLocationsEditor items={values.unloadLocations} onChange={set('unloadLocations')} showErrors={touched} />
              <DwellEditor value={values.dwellLimitHours} onChange={set('dwellLimitHours')} showErrors={touched} />
              <SlaEditor value={values.sla} onChange={set('sla')} showErrors={touched} usingDefaults={usingDefaults.sla && !changed('sla')} />
            </>
          )}

          {tab === 'fleet' && (
            <>
              <VehicleTypesEditor
                items={values.vehicleTypes}
                saved={baseline.vehicleTypes}
                inUse={typesInUse}
                onChange={set('vehicleTypes')}
                showErrors={touched}
                usingDefaults={usingDefaults.types && !changed('vehicleTypes')}
              />
              <ExpiryEditor value={values.expiryWarningDays} onChange={set('expiryWarningDays')} showErrors={touched} />
              <QualificationTypesEditor items={values.qualificationTypes} onChange={set('qualificationTypes')} showErrors={touched} usingDefaults={usingDefaults.quals && !changed('qualificationTypes')} />
            </>
          )}

          {tab === 'workspace' && (
            <>
              <SettingsCard id="tz" title={t.timezone} description={t.timezoneHint} icon={<Globe />}>
                <div className="max-w-sm">
                  <Input label={t.timezone} hideLabel value={tenant?.timezone ?? DEFAULT_TIMEZONE} readOnly />
                </div>
              </SettingsCard>
              <RetentionEditor value={values.retentionDays} onChange={set('retentionDays')} showErrors={touched} />
              <AdminsCard />
            </>
          )}
        </div>

        {error && <NotificationBanner tone="error">{error}</NotificationBanner>}
        {touched && invalid && !error && <NotificationBanner tone="warning">{t.fixFirst}</NotificationBanner>}

        <div
          className={cn(
            'sticky bottom-0 z-10 -mx-4 flex items-center justify-between gap-2 border-t px-4 py-3 sm:mx-0 sm:gap-3 sm:rounded-2xl sm:border',
            dirty ? 'border-accent bg-surface shadow-lg' : 'border-slate-200 bg-surface',
          )}
        >
          <p role="status" className="flex min-w-0 items-center gap-2 text-sm text-slate-700">
            <span aria-hidden className={cn('size-2 shrink-0 rounded-full', dirty ? 'bg-accent' : 'bg-success')} />
            <span className="truncate">{dirty ? t.unsaved : t.allSaved}</span>
            <kbd className="hidden rounded border border-slate-200 bg-slate-50 px-1.5 text-xs text-slate-600 md:inline">{t.shortcut}</kbd>
          </p>
          <div className="flex shrink-0 gap-1 sm:gap-2">
            <Button variant="ghost" disabled={!dirty || saving} onClick={discard}>{t.discard}</Button>
            <Button loading={saving} disabled={!dirty} onClick={askOrSave}>
              {saving ? strings.common.saving : (
                <>
                  <span className="sm:hidden">{strings.common.save}</span>
                  <span className="hidden sm:inline">{t.save}</span>
                </>
              )}
            </Button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmRetention}
        title={strings.retention.confirmTitle}
        body={strings.retention.confirmBody(values.retentionDays)}
        confirmLabel={strings.retention.confirm}
        tone="danger"
        onConfirm={() => void save()}
        onCancel={() => setConfirmRetention(false)}
      />
      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title={t.leaveTitle}
        body={t.leaveBody}
        confirmLabel={t.leaveConfirm}
        cancelLabel={t.stay}
        tone="danger"
        onConfirm={() => blocker.proceed?.()}
        onCancel={() => blocker.reset?.()}
      />
    </div>
  )
}

export default function SettingsPage() {
  const { claims } = useSession()
  const tenant = useTenant(claims.tenantId)
  // The onboarding checklist's last step: the admin has looked at the defaults (remembered on this device).
  useEffect(() => {
    markSettingsVisited(claims.tenantId)
  }, [claims.tenantId])

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
        <p className="mt-1 text-sm text-slate-600">{t.intro}</p>
      </div>
      {tenant.isPending ? (
        <div role="status" className="space-y-3">
          <Skeleton className="h-28 w-full rounded-2xl" />
          <Skeleton className="h-28 w-full rounded-2xl" />
        </div>
      ) : tenant.isError ? (
        <ErrorState message={t.loadFailed} error={tenant.error} onRetry={() => void tenant.refetch()} />
      ) : (
        <SettingsForm tenant={tenant.data} tenantId={claims.tenantId} />
      )}
    </div>
  )
}
