import { Download, EllipsisVertical, Share, SquarePlus } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Modal } from '@/components/ui/Modal'
import { cn } from '@/lib/cn'
import { strings } from '@/lib/strings'
import { browserSource } from '@/features/notifications/push/env'
import { promptInstall, useInstallMode } from './install'

const t = strings.install

/**
 * "Install app" for the web app (no app store, no APK). Hidden inside the installed app. Where the browser has its install
 * dialog ready it opens it; otherwise (iPhone, or a browser that has not offered it yet) it shows the steps.
 * `pill` is the small button on the sign-in screens, `card` the row on the account page.
 */
export function InstallAppButton({ variant = 'card', className }: { variant?: 'pill' | 'card'; className?: string }) {
  const mode = useInstallMode()
  const [help, setHelp] = useState<'ios' | 'manual' | null>(null)
  if (mode === 'installed') return null

  const onClick = async () => {
    if (mode === 'ios') return setHelp('ios')
    const outcome = await promptInstall()
    if (outcome === 'unavailable') setHelp('manual')
    else if (outcome === 'accepted') toast.success(t.installed)
  }

  return (
    <>
      {variant === 'pill' ? (
        <button
          type="button"
          onClick={() => void onClick()}
          className={cn(
            'inline-flex min-h-11 items-center gap-2 rounded-full border border-slate-300 bg-surface px-4 text-sm font-semibold text-ink shadow-sm hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
            className,
          )}
        >
          <Download aria-hidden className="size-4" />
          {t.button}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void onClick()}
          className={cn(
            'flex w-full items-center gap-4 rounded-2xl border border-slate-300 bg-surface p-4 text-left hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
            className,
          )}
        >
          <img src="/android-chrome-192x192.png" alt="" className="size-12 shrink-0 rounded-xl" />
          <span className="min-w-0 flex-1">
            <span className="block font-bold text-ink">{t.cardTitle}</span>
            <span className="block text-sm text-slate-600">{t.cardBody}</span>
          </span>
          <span className="inline-flex h-11 shrink-0 items-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-on-solid">
            <Download aria-hidden className="size-4" />
            {t.button}
          </span>
        </button>
      )}
      <Modal open={help !== null} onClose={() => setHelp(null)} title={t.helpTitle} variant="sheet">
        {help && <InstallSteps kind={help} />}
      </Modal>
    </>
  )
}

function InstallSteps({ kind }: { kind: 'ios' | 'manual' }) {
  const android = /Android/i.test(browserSource().userAgent)
  const steps =
    kind === 'ios'
      ? [
          { icon: <Share aria-hidden className="size-5" />, text: t.ios[0] },
          { icon: <SquarePlus aria-hidden className="size-5" />, text: t.ios[1] },
          { icon: <Download aria-hidden className="size-5" />, text: t.ios[2] },
        ]
      : android
        ? [
            { icon: <EllipsisVertical aria-hidden className="size-5" />, text: t.android[0] },
            { icon: <SquarePlus aria-hidden className="size-5" />, text: t.android[1] },
            { icon: <Download aria-hidden className="size-5" />, text: t.android[2] },
          ]
        : [
            { icon: <Download aria-hidden className="size-5" />, text: t.desktop[0] },
            { icon: <EllipsisVertical aria-hidden className="size-5" />, text: t.desktop[1] },
          ]
  return (
    <div className="space-y-4">
      <p className="text-base text-slate-700">{t.helpIntro}</p>
      <ol className="space-y-3">
        {steps.map((s, i) => (
          <li key={s.text} className="flex items-start gap-3 rounded-xl bg-slate-50 p-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface text-sm font-bold text-ink ring-1 ring-slate-200">{i + 1}</span>
            <span className="flex flex-1 items-start gap-2 pt-1 text-base text-ink">
              <span className="mt-0.5 text-slate-700">{s.icon}</span>
              {s.text}
            </span>
          </li>
        ))}
      </ol>
      {kind === 'manual' && <p className="text-sm text-slate-600">{t.manualNote}</p>}
    </div>
  )
}
