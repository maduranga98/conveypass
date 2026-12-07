import { Download, FileUp } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { NotificationBanner } from '@/components/ui/NotificationBanner'
import { importDrivers } from '@/lib/api'
import { apiErrorMessage } from '@/lib/errors'
import { formatPin } from '@/lib/pin'
import { strings } from '@/lib/strings'
import { useSensitiveState } from '@/features/platform/sensitive'
import { useContractorList } from '@/features/shared/queries'
import { useScope, type Scope } from '@/features/shared/scope'
import { downloadText, toCsv } from '@/features/vehicles/csv'
import { DRIVER_TEMPLATE_CSV, parseDriverCsv, type DriverCsvRow } from './csv'
import { importDriversInChunks, type DriverRowOutcome } from './importRunner'

const t = strings.drivers.import
const PREVIEW_ROWS = 200

interface IssuedDriver {
  name: string
  phone: string
  nicNo: string
  pin: string
}

type Step =
  | { name: 'pick' }
  | { name: 'preview'; fileName: string; rows: DriverCsvRow[]; truncated: boolean }
  | { name: 'importing'; done: number; total: number }
  | { name: 'done'; issued: IssuedDriver[]; failed: { raw: DriverCsvRow['raw']; error: string }[] }

const rowError = (code: string): string => (t.rowErrors as Record<string, string>)[code] ?? code

export function DriverImportModal({ scope, open, onClose }: { scope: Scope; open: boolean; onClose: () => void }) {
  // The PIN list is on screen after an import: it can only be closed with "I've saved the PINs".
  const [locked, setLocked] = useState(false)
  const close = () => {
    setLocked(false)
    onClose()
  }
  return (
    <Modal open={open} onClose={close} title={t.title} variant="drawer" dismissible={!locked}>
      {open && <ImportFlow scope={scope} onClose={close} onPins={setLocked} />}
    </Modal>
  )
}

