import { ArrowLeft, ArrowRight, Check, CircleAlert, Loader2 } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/components/ui/Button'
import { ErrorState } from '@/components/ui/ErrorState'
import { Input, Select, Textarea } from '@/components/ui/Input'
import { NotificationBanner } from '@/components/ui/NotificationBanner'
import { ListSkeleton } from '@/components/ui/Skeleton'
import { useSession } from '@/features/auth/useAuth'
import { RecordPicker, type PickOption } from '@/features/penalties/RecordPicker'
import { useTenant, todayKey } from '@/features/passes/queries'
import { useDrivers, useVehicles } from '@/features/shared/queries'
import { apiErrorMessage, apiErrorReason } from '@/lib/errors'
import { saveInspectionDraft, submitInspection } from '@/lib/api'
import { cn } from '@/lib/cn'
import { isoFromDateKey } from '@/lib/expiry'
import { correctionHoursFor, CORRECTION_PRESET_HOURS, expiredDocuments, type Answer, type AnswerInput } from '@/lib/firstDayLogic'
import { newFirstDayId } from '@/lib/ids'
import { strings } from '@/lib/strings'
import type { FirstDayAnswer, FirstDayFormPayload, TemplateItem } from '@/types/firstDay'
import { DeleteDraftDialog } from './FirstDayActions'
import { PhotoStrip } from './PhotoStrip'
import { SignaturePad } from './SignaturePad'
import { uploadSignature } from './evidence'
import { answeredCount, basePath, checkForm, groupByCategory, type FirstDayViewer } from './model'
import { useFirstDay, useFirstDayTemplate } from './queries'

const t = strings.firstDay.form
const SAVE_DELAY_MS = 1500

type Saving = 'idle' | 'saving' | 'saved' | 'error'

interface FormState {
  vehicleId: string | null
  location: string
  section: string
  referenceNo: string
  capacity: string
  fitnessCertNo: string
  fitnessCertPhotoPaths: string[]
  answers: Record<string, FirstDayAnswer>
  inspectorDesignation: string
  contractorRepName: string
  contractorRepDesignation: string
  inspectorSignaturePath: string | null
  contractorRepSignaturePath: string | null
}

const EMPTY: FormState = {
  vehicleId: null,
  location: '',
  section: '',
  referenceNo: '',
  capacity: '',
  fitnessCertNo: '',
  fitnessCertPhotoPaths: [],
  answers: {},
  inspectorDesignation: '',
  contractorRepName: '',
  contractorRepDesignation: '',
  inspectorSignaturePath: null,
  contractorRepSignaturePath: null,
}

/** Only the keys that have a value: the callable's schema defaults the rest. */
function toPayload(id: string, s: FormState, driverId: string | null): FirstDayFormPayload | null {
  if (!s.vehicleId) return null
  return {
    inspectionId: id,
    vehicleId: s.vehicleId,
    location: s.location,
    section: s.section,
    capacity: s.capacity,
    fitnessCertNo: s.fitnessCertNo,
    inspectorDesignation: s.inspectorDesignation,
    contractorRepName: s.contractorRepName,
    contractorRepDesignation: s.contractorRepDesignation,
    answers: s.answers,
    ...(driverId ? { driverId } : {}),
    ...(s.referenceNo.trim() ? { referenceNo: s.referenceNo.trim() } : {}),
    ...(s.fitnessCertPhotoPaths[0] ? { fitnessCertPhotoPath: s.fitnessCertPhotoPaths[0] } : {}),
    ...(s.inspectorSignaturePath ? { inspectorSignaturePath: s.inspectorSignaturePath } : {}),
    ...(s.contractorRepSignaturePath ? { contractorRepSignaturePath: s.contractorRepSignaturePath } : {}),
  }
}

const isFailing = (item: TemplateItem, a: FirstDayAnswer | undefined): boolean => a !== undefined && a.answer !== 'NA' && a.answer !== item.passAnswer

interface ItemRowProps {
  item: TemplateItem
  answer: FirstDayAnswer | undefined
  tenantId: string
  inspectionId: string
  flagged: boolean
  onChange: (id: string, next: FirstDayAnswer | undefined) => void
}

