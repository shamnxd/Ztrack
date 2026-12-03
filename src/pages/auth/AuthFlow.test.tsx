import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { AuthContext, type AuthContextValue } from '@/features/auth/auth-context'
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '@/features/workspace/workspace-context'
import { CreateAgencyPage } from '@/pages/onboarding/CreateAgencyPage'

import { SignInPage } from './SignInPage'
import { SignUpPage } from './SignUpPage'

const authValue: AuthContextValue = {
  status: 'unauthenticated',
  session: null,
  user: null,
  isRecoverySession: false,
  signOut: () => Promise.resolve(),
}

const workspaceValue: WorkspaceContextValue = {
  status: 'no-organization',
  memberships: [],
  organization: null,
  membership: null,
  role: null,
  error: null,
  switchOrganization: vi.fn(),
  refresh: () => Promise.resolve(),
}

describe('Auth & onboarding pages', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('keeps agency details off the sign-up form and matches homepage branding', () => {
    render(
      <AuthContext.Provider value={authValue}>
        <MemoryRouter initialEntries={['/sign-up']}>
          <SignUpPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    )

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Create your account')
    expect(screen.getByLabelText(/Your name/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Work email/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/^Password/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Confirm password/i)).toBeInTheDocument()

    expect(screen.queryByLabelText(/Agency name/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/^Country/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/^Currency/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Time zone/i)).not.toBeInTheDocument()

    expect(screen.getAllByRole('link', { name: 'Ztrack home' }).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/by ZKQY Technologies/i).length).toBeGreaterThan(0)
  })

  it('renders SignInPage inside the unified Ztrack AuthLayout', () => {
    render(
      <AuthContext.Provider value={authValue}>
        <MemoryRouter initialEntries={['/sign-in']}>
          <SignInPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    )

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Sign in')
    expect(screen.getByLabelText(/Email/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/^Password/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('pre-fills India defaults dynamically on CreateAgencyPage and updates currency on country change', async () => {
    const user = userEvent.setup()
    const realResolvedOptions = Intl.DateTimeFormat.prototype.resolvedOptions
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (
      this: Intl.DateTimeFormat,
    ) {
      return {
        ...realResolvedOptions.call(this),
        timeZone: 'Asia/Calcutta',
      }
    })

    render(
      <AuthContext.Provider value={{ ...authValue, status: 'authenticated' }}>
        <WorkspaceContext.Provider value={workspaceValue}>
          <MemoryRouter initialEntries={['/welcome']}>
            <CreateAgencyPage />
          </MemoryRouter>
        </WorkspaceContext.Provider>
      </AuthContext.Provider>,
    )

    const countrySelect = screen.getByLabelText<HTMLSelectElement>(/^Country/i)
    const currencySelect = screen.getByLabelText<HTMLSelectElement>(/^Currency/i)
    const timeZoneSelect = screen.getByLabelText<HTMLSelectElement>(/Time zone/i)

    expect(countrySelect.value).toBe('IN')
    expect(currencySelect.value).toBe('INR')
    expect(['Asia/Kolkata', 'Asia/Calcutta']).toContain(timeZoneSelect.value)

    await user.selectOptions(countrySelect, 'AE')
    expect(currencySelect.value).toBe('AED')
  })
})
