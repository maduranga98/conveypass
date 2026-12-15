import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/Button'
import { Input, Textarea } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { NotificationBanner } from '@/components/ui/NotificationBanner'
import { cancelInspection, deleteInspectionDraft, extendCorrectionDeadline, reactivateVehicle, markItemsCorrected, verifyCorrections } from '@/lib/api'
import { apiErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/cn'
import { strings } from '@/lib/strings'
import type { TemplateItem } from '@/types/firstDay'
import { PhotoStrip } from './PhotoStrip'
import type { FirstDayRow } from './model'

const t = strings.firstDay.actions
const common = strings.common

interface Base {
  open: boolean
  onClose: () => void
  row: FirstDayRow
  items: TemplateItem[]
}

/** Runs a callable, shows the server's message on failure and closes on success. */
function useRun(onClose: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
      toast.success(t.done)
      onClose()
    } catch (e) {
      setError(apiErrorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}

/** Safety Officer or supervisor: which failed items were fixed, what was done, and a photo. */
export function MarkCorrectedDialog({ open, onClose, row, items }: Base) {
  const { busy, error, run } = useRun(onClose)
  const todo = items.filter((i) => row.failedItemIds.includes(i.id) && (row.corrections[i.id]?.status ?? 'open') === 'open')
  const [picked, setPicked] = useState<Record<string, { note: string; photos: string[] }>>({})
  const chosen = todo.filter((i) => picked[i.id])
  const ok = chosen.length > 0 && chosen.every((i) => (picked[i.id]?.note.trim().length ?? 0) >= 3 || (picked[i.id]?.photos.length ?? 0) > 0)

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t.markCorrectedTitle}
      variant="sheet"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {common.cancel}
          </Button>
          <Button
            loading={busy}
            disabled={!ok}
            onClick={() =>
              void run(() =>
                markItemsCorrected({ inspectionId: row.id, items: chosen.map((i) => ({ itemId: i.id, fixNote: picked[i.id]?.note.trim() ?? '', fixPhotoPaths: picked[i.id]?.photos ?? [] })) }),
              )
            }
          >
            {t.markCorrected}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-slate-600">{t.markCorrectedHint}</p>
        {error && <NotificationBanner tone="error">{error}</NotificationBanner>}
        <ul className="space-y-3">
          {todo.map((i) => {
            const p = picked[i.id]
            return (
              <li key={i.id} className="space-y-2 rounded-lg border border-slate-200 p-3">
                <label className="flex items-start gap-3 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-5 accent-brand"
                    checked={Boolean(p)}
                    onChange={(e) =>
                      setPicked((s) => {
                        const n = { ...s }
                        if (e.target.checked) n[i.id] = { note: '', photos: [] }
                        else delete n[i.id]
                        return n
                      })
                    }
                  />
                  <span>
                    <span className="font-medium text-ink">
                      {i.order}. {i.textEn}
                    </span>
                    <span className="block text-slate-600">{i.textSi}</span>
                  </span>
                </label>
                {p && (
                  <div className="space-y-2 pl-8">
                    <Textarea label={t.fixNote} rows={2} maxLength={1000} value={p.note} onChange={(e) => setPicked((s) => ({ ...s, [i.id]: { note: e.target.value, photos: s[i.id]?.photos ?? [] } }))} />
                    <PhotoStrip tenantId={row.tenantId} inspectionId={row.id} kind={`fix-${i.id}`} paths={p.photos} onChange={(photos) => setPicked((s) => ({ ...s, [i.id]: { note: s[i.id]?.note ?? '', photos } }))} />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </Modal>
  )
}

/** Admin, Officer or Safety Officer: check each failed item on the vehicle and confirm it is fixed (or say what is still wrong). */
export function VerifyDialog({ open, onClose, row, items }: Base) {
  const { busy, error, run } = useRun(onClose)
  const claimed = items.filter((i) => row.failedItemIds.includes(i.id) && ['open', 'failed_again', 'fixed_claimed'].includes(row.corrections[i.id]?.status ?? 'open'))
  const [res, setRes] = useState<Record<string, { verified: boolean; note: string }>>({})
  const ok = claimed.length > 0 && claimed.every((i) => res[i.id] && (res[i.id]?.verified || (res[i.id]?.note.trim().length ?? 0) >= 3))

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t.verifyTitle}
      variant="sheet"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {common.cancel}
          </Button>
          <Button loading={busy} disabled={!ok} onClick={() => void run(() => verifyCorrections({ inspectionId: row.id, results: claimed.map((i) => ({ itemId: i.id, verified: res[i.id]?.verified ?? false, note: res[i.id]?.note.trim() ?? '' })) }))}>
            {t.verify}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-slate-600">{t.verifyHint}</p>
        {error && <NotificationBanner tone="error">{error}</NotificationBanner>}
        <ul className="space-y-3">
          {claimed.map((i) => {
            const r = res[i.id]
            const fix = row.corrections[i.id]
            return (
              <li key={i.id} className="space-y-2 rounded-lg border border-slate-200 p-3">
                <p className="text-sm font-medium text-ink">
                  {i.order}. {i.textEn}
                </p>
                {fix?.fixNote && <p className="text-sm text-slate-600">{fix.fixNote}</p>}
                <div role="radiogroup" aria-label={i.textEn} className="grid grid-cols-2 gap-2">
                  {[
                    { v: true, label: t.pass },
                    { v: false, label: t.fail },
                  ].map((o) => (
                    <button
                      key={String(o.v)}
                      type="button"
                      role="radio"
                      aria-checked={r?.verified === o.v}
                      onClick={() => setRes((s) => ({ ...s, [i.id]: { verified: o.v, note: s[i.id]?.note ?? '' } }))}
                      className={cn(
                        'h-11 rounded-lg border text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                        r?.verified !== o.v && 'border-slate-300 bg-surface text-ink hover:bg-slate-50',
                        r?.verified === o.v && o.v && 'border-success-strong bg-success-strong text-on-solid',
                        r?.verified === o.v && !o.v && 'border-danger-strong bg-danger-strong text-on-solid',
                      )}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
                {r && !r.verified && (
                  <Textarea label={t.stillWrongNote} rows={2} maxLength={1000} value={r.note} onChange={(e) => setRes((s) => ({ ...s, [i.id]: { verified: false, note: e.target.value } }))} />
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </Modal>
  )
}

/** Supervisor or admin: more time, with a reason. The server caps the total at the company maximum. */
export function ExtendDialog({ open, onClose, row, maxHours }: Omit<Base, 'items'> & { maxHours: number }) {
  const { busy, error, run } = useRun(onClose)
  const [hours, setHours] = useState('24')
  const [reason, setReason] = useState('')
  const n = Number(hours)
  const ok = Number.isInteger(n) && n >= 1 && n <= maxHours && reason.trim().length >= 3
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t.extendTitle}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {common.cancel}
          </Button>
          <Button loading={busy} disabled={!ok} onClick={() => void run(() => extendCorrectionDeadline({ inspectionId: row.id, hours: n, reason: reason.trim() }))}>
            {t.extend}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-slate-600">{t.extendHint(maxHours)}</p>
        {error && <NotificationBanner tone="error">{error}</NotificationBanner>}
        <Input label={t.extendHours} inputMode="numeric" value={hours} onChange={(e) => setHours(e.target.value.replace(/\D/g, ''))} />
        <Textarea label={t.reason} rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
    </Modal>
  )
}

/** Supervisor or admin: void an inspection, reason required. */
export function CancelDialog({ open, onClose, row }: Omit<Base, 'items'>) {
  const { busy, error, run } = useRun(onClose)
  const [reason, setReason] = useState('')
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t.cancelTitle}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t.keep}
          </Button>
          <Button variant="danger" loading={busy} disabled={reason.trim().length < 3} onClick={() => void run(() => cancelInspection({ inspectionId: row.id, reason: reason.trim() }))}>
            {t.cancel}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-slate-600">{t.cancelBody}</p>
        {error && <NotificationBanner tone="error">{error}</NotificationBanner>}
        <Textarea label={t.reason} rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
    </Modal>
  )
}

/** Admin or Safety Officer: lift the suspension an uncorrected inspection caused. A note says what was checked. */
export function ReactivateDialog({ open, onClose, row }: Omit<Base, 'items'>) {
  const { busy, error, run } = useRun(onClose)
  const [note, setNote] = useState('')
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t.reactivateTitle}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {common.cancel}
          </Button>
          <Button loading={busy} disabled={note.trim().length < 3} onClick={() => void run(() => reactivateVehicle({ inspectionId: row.id, note: note.trim() }))}>
            {t.reactivate}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-slate-600">{t.reactivateBody}</p>
        {error && <NotificationBanner tone="error">{error}</NotificationBanner>}
        <Textarea label={t.reactivateNote} rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
    </Modal>
  )
}

/** Deletes a draft for good (never a submitted inspection). `onDeleted` runs after the server confirmed. */
export function DeleteDraftDialog({ open, onClose, inspectionId, onDeleted }: { open: boolean; onClose: () => void; inspectionId: string; onDeleted?: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      await deleteInspectionDraft({ inspectionId })
      toast.success(t.deleted)
      onClose()
      onDeleted?.()
    } catch (e) {
      setError(apiErrorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t.deleteDraftTitle}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t.keep}
          </Button>
          <Button variant="danger" loading={busy} onClick={() => void remove()}>
            {t.deleteDraft}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-slate-600">{t.deleteDraftBody}</p>
        {error && <NotificationBanner tone="error">{error}</NotificationBanner>}
      </div>
    </Modal>
  )
}