/** One checklist item: Sinhala first, English below, a large Yes / No / N/A control and, on a failure, the note and photos. */
const ItemRow = memo(function ItemRow({ item, answer, tenantId, inspectionId, flagged, onChange }: ItemRowProps) {
  const failing = isFailing(item, answer)
  const [remarks, setRemarks] = useState(Boolean(answer?.note) && !failing)
  const options: { value: Answer; label: string }[] = [
    { value: 'Y', label: t.yes },
    { value: 'N', label: t.no },
    ...(item.allowNA ? [{ value: 'NA' as const, label: t.na }] : []),
  ]
  const pick = (value: Answer) => onChange(item.id, { ...answer, answer: value })
  const patch = (p: Partial<FirstDayAnswer>) => answer && onChange(item.id, { ...answer, ...p })

  return (
    <li id={`item-${item.id}`} className={cn('space-y-3 rounded-xl border bg-surface p-4', flagged ? 'border-danger-strong' : 'border-slate-200')}>
      <div>
        <p className="text-lg leading-snug font-medium text-ink">
          <span className="mr-2 text-slate-600">{item.order}.</span>
          {item.textSi}
        </p>
        <p className="mt-0.5 text-sm text-slate-600">{item.textEn}</p>
      </div>
      <div role="radiogroup" aria-label={`${t.answerLegend}: ${item.textEn}`} className="grid auto-cols-fr grid-flow-col gap-2">
        {options.map((o) => {
          const on = answer?.answer === o.value
          const bad = on && o.value !== 'NA' && o.value !== item.passAnswer
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => pick(o.value)}
              className={cn(
                'h-12 rounded-lg border text-base font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                !on && 'border-slate-300 bg-surface text-ink hover:bg-slate-50',
                on && !bad && o.value !== 'NA' && 'border-success-strong bg-success-strong text-on-solid',
                on && o.value === 'NA' && 'border-slate-600 bg-slate-600 text-on-solid',
                bad && 'border-danger-strong bg-danger-strong text-on-solid',
              )}
            >
              {o.label}
            </button>
          )
        })}
      </div>
      {answer && (failing || remarks) && (
        <div className="space-y-3 rounded-lg bg-slate-50 p-3">
          <Textarea
            label={failing ? t.noteLabel : t.remarks}
            hint={failing && item.requiresEvidenceOnFail ? t.noteHint : undefined}
            rows={2}
            maxLength={1000}
            value={answer.note ?? ''}
            onChange={(e) => patch({ note: e.target.value })}
          />
          {failing && (
            <PhotoStrip tenantId={tenantId} inspectionId={inspectionId} kind={item.id} paths={answer.photoPaths ?? []} onChange={(photoPaths) => patch({ photoPaths })} />
          )}
        </div>
      )}
      {answer && !failing && !remarks && (
        <button type="button" onClick={() => setRemarks(true)} className="text-sm font-medium text-slate-700 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-focus">
          {t.remarks}
        </button>
      )}
    </li>
  )
})

