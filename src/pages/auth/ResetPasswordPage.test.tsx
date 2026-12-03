import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

import { ToastProvider } from '@/components/ui'
import { AuthContext, type AuthContextValue } from '@/features/auth/auth-context'

import { ResetPasswordPage } from './ResetPasswordPage'

function renderWithAuth(value: Partial<AuthContextValue>) {
  const ctx: AuthContextValue = {
    status: 'authenticated',
    session: null,
    user: null,
    isRecoverySession: false,
    signOut: vi.fn(async () => {}),
    ...value,
  }
  return render(
    <ToastProvider>
      <AuthContext.Provider value={ctx}>
        <MemoryRouter>
          <ResetPasswordPage />
        </MemoryRouter>
      </AuthContext.Provider>
    </ToastProvider>,
  )
}

describe('ResetPasswordPage', () => {
  it('refuses a normal signed-in session without a recovery session', () => {
    renderWithAuth({ status: 'authenticated', isRecoverySession: false })
    expect(screen.getByText('This link is no longer valid')).toBeInTheDocument()
    expect(screen.queryByLabelText(/New password/)).not.toBeInTheDocument()
  })

  it('renders the password form when a recovery session is active', () => {
    renderWithAuth({ status: 'authenticated', isRecoverySession: true })
    expect(screen.getByText('Choose a new password')).toBeInTheDocument()
    expect(screen.getByLabelText(/New password/)).toBeInTheDocument()
  })
})
