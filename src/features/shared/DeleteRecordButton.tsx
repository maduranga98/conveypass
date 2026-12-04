import { useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { apiErrorMessage } from '@/lib/errors'
import { strings } from '@/lib/strings'

interface Props {
  title: string
  body: string
  doneMessage: string
  /** TanStack Query key prefix to refresh afterwards. */
  queryKey: 'vehicles' | 'drivers'
  run: () => Promise<unknown>
  onDeleted: () => void
  className?: string
}

/** Delete with a confirmation. The server refuses a record that has history and says why; that message is shown as is. */
export function DeleteRecordButton({ title, body, doneMessage, queryKey, run, onDeleted, className }: Props) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const confirm = async () => {
    setBusy(true)
    try {
      await run()
      await queryClient.invalidateQueries({ queryKey: [queryKey] })
      toast.success(doneMessage)
      setOpen(false)
      onDeleted()
    } catch (e) {
      toast.error(apiErrorMessage(e))
      setOpen(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button variant="danger" className={className} icon={<Trash2 aria-hidden className="size-4" />} onClick={() => setOpen(true)}>
        {strings.deletion.action}
      </Button>
      <ConfirmDialog
        open={open}
        title={title}
        body={body}
        confirmLabel={strings.deletion.action}
        tone="danger"
        loading={busy}
        onConfirm={() => void confirm()}
        onCancel={() => setOpen(false)}
      />
    </>
  )
}
