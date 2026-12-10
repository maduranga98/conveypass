import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { strings } from '@/lib/strings'

const t = strings.firstDay.form

interface Props {
  label: string
  /** The drawn signature as a PNG, or null when cleared. */
  onChange: (png: Blob | null) => void
  disabled?: boolean
}

/** A canvas the person signs on with a finger or mouse. The stroke takes the page's text colour (no colour is hard-coded). */
export function SignaturePad({ label, onChange, disabled }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const [signed, setSigned] = useState(false)

  useEffect(() => {
    const c = canvas.current
    if (!c) return
    // Match the drawing buffer to the CSS size so strokes are not blurred or offset.
    const ratio = window.devicePixelRatio || 1
    c.width = c.clientWidth * ratio
    c.height = c.clientHeight * ratio
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.scale(ratio, ratio)
    ctx.lineWidth = 2.2
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = getComputedStyle(c).color
  }, [])

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return
    const ctx = e.currentTarget.getContext('2d')
    if (!ctx) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drawing.current = true
    const { x, y } = point(e)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + 0.01, y)
    ctx.stroke()
  }
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return
    const ctx = e.currentTarget.getContext('2d')
    if (!ctx) return
    const { x, y } = point(e)
    ctx.lineTo(x, y)
    ctx.stroke()
  }
  const up = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return
    drawing.current = false
    setSigned(true)
    e.currentTarget.toBlob((b) => onChange(b), 'image/png')
  }
  const clear = useCallback(() => {
    const c = canvas.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, c.width, c.height)
    ctx.restore()
    setSigned(false)
    onChange(null)
  }, [onChange])

  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium text-slate-700">{label}</p>
      <canvas
        ref={canvas}
        role="img"
        aria-label={signed ? `${label}: ${t.signed}` : label}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        className="h-32 w-full touch-none rounded-lg border border-slate-300 bg-surface text-ink"
      />
      <div className="flex items-center justify-between">
        <p className="text-xs text-slate-600">{t.signatureHint}</p>
        <Button variant="ghost" size="sm" onClick={clear} disabled={disabled || !signed}>
          {t.clear}
        </Button>
      </div>
    </div>
  )
}
