import { useQueryClient } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Modal } from '@/components/ui/Modal'
import { NotificationBanner } from '@/components/ui/NotificationBanner'
import { reissuePins } from '@/lib/api'
import { apiErrorMessage } from '@/lib/errors'
import { formatPin } from '@/lib/pin'
import { strings } from '@/lib/strings'
import { useSensitiveState } from '@/features/platform/sensitive'
import { downloadText, toCsv } from '@/features/vehicles/csv'

const t = strings.reissue.bulk
/** Each uid costs an Auth update and a transaction on the server, so calls stay well inside their timeout. */
export const BULK_REISSUE_CHUNK = 25

export interface BulkTarget {
  id: string
  name: string
  phone: string
}

interface Issued extends BulkTarget {
  pin: string
}

type Step = { name: 'confirm' } | { name: 'working'; done: number; total: number } | { name: 'done'; issued: Issued[]; failed: string[] }

/**
 * "Reissue PINs" for many drivers at once: confirm, then chunks of 25 through `reissuePins`, then the one-time list. The PINs live
 * in this component's state only (`useSensitiveState`); the list closes only with "I've saved the PINs".
 */
export function BulkReissuePinsDialog({ targets, open, onClose }: { targets: BulkTarget[]; open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [step, setStep] = useState<Step>({ name: 'confirm' })
  useSensitiveState(() => setStep({ name: 'confirm' }))

  const close = () => {
    setStep({ name: 'confirm' }) // dropping the step drops the PINs
    onClose()
  }

  const run = async () => {
    const byId = new Map(targets.map((d) => [d.id, d]))
    const issued: Issued[] = []
    const failed: string[] = []
    setStep({ name: 'working', done: 0, total: targets.length })
    for (let start = 0; start < targets.length; start += BULK_REISSUE_CHUNK) {
      const chunk = targets.slice(start, start + BULK_REISSUE_CHUNK)
      try {
        const { results } = await reissuePins({ uids: chunk.map((d) => d.id) })
        const seen = new Set<string>()
        for (const r of results) {
          const person = byId.get(r.uid)
          if (!person) continue
          seen.add(r.uid)
          if (r.ok && r.pin) issued.push({ ...person, pin: r.pin })
          else failed.push(person.name)
        }
        for (const d of chunk) if (!seen.has(d.id)) failed.push(d.name)
      } catch (e) {
        // A failed call fails only its own chunk; an earlier chunk's PINs are already issued and must still be shown.
        toast.error(apiErrorMessage(e))
        failed.push(...chunk.map((d) => d.name))
      }
      setStep({ name: 'working', done: Math.min(start + BULK_REISSUE_CHUNK, targets.length), total: targets.length })
    }
    void queryClient.invalidateQueries({ queryKey: ['users'] })
    if (issued.length > 0) toast.success(t.reissued(issued.length))
    setStep({ name: 'done', issued, failed })
  }

  if (step.name === 'confirm') {
    return (
      <ConfirmDialog
        open={open && targets.length > 0}
        title={t.title}
        body={t.body(targets.length)}
        confirmLabel={t.confirm(targets.length)}
        tone="danger"
        onConfirm={() => void run()}
        onCancel={close}
      />
    )
  }

  const locked = step.name === 'working' || (step.name === 'done' && step.issued.length > 0)
  return (
    <Modal open={open} onClose={close} title={t.doneTitle} variant="drawer" dismissible={!locked}>
      {step.name === 'working' ? (
        <div role="status" className="space-y-3 py-10 text-center">
          <p className="text-sm font-medium">{t.working}</p>
          <progress className="h-2 w-full accent-accent" value={step.done} max={Math.max(step.total, 1)} aria-label={t.working} />
          <p className="text-xs text-slate-500">
            {step.done} / {step.total}
          </p>
        </div>
      ) : (
        <Done issued={step.issued} failed={step.failed} onClose={close} />
      )}
    </Modal>
  )
}

function Done({ issued, failed, onClose }: { issued: Issued[]; failed: string[]; onClose: () => void }) {
  const download = () =>
    downloadText(t.fileName, toCsv(issued.map((d) => ({ name: d.name, phone: d.phone, pin: formatPin(d.pin) })), ['name', 'phone', 'pin']))
  return (
    <div className="space-y-5">
      <p className="flex flex-wrap gap-x-4 text-sm" role="status">
        <span className="text-success-strong">{t.reissued(issued.length)}</span>
        <span className={failed.length > 0 ? 'text-danger-strong' : 'text-slate-500'}>{t.failed(failed.length)}</span>
      </p>
      {issued.length > 0 && (
        <section className="space-y-3" aria-label={t.doneTitle}>
          <NotificationBanner tone="warning">{t.warning}</NotificationBanner>
          <ul className="max-h-64 divide-y divide-slate-100 overflow-auto rounded-xl border border-slate-200 text-sm">
            {issued.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="truncate">{d.name}</span>
                <span className="font-mono font-semibold tracking-widest">{formatPin(d.pin)}</span>
              </li>
            ))}
          </ul>
          <Button className="w-full" icon={<Download aria-hidden className="size-4" />} onClick={download}>
            {t.download}
          </Button>
        </section>
      )}
      {failed.length > 0 && (
        <ul className="max-h-40 divide-y divide-slate-100 overflow-auto rounded-xl border border-slate-200 text-xs">
          {failed.map((name, i) => (
            <li key={i} className="px-3 py-2 text-danger-strong">
              {name}
            </li>
          ))}
        </ul>
      )}
      <div className="flex justify-end">
        <Button onClick={onClose}>{issued.length > 0 ? t.saved : strings.common.done}</Button>
      </div>
    </div>
  )
}