/** The stepper: vehicle details, one step per category, then the summary and sign-off. Autosaves a draft; the server decides the result. */
export default function FirstDayFormPage({ viewer }: { viewer: FirstDayViewer }) {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const draftId = params.get('draft')
  const { claims } = useSession()
  const base = basePath(viewer)
  const scope = viewer === 'supervisor' ? 'supervisor' : 'admin'

  const template = useFirstDayTemplate()
  const vehicles = useVehicles(scope)
  const drivers = useDrivers(scope)
  const tenant = useTenant(claims.tenantId)
  const draft = useFirstDay(draftId ?? undefined)

  const [inspectionId] = useState(() => draftId ?? newFirstDayId())
  const [form, setForm] = useState<FormState>(EMPTY)
  const [step, setStep] = useState(0)
  const [saving, setSaving] = useState<Saving>('idle')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [flagged, setFlagged] = useState<Set<string>>(new Set())
  const [hours, setHours] = useState<number | 'custom'>(168)
  const [customHours, setCustomHours] = useState('')
  const [sigBlobs, setSigBlobs] = useState<{ inspector: Blob | null; contractor: Blob | null }>({ inspector: null, contractor: null })
  const hydrated = useRef(false)
  const dirty = useRef(false)
  const [deleting, setDeleting] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const submitted = useRef(false)

  // Resume a draft once.
  useEffect(() => {
    if (!draftId || hydrated.current || !draft.data) return
    hydrated.current = true
    const d = draft.data
    setForm({
      vehicleId: d.vehicleId,
      location: d.location,
      section: d.section,
      referenceNo: d.referenceNo,
      capacity: d.capacity,
      fitnessCertNo: d.fitnessCertNo,
      fitnessCertPhotoPaths: d.fitnessCertPhotoPath ? [d.fitnessCertPhotoPath] : [],
      answers: d.answers,
      inspectorDesignation: d.inspectorDesignation,
      contractorRepName: d.contractorRepName,
      contractorRepDesignation: d.contractorRepDesignation,
      inspectorSignaturePath: d.inspectorSignaturePath,
      contractorRepSignaturePath: d.contractorRepSignaturePath,
    })
  }, [draftId, draft.data])

  const items = useMemo(() => template.data?.items ?? [], [template.data])
  const groups = useMemo(() => groupByCategory(items), [items])
  const summaryStep = groups.length + 1

  const vehicle = vehicles.data?.items.find((v) => v.id === form.vehicleId) ?? null
  const driver = useMemo(() => {
    if (!vehicle) return null
    const list = drivers.data?.items ?? []
    return list.find((d) => vehicle.assignedDriverIds.includes(d.id) && d.status === 'active') ?? null
  }, [vehicle, drivers.data])
  const today = todayKey(tenant.data)
  const todayIso = isoFromDateKey(today)
  const expired = vehicle
    ? expiredDocuments({ revenueLicenceExpiry: vehicle.registrationExpiry, insuranceExpiry: vehicle.insuranceExpiry, driverLicenceExpiry: driver?.licenseExpiry }, todayIso)
    : []

  const evaluation = useMemo(() => checkForm(items, form.answers as Record<string, AnswerInput>), [items, form.answers])
  const settings = template.data?.settings
  const chosenHours = hours === 'custom' ? Number(customHours) : hours
  const hoursOk = evaluation.failedItemIds.length === 0 || evaluation.hasCriticalFailure || expired.length > 0 || (settings ? correctionHoursFor(chosenHours, settings) !== null : false)

  const payload = useMemo(() => toPayload(inspectionId, form, driver?.id ?? null), [inspectionId, form, driver])

  // Autosave: debounced, only after the officer changed something, and not while submitting.
  useEffect(() => {
    if (!dirty.current || !payload || submitting || submitted.current) return
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      setSaving('saving')
      saveInspectionDraft(payload).then(
        () => setSaving('saved'),
        () => setSaving('error'),
      )
    }, SAVE_DELAY_MS)
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [payload, submitting])

  const update = useCallback((p: Partial<FormState>) => {
    dirty.current = true
    setForm((f) => ({ ...f, ...p }))
  }, [])
  const setAnswer = useCallback((id: string, next: FirstDayAnswer | undefined) => {
    dirty.current = true
    setForm((f) => {
      const answers = { ...f.answers }
      if (next) answers[id] = next
      else delete answers[id]
      return { ...f, answers }
    })
    setFlagged((s) => {
      if (!s.has(id)) return s
      const n = new Set(s)
      n.delete(id)
      return n
    })
  }, [])

  const vehicleOptions: PickOption[] = useMemo(
    () =>
      (vehicles.data?.items ?? [])
        .filter((v) => v.status === 'active')
        .map((v) => ({ id: v.id, label: v.plateNo, hint: v.type, search: v.plateKey })),
    [vehicles.data],
  )

  const goTo = (n: number) => {
    setStep(n)
    window.scrollTo({ top: 0 })
  }

  const submit = async () => {
    if (!payload || !vehicle) return
    setError(null)
    setSubmitting(true)
    try {
      if (timer.current) clearTimeout(timer.current)
      const next = { ...payload }
      if (sigBlobs.inspector) next.inspectorSignaturePath = await uploadSignature(claims.tenantId, inspectionId, 'inspector', sigBlobs.inspector)
      if (sigBlobs.contractor) next.contractorRepSignaturePath = await uploadSignature(claims.tenantId, inspectionId, 'contractor', sigBlobs.contractor)
      if (evaluation.failedItemIds.length > 0 && expired.length === 0 && !evaluation.hasCriticalFailure) next.correctionHours = chosenHours
      submitted.current = true
      const res = await submitInspection(next)
      toast.success(t.submitted(strings.firstDay.status[res.status]))
      navigate(`${base}/${res.inspectionId}`, { replace: true })
    } catch (e) {
      submitted.current = false
      setError(apiErrorMessage(e))
      if (apiErrorReason(e) === 'inspection-incomplete') {
        const bad = new Set(evaluation.errors.map((x) => x.itemId))
        setFlagged(bad)
        const first = evaluation.errors[0]
        if (first) {
          const g = groups.findIndex((gr) => gr.items.some((i) => i.id === first.itemId))
          if (g >= 0) goTo(g + 1)
        }
      }
    } finally {
      setSubmitting(false)
    }
  }

  if (template.isPending || vehicles.isPending || drivers.isPending || (draftId && draft.isPending)) return <ListSkeleton />
  if (template.isError || vehicles.isError || drivers.isError) {
    return <ErrorState error={template.error ?? vehicles.error ?? drivers.error} onRetry={() => void Promise.all([template.refetch(), vehicles.refetch(), drivers.refetch()])} />
  }
  if (draftId && draft.data && draft.data.status !== 'draft') {
    return <NotificationBanner tone="info">{strings.apiErrors['inspection-not-draft']}</NotificationBanner>
  }

  const total = items.length
  const done = answeredCount(items, form.answers as Record<string, AnswerInput>)
  const group = step >= 1 && step <= groups.length ? groups[step - 1] : undefined
  const failedItems = items.filter((i) => evaluation.failedItemIds.includes(i.id))
  const headerOk = Boolean(form.vehicleId) && Boolean(form.location || (template.data?.locations.length ?? 0) === 0)
  const stepCount = summaryStep + 1

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-24">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
          <p className="flex items-center gap-1.5 text-xs text-slate-600" aria-live="polite">
            {saving === 'saving' && (
              <>
                <Loader2 aria-hidden className="size-3.5 animate-spin" />
                {t.saving}
              </>
            )}
            {saving === 'saved' && (
              <>
                <Check aria-hidden className="size-3.5" />
                {t.saved}
              </>
            )}
            {saving === 'error' && (
              <>
                <CircleAlert aria-hidden className="size-3.5" />
                {t.saveFailed}
              </>
            )}
          </p>
        </div>
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-slate-600">{t.step(step + 1, stepCount)}</p>
          {draftId && draft.data && (
            <Button variant="secondary" onClick={() => setDeleting(true)}>
              {strings.firstDay.actions.deleteDraft}
            </Button>
          )}
        </div>
        <div className="flex items-center gap-3">
          <div role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label={t.progress(done, total)} className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
          </div>
          <span className="text-sm font-medium tabular-nums text-ink">{t.progress(done, total)}</span>
        </div>
      </div>

      {error && <NotificationBanner tone="error">{error}</NotificationBanner>}

      {draftId && (
        <DeleteDraftDialog
          open={deleting}
          onClose={() => setDeleting(false)}
          inspectionId={draftId}
          onDeleted={() => {
            // Stop the autosave first, or it would recreate the draft.
            submitted.current = true
            if (timer.current) clearTimeout(timer.current)
            navigate(base, { replace: true })
          }}
        />
      )}

      {step === 0 && (
        <section aria-labelledby="fd-header" className="space-y-4">
          <h2 id="fd-header" className="text-lg font-semibold">
            {t.header}
          </h2>
          <RecordPicker
            legend={t.vehicle}
            searchLabel={t.vehiclePlaceholder}
            options={vehicleOptions}
            value={form.vehicleId}
            onChange={(id) => update({ vehicleId: id })}
            emptyText={strings.common.none}
            noMatchText={strings.list.noMatchTitle}
            disabled={Boolean(draftId)}
          />
          {vehicle && (
            <dl className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 text-sm">
              <Fact label={t.equipmentNo} value={vehicle.plateNo} />
              <Fact label={t.date} value={`${todayIso} (${t.dateHint})`} />
              <Fact label={t.revenueLicence} value={vehicle.registrationExpiry ?? t.notTracked} />
              <Fact label={t.insurance} value={vehicle.insuranceExpiry ?? t.notTracked} />
              <Fact label={t.driver} value={driver?.name ?? t.noDriver} />
              <Fact label={t.driverLicenceNo} value={driver?.licenseNo ?? t.notTracked} />
            </dl>
          )}
          {expired.length > 0 && (
            <NotificationBanner tone="error" title={t.docsExpiredTitle}>
              {t.docsExpired(expired.map((d) => t.docNames[d]).join(', '))}
            </NotificationBanner>
          )}
          {(template.data?.locations.length ?? 0) > 0 ? (
            <Select label={t.location} value={form.location} onChange={(e) => update({ location: e.target.value })}>
              <option value="">{t.locationPlaceholder}</option>
              {template.data?.locations.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </Select>
          ) : (
            <Input label={t.location} value={form.location} onChange={(e) => update({ location: e.target.value })} maxLength={40} />
          )}
          {(template.data?.sections.length ?? 0) > 0 ? (
            <Select label={t.section} value={form.section} optional onChange={(e) => update({ section: e.target.value })}>
              <option value="" />
              {template.data?.sections.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          ) : (
            <Input label={t.section} value={form.section} optional onChange={(e) => update({ section: e.target.value })} maxLength={60} />
          )}
          <Input label={t.referenceNo} hint={t.referenceHint} optional value={form.referenceNo} onChange={(e) => update({ referenceNo: e.target.value })} maxLength={30} />
          <Input label={t.capacity} hint={t.capacityHint} optional value={form.capacity} onChange={(e) => update({ capacity: e.target.value })} maxLength={40} />
          <Input label={t.fitnessCertNo} optional value={form.fitnessCertNo} onChange={(e) => update({ fitnessCertNo: e.target.value })} maxLength={40} />
          <div className="space-y-1.5">
            <p className="text-sm font-medium text-slate-700">{t.fitnessCertPhoto}</p>
            <PhotoStrip tenantId={claims.tenantId} inspectionId={inspectionId} kind="fitness" max={1} paths={form.fitnessCertPhotoPaths} onChange={(p) => update({ fitnessCertPhotoPaths: p })} />
          </div>
        </section>
      )}

      {group && (
        <section aria-labelledby="fd-cat" className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 id="fd-cat" className="text-lg font-semibold">
              {group.category}
            </h2>
            <span className="text-sm text-slate-600">{t.categoryProgress(group.items.filter((i) => form.answers[i.id]).length, group.items.length)}</span>
          </div>
          <ul className="space-y-3">
            {group.items.map((item) => (
              <ItemRow key={item.id} item={item} answer={form.answers[item.id]} tenantId={claims.tenantId} inspectionId={inspectionId} flagged={flagged.has(item.id)} onChange={setAnswer} />
            ))}
          </ul>
        </section>
      )}

      {step === summaryStep && (
        <section aria-labelledby="fd-sum" className="space-y-5">
          <h2 id="fd-sum" className="text-lg font-semibold">
            {t.summary}
          </h2>
          {evaluation.errors.length > 0 && (
            <NotificationBanner
              tone="warning"
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    const first = evaluation.errors[0]
                    const g = groups.findIndex((gr) => gr.items.some((i) => i.id === first?.itemId))
                    setFlagged(new Set(evaluation.errors.map((x) => x.itemId)))
                    if (g >= 0) goTo(g + 1)
                  }}
                >
                  {t.goToItem}
                </Button>
              }
            >
              {t.incomplete(evaluation.errors.length)}
            </NotificationBanner>
          )}
          {expired.length > 0 && (
            <NotificationBanner tone="error" title={t.docsExpiredTitle}>
              {t.docsExpired(expired.map((d) => t.docNames[d]).join(', '))}
            </NotificationBanner>
          )}
          {evaluation.hasCriticalFailure && <NotificationBanner tone="error">{t.willSuspend}</NotificationBanner>}
          {failedItems.length === 0 ? (
            <NotificationBanner tone="success">{t.noneFailed}</NotificationBanner>
          ) : (
            <div className="space-y-2">
              <h3 className="font-semibold">{t.failedTitle(failedItems.length)}</h3>
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-surface">
                {failedItems.map((i) => (
                  <li key={i.id} className="px-4 py-2.5 text-sm">
                    <span className="font-medium text-ink">
                      {i.order}. {i.textEn}
                    </span>
                    {form.answers[i.id]?.note && <span className="block text-slate-600">{form.answers[i.id]?.note}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {failedItems.length > 0 && !evaluation.hasCriticalFailure && expired.length === 0 && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-slate-700">{t.deadlineLegend}</legend>
              <p className="text-xs text-slate-600">{t.deadlineHint}</p>
              <div className="flex flex-wrap gap-2">
                {CORRECTION_PRESET_HOURS.filter((h) => !settings || h <= settings.maxCorrectionHours).map((h) => (
                  <button
                    key={h}
                    type="button"
                    aria-pressed={hours === h}
                    onClick={() => setHours(h)}
                    className={cn(
                      'h-11 rounded-lg border px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                      hours === h ? 'border-brand bg-brand text-on-solid' : 'border-slate-300 bg-surface text-ink hover:bg-slate-50',
                    )}
                  >
                    {t.presets[h]}
                  </button>
                ))}
                <button
                  type="button"
                  aria-pressed={hours === 'custom'}
                  onClick={() => setHours('custom')}
                  className={cn(
                    'h-11 rounded-lg border px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                    hours === 'custom' ? 'border-brand bg-brand text-on-solid' : 'border-slate-300 bg-surface text-ink hover:bg-slate-50',
                  )}
                >
                  {t.custom}
                </button>
              </div>
              {hours === 'custom' && (
                <Input
                  label={t.customHours}
                  hint={settings ? t.customHint(settings.maxCorrectionHours) : undefined}
                  inputMode="numeric"
                  value={customHours}
                  onChange={(e) => setCustomHours(e.target.value.replace(/\D/g, ''))}
                  error={customHours && !hoursOk ? t.customHint(settings?.maxCorrectionHours ?? 0) : undefined}
                />
              )}
            </fieldset>
          )}

          <div className="space-y-3">
            <h3 className="font-semibold">{t.inspector}</h3>
            <Input label={t.designation} optional value={form.inspectorDesignation} onChange={(e) => update({ inspectorDesignation: e.target.value })} maxLength={60} />
            <SignaturePad label={`${t.inspector}: ${t.signature}`} onChange={(b) => setSigBlobs((s) => ({ ...s, inspector: b }))} />
          </div>
          <div className="space-y-3">
            <h3 className="font-semibold">{t.contractorRep}</h3>
            <Input label={t.contractorRepName} value={form.contractorRepName} onChange={(e) => update({ contractorRepName: e.target.value })} maxLength={100} />
            <Input label={t.designation} optional value={form.contractorRepDesignation} onChange={(e) => update({ contractorRepDesignation: e.target.value })} maxLength={60} />
            <SignaturePad label={`${t.contractorRep}: ${t.signature}`} onChange={(b) => setSigBlobs((s) => ({ ...s, contractor: b }))} />
          </div>
        </section>
      )}

      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-surface px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
          <Button variant="secondary" icon={<ArrowLeft aria-hidden className="size-4" />} disabled={step === 0 || submitting} onClick={() => goTo(step - 1)}>
            {t.previous}
          </Button>
          {step < summaryStep ? (
            <Button icon={<ArrowRight aria-hidden className="size-4" />} disabled={step === 0 && !headerOk} onClick={() => goTo(step + 1)}>
              {t.next}
            </Button>
          ) : (
            <Button loading={submitting} disabled={evaluation.errors.length > 0 || form.contractorRepName.trim().length < 2 || !hoursOk} onClick={() => void submit()}>
              {t.submit}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-slate-600">{label}</dt>
      <dd className="font-medium text-ink">{value}</dd>
    </div>
  )
}
