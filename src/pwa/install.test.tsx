import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { captureInstallPrompt, installMode, resetInstallStateForTests } from './install'
import { InstallAppButton } from './InstallAppButton'

vi.mock('sonner', () => ({ toast: { success: vi.fn() } }))

const setUA = (ua: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua)
const standalone = (on: boolean) => {
  window.matchMedia = ((q: string) => ({ matches: on && q.includes('standalone'), addEventListener: () => undefined })) as unknown as typeof window.matchMedia
}
const firePrompt = (outcome: 'accepted' | 'dismissed') => {
  const e = new Event('beforeinstallprompt') as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
  e.prompt = vi.fn(async () => undefined)
  e.userChoice = Promise.resolve({ outcome })
  act(() => {
    window.dispatchEvent(e)
  })
  return e
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', '') }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open') }
  standalone(false)
  setUA('Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile')
  captureInstallPrompt()
  resetInstallStateForTests()
})
afterEach(() => vi.restoreAllMocks())

describe('Install app', () => {
  it('opens Chrome’s own install dialog once the browser offers it, and hides after installing', async () => {
    render(<InstallAppButton variant="pill" />)
    const e = firePrompt('accepted')
    expect(installMode()).toBe('prompt')
    await userEvent.click(screen.getByRole('button', { name: 'Install app' }))
    expect(e.prompt).toHaveBeenCalledTimes(1)
    expect(installMode()).toBe('installed')
    expect(screen.queryByRole('button', { name: 'Install app' })).not.toBeInTheDocument()
  })

  it('without a prompt, shows the Chrome menu steps', async () => {
    render(<InstallAppButton />)
    await userEvent.click(screen.getByRole('button', { name: /Install app/ }))
    expect(await screen.findByText(/Tap “Install app” or “Add to Home screen”/)).toBeInTheDocument()
  })

  it('on an iPhone, shows Add to Home Screen steps', async () => {
    setUA('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1')
    render(<InstallAppButton />)
    await userEvent.click(screen.getByRole('button', { name: /Install app/ }))
    expect(await screen.findByText('Choose “Add to Home Screen”.')).toBeInTheDocument()
  })

  it('is hidden inside the installed app', () => {
    standalone(true)
    render(<InstallAppButton />)
    expect(screen.queryByRole('button', { name: /Install app/ })).not.toBeInTheDocument()
  })
})
