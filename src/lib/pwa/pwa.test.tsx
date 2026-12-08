import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { PwaUpdateBanner } from '@/components/feedback/PwaUpdateBanner'

import { type BeforeInstallPromptEvent, promptPwaInstall, usePwaStatus } from './pwa'

function InstallProbe() {
  const state = usePwaStatus()
  return (
    <div>
      <span data-testid="can-install">{String(state.canInstall)}</span>
      <span data-testid="standalone">{String(state.isStandalone)}</span>
    </div>
  )
}

describe('PWA install prompt store', () => {
  it('captures beforeinstallprompt and clears it after promptPwaInstall resolves', async () => {
    render(<InstallProbe />)
    expect(screen.getByTestId('can-install').textContent).toBe('false')

    const promptSpy = vi.fn().mockResolvedValue(undefined)
    const event = new Event('beforeinstallprompt') as BeforeInstallPromptEvent
    event.preventDefault = vi.fn()
    event.prompt = promptSpy
    event.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' })

    act(() => {
      window.dispatchEvent(event)
    })

    expect(screen.getByTestId('can-install').textContent).toBe('true')

    let accepted = false
    await act(async () => {
      accepted = await promptPwaInstall()
    })

    expect(accepted).toBe(true)
    expect(promptSpy).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('can-install').textContent).toBe('false')
  })

  it('keeps PwaUpdateBanner hidden until a waiting service worker exists', () => {
    const { container } = render(<PwaUpdateBanner />)
    expect(container).toBeEmptyDOMElement()
  })
})
