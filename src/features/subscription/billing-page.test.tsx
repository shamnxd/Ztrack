import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ToastProvider } from '@/components/ui'
import { AppError } from '@/lib/supabase/errors'
import { BillingPage } from '@/pages/billing/BillingPage'
import type { AgencyPaymentRow, AgencyPlanOverviewRow, AgencyPlanRow } from '@/types/database'

import {
  cancelSubscription,
  dismissPendingCheckout,
  fetchAvailablePlans,
  fetchPaymentHistory,
  fetchPlanOverview,
  subscribeToPlan,
  syncSubscriptionPayments,
  verifyPayment,
} from './api'
import { openRazorpayCheckout } from './razorpay-checkout'

vi.mock('@/features/workspace/workspace-context', () => ({
  useOrganization: () => ({ id: 'org-1', default_currency: 'INR', time_zone: 'UTC', locale: 'en' }),
  useWorkspace: () => ({ refresh: () => Promise.resolve() }),
}))

const overview: AgencyPlanOverviewRow = {
  plan_id: 'free',
  plan_name: 'Free',
  plan_description: null,
  amount_minor: 0,
  currency: 'INR',
  billing_interval: 'month',
  trial_days: 0,
  features: ['Rentals & contracts'],
  limits: { max_vehicles: 5, max_team_members: 2 },
  vehicle_count: 2,
  member_count: 1,
  status: 'active',
  provider: 'free',
  current_period_end: null,
  pending_plan_id: null,
  pending_plan_name: null,
  pending_razorpay_subscription_id: null,
  company_name: 'Ztrack Ltd',
  support_email: 'help@ztrack.test',
}

const plans: AgencyPlanRow[] = [
  {
    id: 'free',
    name: 'Free',
    description: null,
    amount_minor: 0,
    currency: 'INR',
    billing_interval: 'month',
    trial_days: 0,
    badge_text: null,
    is_highlighted: false,
    features: ['Rentals & contracts'],
    limits: { max_vehicles: 5, max_team_members: 2 },
    is_default: true,
    is_current: true,
  },
  {
    id: 'growth',
    name: 'Growth',
    description: 'For a growing fleet',
    amount_minor: 99900,
    currency: 'INR',
    billing_interval: 'month',
    trial_days: 0,
    badge_text: 'Most popular',
    is_highlighted: true,
    features: ['Up to 30 vehicles', 'Conflict lock calendar'],
    limits: { max_vehicles: 30, max_team_members: 10 },
    is_default: false,
    is_current: false,
  },
]

const payments: AgencyPaymentRow[] = []

vi.mock('./api', () => ({
  fetchPlanOverview: vi.fn(() => Promise.resolve(overview)),
  fetchAvailablePlans: vi.fn(() => Promise.resolve(plans)),
  fetchPaymentHistory: vi.fn(() => Promise.resolve(payments)),
  subscribeToPlan: vi.fn(),
  syncSubscriptionPayments: vi.fn(() => Promise.resolve({ ok: true, synced: 0 })),
  verifyPayment: vi.fn(() => Promise.resolve()),
  cancelSubscription: vi.fn(() => Promise.resolve({ ok: true, state: 'cancel_scheduled' })),
  dismissPendingCheckout: vi.fn(() => Promise.resolve()),
}))

vi.mock('./razorpay-checkout', () => ({
  openRazorpayCheckout: vi.fn(),
}))

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter>
          <BillingPage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  )
}

