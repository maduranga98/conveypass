// "Install app": ConvoyPass is a web app (PWA). Chrome, Edge and Samsung Internet on Android, and Chrome/Edge on a
// computer, offer to install it to the home screen or desktop, where it opens full screen like a native app. The browser
// fires `beforeinstallprompt` once it is installable (often before React mounts), so this module catches it at start-up
// (`captureInstallPrompt` in main.tsx) and keeps it until the user taps the button. iPhone and iPad have no such event:
// Safari's Share > Add to Home Screen is the only way, so the button explains that instead.
import { useSyncExternalStore } from 'react'
import { browserSource, isIosDevice } from '@/features/notifications/push/env'

/** Chrome's install prompt event (not in the DOM typings). */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

/**
 * - `installed`: running as the installed app (or installed in this session): nothing to offer.
 * - `prompt`: the browser's own install dialog is ready.
 * - `ios`: iPhone/iPad: show the Add to Home Screen steps.
 * - `manual`: no prompt (yet): show where the browser keeps "Install app" / "Add to Home screen".
 */
export type InstallMode = 'installed' | 'prompt' | 'ios' | 'manual'

let deferred: BeforeInstallPromptEvent | null = null
let installed = false
let captured = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

const isStandalone = (): boolean => browserSource().standalone

/** Call once at start-up, before the app renders. Safe to call again. */
export function captureInstallPrompt(): void {
  if (captured || typeof window === 'undefined') return
  captured = true
  window.addEventListener('beforeinstallprompt', (e) => {
    // Keep the browser's mini-infobar away; our button shows the same dialog when the user asks for it.
    e.preventDefault()
    deferred = e as BeforeInstallPromptEvent
    emit()
  })
  window.addEventListener('appinstalled', () => {
    installed = true
    deferred = null
    emit()
  })
  window.matchMedia?.('(display-mode: standalone)').addEventListener?.('change', emit)
}

export function installMode(): InstallMode {
  if (installed || isStandalone()) return 'installed'
  if (deferred) return 'prompt'
  return isIosDevice(browserSource()) ? 'ios' : 'manual'
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

export const useInstallMode = (): InstallMode => useSyncExternalStore(subscribe, installMode, () => 'manual')

/** Opens the browser's install dialog. `unavailable` when there is no prompt to show (then explain the manual steps). */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const e = deferred
  if (!e) return 'unavailable'
  // A prompt can be shown only once: drop it now, the browser sends a fresh one if the user says no.
  deferred = null
  emit()
  await e.prompt()
  const { outcome } = await e.userChoice
  if (outcome === 'accepted') installed = true
  emit()
  return outcome
}

/** Tests only. */
export function resetInstallStateForTests(): void {
  deferred = null
  installed = false
  emit()
}
