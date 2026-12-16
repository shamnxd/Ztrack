import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { paths } from '@/app/routes/paths'
import { ToastProvider } from '@/components/ui'
import { AuthContext, type AuthContextValue } from '@/features/auth/auth-context'
import * as subscriptionApi from '@/features/subscription/api'
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '@/features/workspace/workspace-context'
import { CreateAgencyPage } from '@/pages/onboarding/CreateAgencyPage'
import { SelectPlanPage } from '@/pages/onboarding/SelectPlanPage'
import type { Organization } from '@/types/database'

import { AcceptInvitePage } from './AcceptInvitePage'
import { AdminLoginPage } from '@/pages/admin/AdminLoginPage'
import { ConfirmEmailPage } from './ConfirmEmailPage'
import { ForgotPasswordPage } from './ForgotPasswordPage'
import { ResetPasswordPage } from './ResetPasswordPage'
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

  it('requires selecting a plan on SelectPlanPage before completing sign-up', async () => {
    const user = userEvent.setup()
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    const org = {
      id: 'org-1',
      name: 'Deccan Fleet Rentals',
      country_code: 'IN',
      default_currency: 'INR',
      time_zone: 'Asia/Kolkata',
      locale: 'en-IN',
      created_at: '2026-12-04T00:00:00Z',
      updated_at: '2026-12-04T00:00:00Z',
    } as Organization

    vi.spyOn(subscriptionApi, 'fetchAvailablePlans').mockResolvedValue([
      {
        id: 'plan-free',
        name: 'Starter',
        description: 'For getting started.',
        amount_minor: 0,
        currency: 'INR',
        billing_interval: 'month',
        trial_days: 0,
        badge_text: null,
        is_highlighted: false,
        features: ['Up to 5 vehicles'],
        limits: { max_vehicles: 5 },
        is_default: true,
        is_current: true,
      },
      {
        id: 'plan-growth',
        name: 'Growth',
        description: 'For active fleets.',
        amount_minor: 249900,
        currency: 'INR',
        billing_interval: 'month',
        trial_days: 14,
        badge_text: 'Most popular',
        is_highlighted: true,
        features: ['Up to 30 vehicles'],
        limits: { max_vehicles: 30 },
        is_default: false,
        is_current: false,
      },
    ])

    const selectFreeSpy = vi.spyOn(subscriptionApi, 'selectFreePlan').mockResolvedValue(undefined)
    const refreshSpy = vi.fn().mockResolvedValue(undefined)

    render(
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <AuthContext.Provider value={{ ...authValue, status: 'authenticated' }}>
            <WorkspaceContext.Provider
              value={{
                ...workspaceValue,
                status: 'ready',
                organization: org,
                role: 'owner',
                planSelected: false,
                refresh: refreshSpy,
              }}
            >
              <MemoryRouter initialEntries={[paths.selectPlan]}>
                <Routes>
                  <Route path={paths.selectPlan} element={<SelectPlanPage />} />
                  <Route path={paths.overview} element={<p>Workspace overview</p>} />
                </Routes>
              </MemoryRouter>
            </WorkspaceContext.Provider>
          </AuthContext.Provider>
        </ToastProvider>
      </QueryClientProvider>,
    )

    const submitButton = await screen.findByRole('button', { name: /Select a plan to continue/i })
    expect(submitButton).toBeDisabled()

    await user.click(await screen.findByRole('radio', { name: /Starter/i }))

    const confirmButton = screen.getByRole('button', { name: /Complete sign-up with Starter/i })
    expect(confirmButton).toBeEnabled()

    await user.click(confirmButton)

    expect(selectFreeSpy).toHaveBeenCalledWith('org-1', 'plan-free')
    expect(refreshSpy).toHaveBeenCalled()
    expect(await screen.findByText('Workspace overview')).toBeInTheDocument()
  })

  it('redirects expired owners to Billing and shows expired lock screen to staff', async () => {
    const { RequireOrganization } = await import('@/app/routes/guards')

    const ownerClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={ownerClient}>
        <AuthContext.Provider value={{ ...authValue, status: 'authenticated' }}>
          <WorkspaceContext.Provider
            value={{
              ...workspaceValue,
              status: 'ready',
              organization: { id: 'org-1', name: 'Expired Fleet' } as Organization,
              role: 'owner',
              planSelected: true,
              isSubscriptionExpired: true,
            }}
          >
            <MemoryRouter initialEntries={['/vehicles']}>
              <Routes>
                <Route element={<RequireOrganization />}>
                  <Route path={paths.vehicles} element={<p>Vehicles Screen</p>} />
                  <Route path={paths.billing} element={<p>Billing Renewal Screen</p>} />
                </Route>
              </Routes>
            </MemoryRouter>
          </WorkspaceContext.Provider>
        </AuthContext.Provider>
      </QueryClientProvider>,
    )

    expect(await screen.findByText('Billing Renewal Screen')).toBeInTheDocument()
    expect(screen.queryByText('Vehicles Screen')).not.toBeInTheDocument()

    const staffClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={staffClient}>
        <AuthContext.Provider value={{ ...authValue, status: 'authenticated' }}>
          <WorkspaceContext.Provider
            value={{
              ...workspaceValue,
              status: 'ready',
              organization: { id: 'org-1', name: 'Expired Fleet' } as Organization,
              role: 'staff',
              planSelected: true,
              isSubscriptionExpired: true,
            }}
          >
            <MemoryRouter initialEntries={['/vehicles']}>
              <Routes>
                <Route element={<RequireOrganization />}>
                  <Route path={paths.vehicles} element={<p>Staff Vehicles</p>} />
                </Route>
              </Routes>
            </MemoryRouter>
          </WorkspaceContext.Provider>
        </AuthContext.Provider>
      </QueryClientProvider>,
    )

    expect(await screen.findByText('Subscription expired')).toBeInTheDocument()
    expect(screen.queryByText('Staff Vehicles')).not.toBeInTheDocument()
  })

  it('persists confirmation email and auto-redirects ConfirmEmailPage when authenticated', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <AuthContext.Provider value={authValue}>
            <MemoryRouter
              initialEntries={[
                { pathname: paths.confirmEmail, state: { email: 'new@agency.example' } },
              ]}
            >
              <Routes>
                <Route path={paths.confirmEmail} element={<ConfirmEmailPage />} />
                <Route path={paths.overview} element={<p>Workspace overview</p>} />
              </Routes>
            </MemoryRouter>
          </AuthContext.Provider>
        </ToastProvider>
      </QueryClientProvider>,
    )

    expect(screen.getByText('new@agency.example')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Send the email again/i })).toBeInTheDocument()

    rerender(
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <AuthContext.Provider value={{ ...authValue, status: 'authenticated' }}>
            <MemoryRouter
              initialEntries={[
                { pathname: paths.confirmEmail, state: { email: 'new@agency.example' } },
              ]}
            >
              <Routes>
                <Route path={paths.confirmEmail} element={<ConfirmEmailPage />} />
                <Route path={paths.overview} element={<p>Workspace overview</p>} />
              </Routes>
            </MemoryRouter>
          </AuthContext.Provider>
        </ToastProvider>
      </QueryClientProvider>,
    )

    expect(await screen.findByText('Workspace overview')).toBeInTheDocument()
  })

  it('redirects cleanly from SelectPlanPage even when verify reports subscription already verified', async () => {
    const user = userEvent.setup()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const org = {
      id: 'org-1',
      name: 'Deccan Fleet Rentals',
      country_code: 'IN',
      default_currency: 'INR',
      time_zone: 'Asia/Kolkata',
      locale: 'en-IN',
      created_at: '2026-12-04T00:00:00Z',
      updated_at: '2026-12-04T00:00:00Z',
    } as Organization

    vi.spyOn(subscriptionApi, 'fetchAvailablePlans').mockResolvedValue([
      {
        id: 'plan-growth',
        name: 'Growth',
        description: 'For active fleets.',
        amount_minor: 249900,
        currency: 'INR',
        billing_interval: 'month',
        trial_days: 0,
        badge_text: null,
        is_highlighted: true,
        features: ['Up to 30 vehicles'],
        limits: { max_vehicles: 30 },
        is_default: false,
        is_current: false,
      },
    ])
    vi.spyOn(subscriptionApi, 'subscribeToPlan').mockResolvedValue({
      ok: true,
      state: 'checkout',
      keyId: 'rzp_test_key',
      subscriptionId: 'sub_123',
      planName: 'Growth',
      prefill: { email: 'owner@agency.example', name: 'Owner' },
    })
    const checkoutModule = await import('@/features/subscription/razorpay-checkout')
    vi.spyOn(checkoutModule, 'openRazorpayCheckout').mockResolvedValue({
      kind: 'paid',
      response: {
        razorpay_payment_id: 'pay_123',
        razorpay_subscription_id: 'sub_123',
        razorpay_signature: 'a'.repeat(64),
      },
    })
    vi.spyOn(subscriptionApi, 'verifyPayment').mockRejectedValue(
      new Error('That subscription has already been verified.'),
    )
    const refreshSpy = vi.fn().mockResolvedValue(undefined)

    render(
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <AuthContext.Provider value={{ ...authValue, status: 'authenticated' }}>
            <WorkspaceContext.Provider
              value={{
                ...workspaceValue,
                status: 'ready',
                organization: org,
                role: 'owner',
                planSelected: false,
                refresh: refreshSpy,
              }}
            >
              <MemoryRouter initialEntries={[paths.selectPlan]}>
                <Routes>
                  <Route path={paths.selectPlan} element={<SelectPlanPage />} />
                  <Route path={paths.overview} element={<p>Workspace overview</p>} />
                </Routes>
              </MemoryRouter>
            </WorkspaceContext.Provider>
          </AuthContext.Provider>
        </ToastProvider>
      </QueryClientProvider>,
    )

    await user.click(await screen.findByRole('radio', { name: /Growth/i }))
    await user.click(screen.getByRole('button', { name: /Pay & complete sign-up/i }))

    expect(refreshSpy).toHaveBeenCalled()
    expect(await screen.findByText('Workspace overview')).toBeInTheDocument()
  })

  it('uses full-screen mobile styling on CreateAgencyPage, ConfirmEmailPage, ForgotPasswordPage, and ResetPasswordPage', async () => {
    const user = userEvent.setup()

    const { container: agencyContainer, unmount: unmountAgency } = render(
      <AuthContext.Provider value={{ ...authValue, status: 'authenticated' }}>
        <WorkspaceContext.Provider value={workspaceValue}>
          <MemoryRouter initialEntries={[paths.createAgency]}>
            <CreateAgencyPage />
          </MemoryRouter>
        </WorkspaceContext.Provider>
      </AuthContext.Provider>,
    )
    expect(agencyContainer.firstChild).toHaveClass('bg-white', 'sm:bg-canvas')
    unmountAgency()

    const authApi = await import('@/features/auth/api')
    vi.spyOn(authApi, 'resendConfirmationEmail').mockResolvedValue(undefined)
    vi.spyOn(authApi, 'requestPasswordReset').mockResolvedValue(undefined)

    const { container: confirmContainer, unmount: unmountConfirm } = render(
      <ToastProvider>
        <AuthContext.Provider value={authValue}>
          <MemoryRouter
            initialEntries={[{ pathname: paths.confirmEmail, state: { email: 'owner@zkqy.in' } }]}
          >
            <ConfirmEmailPage />
          </MemoryRouter>
        </AuthContext.Provider>
      </ToastProvider>,
    )
    expect(confirmContainer.firstChild).toHaveClass('bg-white', 'sm:bg-canvas')
    const resendConfirmBtn = screen.getByRole('button', { name: 'Send the email again' })
    await user.click(resendConfirmBtn)
    expect(await screen.findByRole('button', { name: /Send again in \d+s/i })).toBeDisabled()
    unmountConfirm()

    const { container: forgotContainer, unmount: unmountForgot } = render(
      <ToastProvider>
        <AuthContext.Provider value={authValue}>
          <MemoryRouter initialEntries={[paths.forgotPassword]}>
            <ForgotPasswordPage />
          </MemoryRouter>
        </AuthContext.Provider>
      </ToastProvider>,
    )
    expect(forgotContainer.firstChild).toHaveClass('bg-white', 'sm:bg-canvas')
    await user.type(screen.getByLabelText(/Email/i), 'owner@zkqy.in')
    await user.click(screen.getByRole('button', { name: 'Send reset link' }))
    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Resend link in \d+s/i })).toBeDisabled()
    expect(screen.getByRole('link', { name: 'Create an agency account' })).toHaveAttribute(
      'href',
      paths.signUp,
    )
    expect(screen.getByRole('button', { name: 'Try a different email' })).toBeInTheDocument()
    unmountForgot()

    const { container: resetContainer } = render(
      <ToastProvider>
        <AuthContext.Provider value={authValue}>
          <MemoryRouter initialEntries={[paths.resetPassword]}>
            <ResetPasswordPage />
          </MemoryRouter>
        </AuthContext.Provider>
      </ToastProvider>,
    )
    expect(resetContainer.firstChild).toHaveClass('bg-white', 'sm:bg-canvas')
  })

  it('displays per-month equivalent pricing on yearly plans in SelectPlanPage', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    vi.spyOn(subscriptionApi, 'fetchAvailablePlans').mockResolvedValue([
      {
        id: 'basic-year',
        name: 'Basic (Yearly)',
        description: 'Essential fleet tracking.',
        amount_minor: 269100,
        currency: 'INR',
        billing_interval: 'year',
        trial_days: 7,
        badge_text: 'Save 25%',
        is_highlighted: false,
        features: ['Up to 10 vehicles'],
        limits: { max_vehicles: 10 },
        is_default: false,
        is_current: false,
      },
    ])

    render(
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <AuthContext.Provider value={{ ...authValue, status: 'authenticated' }}>
            <WorkspaceContext.Provider
              value={{
                ...workspaceValue,
                status: 'ready',
                organization: { id: 'org-1', name: 'Zkqy Fleet' } as Organization,
                role: 'owner',
                planSelected: false,
              }}
            >
              <MemoryRouter initialEntries={[paths.selectPlan]}>
                <SelectPlanPage />
              </MemoryRouter>
            </WorkspaceContext.Provider>
          </AuthContext.Provider>
        </ToastProvider>
      </QueryClientProvider>,
    )

    expect(await screen.findByText('Basic (Yearly)')).toBeInTheDocument()
    expect(screen.getByText('₹224.25')).toBeInTheDocument()
    expect(screen.getByText(/Billed ₹2,691 yearly per agency/i)).toBeInTheDocument()
  })

  it('skips ConfirmEmailPage and signs straight into onboarding when email verification is disabled', async () => {
    const authApi = await import('@/features/auth/api')
    const user = userEvent.setup()

    const signUpSpy = vi.spyOn(authApi, 'signUp').mockResolvedValue({
      hasSession: true,
      email: 'fast@agency.test',
    })

    render(
      <AuthContext.Provider value={authValue}>
        <MemoryRouter initialEntries={[paths.signUp]}>
          <Routes>
            <Route path={paths.signUp} element={<SignUpPage />} />
            <Route path={paths.createAgency} element={<p>Create Agency Step</p>} />
            <Route path={paths.confirmEmail} element={<p>Confirm Email Step</p>} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    )

    await user.type(screen.getByLabelText(/Your name/i), 'Samir Patel')
    await user.type(screen.getByLabelText(/Work email/i), 'fast@agency.test')
    await user.type(screen.getByLabelText(/^Password/i), 'StrongPass!1')
    await user.type(screen.getByLabelText(/Confirm password/i), 'StrongPass!1')
    await user.click(screen.getByRole('button', { name: 'Continue' }))

    expect(signUpSpy).toHaveBeenCalledOnce()
    expect(await screen.findByText('Create Agency Step')).toBeInTheDocument()
    expect(screen.queryByText('Confirm Email Step')).not.toBeInTheDocument()
  })

  it('requires only 8 characters on SignUpPage without uppercase, number, or symbol complexity rules', async () => {
    const authApi = await import('@/features/auth/api')
    const user = userEvent.setup()

    const signUpSpy = vi.spyOn(authApi, 'signUp').mockResolvedValue({
      hasSession: true,
      email: 'simple@agency.test',
    })

    render(
      <AuthContext.Provider value={authValue}>
        <MemoryRouter initialEntries={[paths.signUp]}>
          <Routes>
            <Route path={paths.signUp} element={<SignUpPage />} />
            <Route path={paths.createAgency} element={<p>Create Agency Step</p>} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    )

    expect(screen.getByText('At least 8 characters.')).toBeInTheDocument()
    expect(screen.queryByText(/uppercase|symbol/i)).not.toBeInTheDocument()

    await user.type(screen.getByLabelText(/Your name/i), 'Samir Patel')
    await user.type(screen.getByLabelText(/Work email/i), 'simple@agency.test')
    await user.type(screen.getByLabelText(/^Password/i), 'abcdefg')
    await user.type(screen.getByLabelText(/Confirm password/i), 'abcdefg')
    await user.click(screen.getByRole('button', { name: 'Continue' }))

    expect(await screen.findByText('Use at least 8 characters.')).toBeInTheDocument()
    expect(signUpSpy).not.toHaveBeenCalled()

    await user.clear(screen.getByLabelText(/^Password/i))
    await user.clear(screen.getByLabelText(/Confirm password/i))
    await user.type(screen.getByLabelText(/^Password/i), 'abcdefgh')
    await user.type(screen.getByLabelText(/Confirm password/i), 'abcdefgh')
    await user.click(screen.getByRole('button', { name: 'Continue' }))

    expect(signUpSpy).toHaveBeenCalledWith({
      fullName: 'Samir Patel',
      email: 'simple@agency.test',
      password: 'abcdefgh',
      confirmPassword: 'abcdefgh',
    })
    expect(await screen.findByText('Create Agency Step')).toBeInTheDocument()
  })

  it('lets an invited team member open their link, create a password, auto-log in, and join', async () => {
    const authApi = await import('@/features/auth/api')
    const teamApi = await import('@/features/team/api')
    const user = userEvent.setup()

    const token = 't'.repeat(32)
    window.history.replaceState(null, '', `${paths.acceptInvite}#token=${token}`)

    vi.spyOn(teamApi, 'previewInvitation').mockResolvedValue({
      organizationName: 'Muscat Rent A Car',
      role: 'staff',
      roleLabel: 'Staff',
      expiresAt: '2026-12-31T00:00:00Z',
      state: 'pending',
      invitedByName: 'Sara Bennani',
      emailMasked: 'a•••••@muscat.test',
    })
    const signupSpy = vi
      .spyOn(teamApi, 'acceptInvitationWithPassword')
      .mockResolvedValue({ email: 'ali@muscat.test' })
    const signInSpy = vi.spyOn(authApi, 'signIn').mockResolvedValue(undefined)
    const acceptSpy = vi.spyOn(teamApi, 'acceptInvitation').mockResolvedValue({
      organization_id: 'org-1',
      organization_name: 'Muscat Rent A Car',
      role: 'staff',
      outcome: 'joined',
    })

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <AuthContext.Provider value={authValue}>
          <MemoryRouter initialEntries={[paths.acceptInvite]}>
            <Routes>
              <Route path={paths.acceptInvite} element={<AcceptInvitePage />} />
              <Route path={paths.overview} element={<p>Agency Dashboard</p>} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    )

    expect(await screen.findByText('Muscat Rent A Car')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Set up your password')

    await user.type(screen.getByLabelText(/Your name/i), 'Ali Al-Harthy')
    await user.type(screen.getByLabelText(/Create password/i), 'MySecret123')
    await user.type(screen.getByLabelText(/Confirm password/i), 'MySecret123')
    await user.click(screen.getByRole('button', { name: /Create password & join/i }))

    expect(signupSpy).toHaveBeenCalledWith({
      token,
      fullName: 'Ali Al-Harthy',
      password: 'MySecret123',
    })
    expect(signInSpy).toHaveBeenCalledWith({
      email: 'ali@muscat.test',
      password: 'MySecret123',
    })
    expect(acceptSpy).toHaveBeenCalledWith(token)
    expect(await screen.findByText('Agency Dashboard')).toBeInTheDocument()
  })

  it('does not sign out cross-tab agency sessions arriving while /admin-login is open', async () => {
    const platformApi = await import('@/features/platform/api')
    vi.spyOn(platformApi, 'resolvePlatformOperator').mockResolvedValue(false)
    const finishSpy = vi.spyOn(platformApi, 'finishAdminSignIn').mockResolvedValue('agency')
    const signOutSpy = vi.fn().mockResolvedValue(undefined)

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <AuthContext.Provider value={{ ...authValue, signOut: signOutSpy }}>
          <MemoryRouter initialEntries={[paths.adminLogin]}>
            <Routes>
              <Route path={paths.adminLogin} element={<AdminLoginPage />} />
              <Route path={paths.overview} element={<p>Agency Dashboard</p>} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    )

    expect(screen.getByRole('heading', { name: /Platform administration/i })).toBeInTheDocument()

    // Simulate another tab signing into an agency account.
    rerender(
      <QueryClientProvider client={qc}>
        <AuthContext.Provider
          value={{
            ...authValue,
            status: 'authenticated',
            user: { id: 'agency-user-1' } as NonNullable<AuthContextValue['user']>,
            signOut: signOutSpy,
          }}
        >
          <MemoryRouter initialEntries={[paths.adminLogin]}>
            <Routes>
              <Route path={paths.adminLogin} element={<AdminLoginPage />} />
              <Route path={paths.overview} element={<p>Agency Dashboard</p>} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    )

    expect(await screen.findByText('Agency Dashboard')).toBeInTheDocument()
    expect(signOutSpy).not.toHaveBeenCalled()
    expect(finishSpy).not.toHaveBeenCalled()
  })

  it('rejects agency credentials and signs out only when submitted directly on /admin-login', async () => {
    const authApi = await import('@/features/auth/api')
    const platformApi = await import('@/features/platform/api')
    const user = userEvent.setup()

    vi.spyOn(authApi, 'signIn').mockResolvedValue(undefined)
    vi.spyOn(platformApi, 'resolvePlatformOperator').mockResolvedValue(false)
    vi.spyOn(platformApi, 'finishAdminSignIn').mockResolvedValue('agency')
    const signOutSpy = vi.fn().mockResolvedValue(undefined)

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <AuthContext.Provider value={{ ...authValue, signOut: signOutSpy }}>
          <MemoryRouter initialEntries={[paths.adminLogin]}>
            <Routes>
              <Route path={paths.adminLogin} element={<AdminLoginPage />} />
              <Route path={paths.overview} element={<p>Agency Dashboard</p>} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    )

    await user.type(screen.getByLabelText(/Email/i), 'agency@zkqy.in')
    await user.type(screen.getByLabelText(/^Password/i), 'AgencyPass123')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(
      await screen.findByText('Agency accounts sign in on the agency page.'),
    ).toBeInTheDocument()
    expect(signOutSpy).toHaveBeenCalledOnce()
    expect(screen.queryByText('Agency Dashboard')).not.toBeInTheDocument()
  })

  it('verifies a 6-digit OTP code on ConfirmEmailPage when OTP verification mode is active', async () => {
    const authApi = await import('@/features/auth/api')
    const user = userEvent.setup()

    const verifySpy = vi.spyOn(authApi, 'verifySignupEmailCode').mockResolvedValue(true)

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <AuthContext.Provider value={authValue}>
            <MemoryRouter
              initialEntries={[
                {
                  pathname: paths.confirmEmail,
                  state: { email: 'otp@agency.example', verificationMethod: 'otp' },
                },
              ]}
            >
              <Routes>
                <Route path={paths.confirmEmail} element={<ConfirmEmailPage />} />
                <Route path={paths.overview} element={<p>Workspace overview</p>} />
              </Routes>
            </MemoryRouter>
          </AuthContext.Provider>
        </ToastProvider>
      </QueryClientProvider>,
    )

    await user.type(screen.getByLabelText(/Verification code/i), '654321')
    await user.click(screen.getByRole('button', { name: /Verify email/i }))

    expect(verifySpy).toHaveBeenCalledWith('otp@agency.example', '654321')
    expect(await screen.findByText('Workspace overview')).toBeInTheDocument()
  })
})
