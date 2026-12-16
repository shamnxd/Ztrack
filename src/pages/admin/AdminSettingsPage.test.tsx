import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ToastProvider } from '@/components/ui'
import { AuthContext, type AuthContextValue } from '@/features/auth/auth-context'
import * as platformApi from '@/features/platform/api'

import { AdminSettingsPage } from './AdminSettingsPage'

const authValue: AuthContextValue = {
  status: 'authenticated',
  session: null,
  user: { id: 'admin-1', email: 'admin@ztrack.test' } as AuthContextValue['user'],
  isRecoverySession: false,
  signOut: () => Promise.resolve(),
}

describe('AdminSettingsPage', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('toggles signup email verification policy in platform settings', async () => {
    const user = userEvent.setup()
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    vi.spyOn(platformApi, 'fetchPlatformSettings').mockResolvedValue({
      company_name: 'Ztrack Cloud',
      support_email: 'support@ztrack.test',
      last_webhook_at: null,
      last_webhook_event: null,
      require_email_verification: true,
    })
    vi.spyOn(platformApi, 'fetchRazorpayStatus').mockResolvedValue({
      configured: false,
      mode: null,
      source: 'none',
      keyIdMasked: null,
      webhookSecretSet: false,
      webhookUrl: 'https://example.test/webhook',
      connectedAt: null,
    })
    const updateSpy = vi.spyOn(platformApi, 'updatePlatformSettings').mockResolvedValue(undefined)

    render(
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <AuthContext.Provider value={authValue}>
            <MemoryRouter>
              <AdminSettingsPage />
            </MemoryRouter>
          </AuthContext.Provider>
        </ToastProvider>
      </QueryClientProvider>,
    )

    const toggle = await screen.findByLabelText(/Require email verification on sign-up/i)
    expect(toggle).toBeChecked()
    expect(screen.getByText('Verification required')).toBeInTheDocument()

    await user.click(toggle)

    expect(updateSpy).toHaveBeenCalledWith({
      companyName: 'Ztrack Cloud',
      supportEmail: 'support@ztrack.test',
      requireEmailVerification: false,
    })

    const linkButton = screen.getByRole('button', { name: 'Email link' })
    await user.click(linkButton)

    expect(updateSpy).toHaveBeenCalledWith({
      companyName: 'Ztrack Cloud',
      supportEmail: 'support@ztrack.test',
      requireEmailVerification: true,
      emailVerificationMethod: 'link',
    })
  })
})
