import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { AuthContext, type AuthContextValue } from '@/features/auth/auth-context'
import * as platformNotifications from '@/features/platform/admin-notifications'
import * as supportWatcher from '@/features/support/useSupportAlertWatcher'

import { AdminSidebar } from './AdminSidebar'

const authValue: AuthContextValue = {
  status: 'authenticated',
  session: null,
  user: {
    id: 'admin-1',
    email: 'founder@ztrack.io',
    user_metadata: { full_name: 'Founder Admin' },
  } as unknown as AuthContextValue['user'],
  isRecoverySession: false,
  signOut: () => Promise.resolve(),
}

function renderSidebar(initialEntry = '/admin/finance') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={authValue}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <AdminSidebar isCollapsed={false} />
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

describe('AdminSidebar', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('shows Temporary demos link and Finance sublinks in the admin sidebar', async () => {
    const user = userEvent.setup()
    vi.spyOn(platformNotifications, 'useAdminNotifications').mockReturnValue({
      demoRequests: [],
      payments: [],
      supportTickets: [],
      demoCount: 2,
      paymentCount: 3,
      supportCount: 0,
      totalCount: 5,
      isLoading: false,
      isError: false,
      acknowledgePayment: () => undefined,
      acknowledgeAllPayments: () => undefined,
      refetch: () => Promise.resolve(),
    })
    vi.spyOn(supportWatcher, 'usePlatformSupportAlert').mockReturnValue(0)

    renderSidebar()

    expect(screen.getByRole('link', { name: /Temporary demos/i })).toHaveAttribute(
      'href',
      '/admin/temp-demos',
    )

    // Finance sublinks are listed under Finance.
    expect(screen.getByRole('link', { name: /Cash, bank & partners/i })).toHaveAttribute(
      'href',
      '/admin/finance',
    )
    expect(screen.getByRole('link', { name: /Transactions/i })).toHaveAttribute(
      'href',
      '/admin/finance/transactions',
    )
    expect(screen.getByRole('link', { name: /Payables & receivables/i })).toHaveAttribute(
      'href',
      '/admin/finance/payables',
    )
    expect(screen.getByRole('link', { name: /Subscriptions & refunds/i })).toHaveAttribute(
      'href',
      '/admin/payments',
    )
    expect(screen.getByRole('link', { name: /Accounting reports/i })).toHaveAttribute(
      'href',
      '/admin/finance/reports',
    )
    expect(screen.getByRole('link', { name: /Chart of accounts/i })).toHaveAttribute(
      'href',
      '/admin/finance/accounts',
    )

    // Collapsing Finance hides sublinks and clicking again restores them.
    const financeToggle = screen.getByRole('button', { name: /Finance/i })
    await user.click(financeToggle)
    expect(screen.queryByRole('link', { name: /Chart of accounts/i })).not.toBeInTheDocument()
    await user.click(financeToggle)
    expect(screen.getByRole('link', { name: /Chart of accounts/i })).toBeInTheDocument()
  })
})
