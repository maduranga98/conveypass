import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { NotificationBanner } from '@/components/ui/NotificationBanner'
import { recordQualification } from '@/lib/api'
import { apiErrorMessage } from '@/lib/errors'
import { isExpiryDate } from '@/lib/expiry'
import { addMonths, MAX_QUALIFICATION_DUE_MONTHS, qualificationDueOk, qualificationExpiry } from '@/lib/requirementLogic'
import { strings } from '@/lib/strings'

const t = strings.qualifications.dialog

export interface RecordTarget {
  driverId: string
  driverName: string
  typeId: string
  typeName: string
  /** The type's validity in months (the company's setting, default 12): it proposes the due date. */
  validMonths: number
}

/**
 * Admin or Officer: the training was completed on this day and is valid until the due date. The due date starts at the
 * completion day plus the type's validity and follows the completion date until the user changes it by hand.
 */
export function RecordQualificationDialog({ target, today, onClose }: { target: RecordTarget | null; today: string; onClose: () => void }) {
  return (
    <Modal open={target !== null} onClose={onClose} title={target ? t.title(target.typeName, target.driverName) : ''} variant="sheet">
      {target && <Form key={`${target.driverId}_${target.typeId}`} target={target} today={today} onClose={onClose} />}
    </Modal>
  )
}

function Form({ target, today, onClose }: { target: RecordTarget; today: string; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [date, setDate] = useState(today)
  // null = follow the standard date; a string = set by hand.
  const [customDue, setCustomDue] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dateOk = isExpiryDate(date) && date <= today
  const standardDue = dateOk ? qualificationExpiry(date, target.validMonths) : ''
  const due = customDue ?? standardDue
  const dueOk = dateOk && qualificationDueOk(date, due)
  const valid = dateOk && dueOk

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!valid) return
    setBusy(true)
    setError(null)
    try {
      // The standard date is the server's default: send a due date only when it was changed by hand.
      await recordQualification({ driverId: target.driverId, typeId: target.typeId, completedOn: date, ...(customDue !== null && customDue !== standardDue ? { expiresOn: customDue } : {}) })
      await queryClient.invalidateQueries({ queryKey: ['drivers'] })
      toast.success(t.saved)
      onClose()
    } catch (err) {
      setError(apiErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
      {error && <NotificationBanner tone="error">{error}</NotificationBanner>}
      <Input label={t.date} type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} hint={t.hint} />
      <div className="space-y-1">
        <Input
          label={t.due}
          type="date"
          value={due}
          min={dateOk ? date : undefined}
          max={dateOk ? addMonths(date, MAX_QUALIFICATION_DUE_MONTHS) : undefined}
          disabled={!dateOk}
          onChange={(e) => setCustomDue(e.target.value)}
          error={dateOk && due !== '' && !dueOk ? t.dueError : undefined}
          hint={customDue === null || customDue === standardDue ? t.dueHint(target.validMonths) : undefined}
        />
        {customDue !== null && customDue !== standardDue && dateOk && (
          <button type="button" onClick={() => setCustomDue(null)} className="min-h-10 text-sm font-medium text-slate-700 underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
            {t.resetDue} ({standardDue})
          </button>
        )}
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          {strings.common.cancel}
        </Button>
        <Button type="submit" loading={busy} disabled={!valid}>
          {t.submit}
        </Button>
      </div>
    </form>
  )
}
