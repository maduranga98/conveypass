import { Download } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/Button'
import { strings } from '@/lib/strings'
import { downloadText } from '@/features/vehicles/csv'
import { expiredCsv } from './expiredExport'

/** Builds the rows on click (so they are as fresh as the live list), downloads a CSV, or says nothing has expired. */
export function ExportExpiredButton({ build, columns, fileName }: { build: () => Record<string, string>[]; columns: string[]; fileName: string }) {
  const t = strings.expiredExport
  const run = () => {
    const rows = build()
    if (rows.length === 0) {
      toast.info(t.none)
      return
    }
    downloadText(fileName, expiredCsv(rows, columns))
    toast.success(t.done(rows.length))
  }
  return (
    <Button variant="secondary" icon={<Download aria-hidden className="size-4" />} onClick={run}>
      {t.button}
    </Button>
  )
}
