import { Camera, ImagePlus, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { PenaltyPhoto } from '@/features/penalties/PenaltyPhoto'
import { MAX_FIRST_DAY_PHOTOS } from '@/lib/firstDayLogic'
import { strings } from '@/lib/strings'
import { uploadInspectionPhoto } from './evidence'

const t = strings.firstDay.form

interface Props {
  tenantId: string
  inspectionId: string
  /** Part of the file name: `i04`, `fix-i04`, `fitness`. */
  kind: string
  paths: string[]
  onChange: (paths: string[]) => void
  disabled?: boolean
  max?: number
}

/** Up to three photos for one item. Each is compressed in the browser and uploaded at once; the form keeps only the paths. */
export function PhotoStrip({ tenantId, inspectionId, kind, paths, onChange, disabled, max = MAX_FIRST_DAY_PHOTOS }: Props) {
  const camera = useRef<HTMLInputElement>(null)
  const files = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)

  const pick = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    setError(false)
    try {
      const path = await uploadInspectionPhoto(tenantId, inspectionId, kind, file)
      onChange([...paths, path])
    } catch {
      setError(true)
    } finally {
      setBusy(false)
      if (camera.current) camera.current.value = ''
      if (files.current) files.current.value = ''
    }
  }

  return (
    <div className="space-y-2">
      {paths.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {paths.map((p, i) => (
            <li key={p} className="relative">
              <PenaltyPhoto path={p} alt={strings.firstDay.detail.photoAlt(i + 1)} className="size-20" />
              <button
                type="button"
                disabled={disabled}
                aria-label={t.removePhoto}
                onClick={() => onChange(paths.filter((x) => x !== p))}
                className="absolute -top-2 -right-2 grid size-7 place-items-center rounded-full bg-ink text-on-solid focus-visible:outline-2 focus-visible:outline-focus"
              >
                <X aria-hidden className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {paths.length < max && (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" className="hidden pointer-coarse:inline-flex" icon={<Camera aria-hidden className="size-4" />} loading={busy} disabled={disabled} onClick={() => camera.current?.click()}>
            {t.addPhoto}
          </Button>
          <Button variant="secondary" size="sm" icon={<ImagePlus aria-hidden className="size-4" />} loading={busy} disabled={disabled} onClick={() => files.current?.click()}>
            {t.addPhoto}
          </Button>
        </div>
      )}
      <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-label={t.addPhoto} onChange={(e) => void pick(e.target.files?.[0])} />
      <input ref={files} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-label={t.addPhoto} onChange={(e) => void pick(e.target.files?.[0])} />
      {busy && <p className="text-xs text-slate-600">{t.uploading}</p>}
      {error && (
        <p role="alert" className="text-xs text-danger">
          {t.photoFailed}
        </p>
      )}
    </div>
  )
}
