import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ThemeToggle } from '@/components/layout/ThemeToggle'
import { AuthContext, type AuthContextValue } from '@/features/auth/auth-context'
import * as platformApi from '@/features/platform/api'
import * as supportApi from '@/features/support/api'
import { setThemePreference } from '@/lib/theme/theme'
import { MarketingHomePage } from '@/pages/marketing/MarketingHomePage'

import { AdminNotificationBell } from './AdminNotificationBell'

const authValue: AuthContextValue = {
  status: 'authenticated',
  session: null,
  user: { id: 'admin-1' } as AuthContextValue['user'],
  isRecoverySession: false,
  signOut: () => Promise.resolve(),
}

describe('ThemeToggle header control', () => {
  afterEach(() => {
    setThemePreference('light')
  })

  it('defaults to light mode and switches between Light and Dark in one button', async () => {
    const user = userEvent.setup()
    render(<ThemeToggle variant="header" />)

    const button = screen.getByRole('button', { name: /Theme: Light/i })
    expect(button).toHaveTextContent('Light')
    expect(document.documentElement.dataset.theme).toBe('light')

    await user.click(button)
    expect(screen.getByRole('button', { name: /Theme: Dark/i })).toHaveTextContent('Dark')
    expect(document.documentElement.dataset.theme).toBe('dark')

    await user.click(screen.getByRole('button', { name: /Theme: Dark/i }))
    expect(screen.getByRole('button', { name: /Theme: Light/i })).toHaveTextContent('Light')
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('forces light mode on public landing and restores panel dark preference on unmount', () => {
    setThemePreference('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')

    const { unmount } = render(
      <AuthContext.Provider value={{ ...authValue, status: 'unauthenticated', user: null }}>
        <MemoryRouter initialEntries={['/']}>
          <MarketingHomePage />
        </MemoryRouter>
      </AuthContext.Provider>,
    )

    expect(document.documentElement.dataset.theme).toBe('light')
    unmount()
    expect(document.documentElement.dataset.theme).toBe('dark')
  })
})

describe('AdminNotificationBell', () => {
  afterEach(() => {
    window.localStorage.clear()
    vi.restoreAllMocks()
  })

  it('shows unread counts for new demo requests and agency payments and opens details in a drawer', async () => {
    const user = userEvent.setup()

    vi.spyOn(platformApi, 'fetchPlatformDemoRequests').mockResolvedValue([
      {
        id: 'demo-1',
        full_name: 'Rohan Mehta',
        email: 'rohan@mehtarentals.in',
        phone: '+91 98200 11223',
        company_name: 'Mehta Fleet Rentals',
        fleet_size: '11-30',
        notes: null,
        status: 'new',
        created_at: '2026-12-01T18:30:00.000Z',
        updated_at: '2026-12-01T18:30:00.000Z',
      },
    ])

    vi.spyOn(platformApi, 'fetchPlatformPayments').mockResolvedValue([
      {
        id: 'pay-1',
        organization_id: 'org-1',
        organization_name: 'Deccan Mobility',
        plan_name: 'Growth',
        amount_minor: 199900,
        currency: 'INR',
        status: 'failed',
        razorpay_payment_id: 'pay_test_1',
        razorpay_subscription_id: 'sub_test_1',
        failure_reason: 'Insufficient balance',
        paid_at: null,
        created_at: '2026-12-01T18:40:00.000Z',
      },
    ])

    vi.spyOn(supportApi, 'fetchPlatformSupportTickets').mockResolvedValue([
      {
        id: 'ticket-1',
        ticket_number: 'SUP-00001',
        organization_id: 'org-1',
        organization_name: 'Deccan Mobility',
        subject: 'Need help with invoice',
        category: 'billing',
        priority: 'normal',
        status: 'open',
        created_by: 'user-1',
        creator_name: 'Amara',
        creator_email: 'amara@deccan.test',
        comment_count: 1,
        last_reply_at: '2026-12-01T18:45:00.000Z',
        last_reply_by_role: 'agency',
        has_unread: true,
        resolved_at: null,
        created_at: '2026-12-01T18:45:00.000Z',
      },
    ])

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    render(
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={authValue}>
          <MemoryRouter initialEntries={['/admin']}>
            <AdminNotificationBell />
          </MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    )

    const trigger = await screen.findByRole('button', { name: /Admin notifications, 3 unread/i })
    await user.click(trigger)

    expect(await screen.findByText('Rohan Mehta')).toBeInTheDocument()
    expect(screen.getByText('Mehta Fleet Rentals · 11-30 vehicles')).toBeInTheDocument()
    expect(screen.getAllByText('Deccan Mobility').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('Need help with invoice')).toBeInTheDocument()
    expect(screen.getByText('Failed')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Clear payments/i }))
    expect(screen.queryByText('Failed')).not.toBeInTheDocument()
    expect(screen.getByText('Rohan Mehta')).toBeInTheDocument()
  })
})