function ImportFlow({ scope, onClose, onPins }: { scope: Scope; onClose: () => void; onPins: (has: boolean) => void }) {
  const { isAdmin } = useScope(scope)
  const contractors = useContractorList(scope)
  const input = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState<Step>({ name: 'pick' })
  const [contractorId, setContractorId] = useState('')
  const [error, setError] = useState<string | null>(null)
  // PINs exist only in this component's state; a session end or unmount drops them.
  useSensitiveState(() => {
    setStep({ name: 'pick' })
    onPins(false)
  })

  const active = (contractors.data ?? []).filter((c) => c.status === 'active')
  const canPick = !isAdmin || contractorId !== ''

  const onFile = async (file: File | undefined) => {
    if (!file) return
    setError(null)
    const parsed = parseDriverCsv(await file.text())
    if (input.current) input.current.value = ''
    if (!parsed.ok) {
      setError(parsed.reason === 'header' ? t.headerError : t.fileEmpty)
      return
    }
    setStep({ name: 'preview', fileName: file.name, rows: parsed.rows, truncated: parsed.truncated })
  }

  const run = async (rows: DriverCsvRow[]) => {
    const valid = rows.filter((r) => r.value !== null)
    setStep({ name: 'importing', done: 0, total: valid.length })
    const outcomes: DriverRowOutcome[] = await importDriversInChunks(
      valid,
      async (chunk) => (await importDrivers({ ...(isAdmin ? { contractorId } : {}), rows: chunk })).results,
      { describeError: apiErrorMessage, onProgress: (done, total) => setStep({ name: 'importing', done, total }) },
    )
    const failed = [
      ...rows.filter((r) => r.value === null).map((r) => ({ raw: r.raw, error: r.error ?? '' })),
      ...outcomes.filter((o) => !o.ok).map((o) => ({ raw: o.row.raw, error: rowError(o.error ?? 'internal') })),
    ]
    const issued = outcomes.flatMap((o) =>
      o.ok && o.pin ? [{ name: o.row.raw.name, phone: o.row.raw.phone, nicNo: o.row.raw.nicNo, pin: o.pin }] : [],
    )
    if (issued.length > 0) toast.success(t.imported(issued.length))
    onPins(issued.length > 0)
    setStep({ name: 'done', issued, failed })
  }

  return (
    <div className="space-y-5">
      {step.name === 'pick' && (
        <>
          {isAdmin && (
            <Select label={strings.drivers.form.contractor} hint={canPick ? undefined : t.pickContractor} value={contractorId} onChange={(e) => setContractorId(e.target.value)} disabled={contractors.isPending}>
              <option value="">{strings.drivers.form.contractorPlaceholder}</option>
              {active.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          )}
          {error && <NotificationBanner tone="error">{error}</NotificationBanner>}
          <div className="space-y-3 rounded-xl border border-dashed border-slate-300 p-6 text-center">
            <FileUp aria-hidden className="mx-auto size-8 text-slate-300" />
            <p className="text-sm text-slate-500">{t.hint}</p>
            <Button icon={<FileUp aria-hidden className="size-4" />} disabled={!canPick} onClick={() => input.current?.click()}>
              {t.chooseFile}
            </Button>
            <input ref={input} type="file" accept=".csv,text/csv" className="sr-only" tabIndex={-1} aria-label={t.chooseFile} onChange={(e) => void onFile(e.target.files?.[0])} />
          </div>
          <Button variant="secondary" className="w-full" icon={<Download aria-hidden className="size-4" />} onClick={() => downloadText('convoypass-drivers-template.csv', DRIVER_TEMPLATE_CSV)}>
            {t.template}
          </Button>
        </>
      )}

      {step.name === 'preview' && <Preview step={step} onBack={() => setStep({ name: 'pick' })} onImport={() => void run(step.rows)} />}

      {step.name === 'importing' && (
        <div role="status" className="space-y-3 py-10 text-center">
          <p className="text-sm font-medium">{t.importing}</p>
          <progress className="h-2 w-full accent-accent" value={step.done} max={Math.max(step.total, 1)} aria-label={t.importing} />
          <p className="text-xs text-slate-500">
            {step.done} / {step.total}
          </p>
        </div>
      )}

      {step.name === 'done' && (
        <Summary
          issued={step.issued}
          failed={step.failed}
          onAnother={() => {
            onPins(false)
            setStep({ name: 'pick' })
          }}
          onClose={() => {
            // Dropping the step drops the PINs.
            setStep({ name: 'pick' })
            onClose()
          }}
        />
      )}
    </div>
  )
}

function Preview({ step, onBack, onImport }: { step: Extract<Step, { name: 'preview' }>; onBack: () => void; onImport: () => void }) {
  const valid = useMemo(() => step.rows.filter((r) => r.value !== null).length, [step.rows])
  const invalid = step.rows.length - valid
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold">{t.previewTitle}</h3>
        <p className="mt-0.5 truncate text-xs text-slate-500">{step.fileName}</p>
        <p className="mt-2 flex flex-wrap gap-x-3 text-sm">
          <span className="text-success-strong">{t.valid(valid)}</span>
          {invalid > 0 && <span className="text-danger-strong">{t.invalid(invalid)}</span>}
        </p>
        {step.truncated && <p className="mt-1 text-xs text-warning-strong">{t.tooMany(500)}</p>}
      </div>
      <div className="max-h-96 overflow-auto rounded-xl border border-slate-200">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-slate-50 text-slate-500">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">{t.rowCol}</th>
              <th scope="col" className="px-3 py-2 font-medium">{t.nameCol}</th>
              <th scope="col" className="px-3 py-2 font-medium">{t.phoneCol}</th>
              <th scope="col" className="px-3 py-2 font-medium">{t.nicCol}</th>
              <th scope="col" className="px-3 py-2 font-medium">{t.statusCol}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {step.rows.slice(0, PREVIEW_ROWS).map((r) => (
              <tr key={r.line} className={r.value ? '' : 'bg-danger-soft/60'}>
                <td className="px-3 py-2 tabular-nums text-slate-500">{r.line}</td>
                <td className="px-3 py-2">{r.raw.name || strings.common.none}</td>
                <td className="px-3 py-2">{r.raw.phone || strings.common.none}</td>
                <td className="px-3 py-2 font-mono">{r.raw.nicNo || strings.common.none}</td>
                <td className={r.value ? 'px-3 py-2 text-success-strong' : 'px-3 py-2 text-danger-strong'}>{r.value ? t.ok : r.error}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {step.rows.length > PREVIEW_ROWS && <p className="text-xs text-slate-500">{strings.list.capNotice(PREVIEW_ROWS)}</p>}
      {valid === 0 && <p className="text-sm text-slate-500">{t.nothingValid}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onBack}>
          {strings.common.cancel}
        </Button>
        <Button disabled={valid === 0} onClick={onImport}>
          {t.importValid(valid)}
        </Button>
      </div>
    </div>
  )
}

function Summary({ issued, failed, onAnother, onClose }: { issued: IssuedDriver[]; failed: { raw: DriverCsvRow['raw']; error: string }[]; onAnother: () => void; onClose: () => void }) {
  const downloadFailed = () =>
    downloadText(
      'convoypass-drivers-failed.csv',
      toCsv(failed.map((f) => ({ ...f.raw, error: f.error })), ['name', 'phone', 'nicNo', 'licenseNo', 'error']),
    )
  const downloadPins = () =>
    downloadText(t.pinsFileName, toCsv(issued.map((d) => ({ ...d, pin: formatPin(d.pin) })), ['name', 'phone', 'nicNo', 'pin']))
  const hasPins = issued.length > 0
  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-base font-semibold">{t.summaryTitle}</h3>
        <p className="mt-2 flex flex-wrap gap-x-4 text-sm" role="status">
          <span className="text-success-strong">{t.imported(issued.length)}</span>
          <span className={failed.length > 0 ? 'text-danger-strong' : 'text-slate-500'}>{t.failed(failed.length)}</span>
        </p>
      </div>

      {hasPins && (
        <section className="space-y-3" aria-label={t.pinsTitle}>
          <NotificationBanner tone="warning">{t.pinsWarning}</NotificationBanner>
          <ul className="max-h-64 divide-y divide-slate-100 overflow-auto rounded-xl border border-slate-200 text-sm">
            {issued.map((d, i) => (
              <li key={i} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="truncate">{d.name}</span>
                <span className="font-mono font-semibold tracking-widest">{formatPin(d.pin)}</span>
              </li>
            ))}
          </ul>
          <Button className="w-full" icon={<Download aria-hidden className="size-4" />} onClick={downloadPins}>
            {t.downloadPins}
          </Button>
        </section>
      )}

      {failed.length > 0 && (
        <>
          <ul className="max-h-64 divide-y divide-slate-100 overflow-auto rounded-xl border border-slate-200 text-xs">
            {failed.slice(0, PREVIEW_ROWS).map((f, i) => (
              <li key={i} className="flex justify-between gap-3 px-3 py-2">
                <span>{f.raw.name || strings.common.none}</span>
                <span className="text-right text-danger-strong">{f.error}</span>
              </li>
            ))}
          </ul>
          <Button variant="secondary" className="w-full" icon={<Download aria-hidden className="size-4" />} onClick={downloadFailed}>
            {t.downloadFailed}
          </Button>
        </>
      )}

      <div className="flex justify-end gap-2">
        {!hasPins && (
          <Button variant="secondary" onClick={onAnother}>
            {t.another}
          </Button>
        )}
        <Button onClick={onClose}>{hasPins ? t.pinsSaved : strings.common.done}</Button>
      </div>
    </div>
  )
}