describe('BillingPage', () => {
  beforeEach(() => {
    vi.mocked(fetchPlanOverview).mockResolvedValue(overview)
    vi.mocked(fetchAvailablePlans).mockResolvedValue(plans)
    vi.mocked(fetchPaymentHistory).mockResolvedValue(payments)
    vi.mocked(syncSubscriptionPayments).mockClear()
    vi.mocked(subscribeToPlan).mockReset()
    vi.mocked(verifyPayment).mockClear()
    vi.mocked(cancelSubscription).mockClear()
    vi.mocked(dismissPendingCheckout).mockClear()
    vi.mocked(openRazorpayCheckout).mockReset()
  })

  it('shows the current plan and the plans to choose, with no setup options', async () => {
    renderPage()

    expect(await screen.findByText('Your plan')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Buy' })).toBeInTheDocument()
    expect(screen.getByText('For a growing fleet')).toBeInTheDocument()
    expect(screen.getByText('help@ztrack.test')).toBeInTheDocument()
    expect(screen.queryByText(/stripe/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/configure|secret|api key/i)).not.toBeInTheDocument()
  })

  it('opens Razorpay Checkout for a paid plan and verifies the payment', async () => {
    vi.mocked(subscribeToPlan).mockResolvedValue({
      ok: true,
      state: 'checkout',
      keyId: 'rzp_test_abc',
      subscriptionId: 'sub_1',
      planName: 'Growth',
      prefill: { email: 'owner@agency.test', name: 'Owner' },
    })
    vi.mocked(openRazorpayCheckout).mockResolvedValue({
      kind: 'paid',
      response: {
        razorpay_payment_id: 'pay_1',
        razorpay_subscription_id: 'sub_1',
        razorpay_signature: 'a'.repeat(64),
      },
    })

    renderPage()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Buy' }))

    await waitFor(() =>
      expect(verifyPayment).toHaveBeenCalledWith({
        organizationId: 'org-1',
        paymentId: 'pay_1',
        subscriptionId: 'sub_1',
        signature: 'a'.repeat(64),
      }),
    )
    expect(subscribeToPlan).toHaveBeenCalledWith('org-1', 'growth')
    expect(vi.mocked(openRazorpayCheckout).mock.calls[0]?.[0]).toMatchObject({
      keyId: 'rzp_test_abc',
      subscriptionId: 'sub_1',
      businessName: 'Ztrack Ltd',
    })
  })

  it('does not verify anything when Checkout is closed', async () => {
    vi.mocked(subscribeToPlan).mockResolvedValue({
      ok: true,
      state: 'checkout',
      keyId: 'rzp_test_abc',
      subscriptionId: 'sub_1',
      planName: 'Growth',
      prefill: { email: null, name: null },
    })
    vi.mocked(openRazorpayCheckout).mockResolvedValue({ kind: 'dismissed' })

    renderPage()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Buy' }))

    await waitFor(() => expect(openRazorpayCheckout).toHaveBeenCalled())
    expect(verifyPayment).not.toHaveBeenCalled()
  })

  it('shows the server refusal when paid plans are not available', async () => {
    vi.mocked(subscribeToPlan).mockRejectedValue(
      new AppError('configuration', 'Paid plans are not available yet.'),
    )

    renderPage()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Buy' }))

    expect(await screen.findByText('Paid plans are not available yet.')).toBeInTheDocument()
    expect(openRazorpayCheckout).not.toHaveBeenCalled()
  })

  it('shows plan limits, usage, and trial CTA when trial days are configured', async () => {
    const trialPlans: AgencyPlanRow[] = [
      plans[0]!,
      { ...plans[1]!, trial_days: 14, name: 'Pro Fleet' },
    ]
    const apiModule = await import('./api')
    vi.mocked(apiModule.fetchAvailablePlans).mockResolvedValueOnce(trialPlans)

    renderPage()

    expect(await screen.findByText('Pro Fleet')).toBeInTheDocument()
    expect(screen.getByText('14-day trial')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Start 14-day trial' })).toBeInTheDocument()
    expect(screen.getByText('2 of 5')).toBeInTheDocument()
  })

  it('groups paid plans behind the Monthly and Annual toggle like the pricing page', async () => {
    const mixedPlans: AgencyPlanRow[] = [
      plans[0]!,
      {
        ...plans[1]!,
        id: 'basic-month',
        name: 'Basic',
        amount_minor: 29900,
        is_highlighted: false,
      },
      {
        ...plans[1]!,
        id: 'basic-year',
        name: 'Basic (Yearly)',
        amount_minor: 269100,
        billing_interval: 'year',
        badge_text: 'Save 25%',
        is_highlighted: false,
      },
    ]
    const apiModule = await import('./api')
    vi.mocked(apiModule.fetchAvailablePlans).mockResolvedValueOnce(mixedPlans)

    renderPage()

    // Annual is active by default when yearly plans exist, showing per-month equivalent.
    expect(await screen.findByText('Basic (Yearly)')).toBeInTheDocument()
    expect(screen.getByText('₹224.25')).toBeInTheDocument()
    expect(screen.queryByText('Basic')).not.toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Monthly' }))

    expect(screen.getByText('Basic')).toBeInTheDocument()
    expect(screen.getByText('₹299')).toBeInTheDocument()
    expect(screen.queryByText('Basic (Yearly)')).not.toBeInTheDocument()
  })

  it('shows an expired alert and stops claiming the old paid plan is current when canceled or unpaid', async () => {
    vi.mocked(fetchPlanOverview).mockResolvedValue({
      ...overview,
      plan_id: 'growth',
      plan_name: 'Growth',
      amount_minor: 99900,
      status: 'canceled',
      provider: 'manual',
      current_period_end: '2026-12-14T17:25:49Z',
    })

    renderPage()

    expect(await screen.findByText('Your subscription has expired')).toBeInTheDocument()
    expect(
      screen.getByText(
        /Workspace access is paused until you renew or choose an active plan below/i,
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText(/expires Dec 14, 2026/i)).not.toBeInTheDocument()
  })

  it('lets an owner cancel Razorpay auto-renewal at period end and dismiss pending checkout', async () => {
    vi.mocked(fetchPlanOverview).mockResolvedValue({
      ...overview,
      plan_id: 'growth',
      plan_name: 'Growth',
      amount_minor: 99900,
      status: 'active',
      provider: 'razorpay',
      current_period_end: '2026-12-31T00:00:00Z',
      pending_plan_id: 'pro',
      pending_plan_name: 'Pro',
      pending_razorpay_subscription_id: 'sub_pending_1',
      cancel_at_period_end: false,
      trial_used: true,
    })

    renderPage()
    const user = userEvent.setup()

    expect(await screen.findByRole('button', { name: 'Cancel auto-renewal' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    await waitFor(() => expect(dismissPendingCheckout).toHaveBeenCalledWith('org-1'))

    await user.click(screen.getByRole('button', { name: 'Cancel auto-renewal' }))
    const dialogButtons = await screen.findAllByRole('button', { name: 'Cancel auto-renewal' })
    await user.click(dialogButtons[dialogButtons.length - 1]!)
    await waitFor(() => expect(cancelSubscription).toHaveBeenCalledWith('org-1'))
  })

  it('hides trial CTA once used and warns before switching to a lower-quota plan', async () => {
    vi.mocked(fetchPlanOverview).mockResolvedValue({
      ...overview,
      plan_id: 'free',
      plan_name: 'Free',
      vehicle_count: 10,
      trial_used: true,
      limits: { max_vehicles: 50, max_team_members: 10, maintenance: true },
    })
    vi.mocked(fetchAvailablePlans).mockResolvedValue([
      plans[0]!,
      {
        ...plans[1]!,
        id: 'starter',
        name: 'Starter',
        trial_days: 14,
        limits: { max_vehicles: 5, max_team_members: 2, maintenance: false },
      },
    ])
    vi.mocked(subscribeToPlan).mockResolvedValueOnce({ ok: true, state: 'switched' })

    renderPage()
    const user = userEvent.setup()

    // Trial already used -> Buy instead of Start 14-day trial.
    expect(await screen.findByRole('button', { name: 'Buy' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /trial/i })).not.toBeInTheDocument()

    // Selecting Starter with 10 vehicles and maintenance enabled opens a downgrade warning first.
    await user.click(screen.getByRole('button', { name: 'Buy' }))
    expect(await screen.findByText('Switch to Starter?')).toBeInTheDocument()
    expect(screen.getByText(/10 active vehicles, above Starter’s limit of 5/i)).toBeInTheDocument()
    expect(screen.getByText(/Removes access to: Maintenance & service/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Continue to payment' }))
    await waitFor(() => expect(subscribeToPlan).toHaveBeenCalledWith('org-1', 'starter'))
  })

  it('reconciles overdue Razorpay trial or active subscriptions even when prior payments exist', async () => {
    vi.mocked(fetchPlanOverview).mockResolvedValue({
      ...overview,
      plan_id: 'growth',
      plan_name: 'Growth',
      amount_minor: 99900,
      status: 'trialing',
      provider: 'razorpay',
      current_period_end: '2026-12-01T00:00:00Z',
      trial_used: true,
    })
    vi.mocked(fetchPaymentHistory).mockResolvedValue([
      {
        id: 'pay-row-1',
        plan_name: 'Growth',
        amount_minor: 500,
        currency: 'INR',
        status: 'authorized',
        razorpay_payment_id: 'pay_auth_1',
        paid_at: null,
        created_at: '2026-11-24T00:00:00Z',
        failure_reason: null,
      },
    ])
    vi.mocked(syncSubscriptionPayments).mockResolvedValueOnce({
      ok: true,
      synced: 1,
      updated: true,
    })

    renderPage()

    await waitFor(() => expect(syncSubscriptionPayments).toHaveBeenCalledWith('org-1'))
  })

  it('hides stale pending checkout banner when canceled and clears pending checkout on modal dismiss', async () => {
    vi.mocked(fetchPlanOverview).mockResolvedValue({
      ...overview,
      plan_id: 'starter',
      plan_name: 'Starter',
      amount_minor: 29900,
      status: 'canceled',
      provider: 'razorpay',
      current_period_end: '2026-12-14T00:00:00Z',
      pending_plan_id: 'growth',
      pending_plan_name: 'Growth',
      pending_razorpay_subscription_id: 'sub_stale_1',
    })
    vi.mocked(fetchAvailablePlans).mockResolvedValue(plans)
    vi.mocked(subscribeToPlan).mockResolvedValueOnce({
      ok: true,
      state: 'checkout',
      subscriptionId: 'sub_new_1',
      keyId: 'rzp_test_1',
      planName: 'Growth',
      prefill: { email: null, name: null },
    })
    vi.mocked(openRazorpayCheckout).mockResolvedValueOnce({ kind: 'dismissed' })

    renderPage()
    const user = userEvent.setup()

    expect(await screen.findByText('Your subscription has expired')).toBeInTheDocument()
    expect(screen.queryByText(/Waiting for payment for Growth/i)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Buy' }))
    await waitFor(() => expect(dismissPendingCheckout).toHaveBeenCalledWith('org-1'))
  })

  it('normalizes missing spaces in plan feature copy and resolves vehicle quota from current plan row', async () => {
    vi.mocked(fetchPlanOverview).mockResolvedValue({
      ...overview,
      plan_id: 'starter',
      plan_name: 'Starter',
      limits: {},
      vehicle_count: 2,
    })
    vi.mocked(fetchAvailablePlans).mockResolvedValue([
      {
        ...plans[0]!,
        id: 'starter',
        name: 'Starter',
        features: ['Up to 5vehicles', 'Basic reports'],
        limits: { max_vehicles: 2, max_team_members: 2 },
        is_current: true,
      },
      plans[1]!,
    ])

    renderPage()

    expect(await screen.findByText('Up to 5 vehicles')).toBeInTheDocument()
    expect(screen.getByText('2 of 2')).toBeInTheDocument()
  })
})
