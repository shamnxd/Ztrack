import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { ToastProvider } from '@/components/ui'
import * as platformApi from '@/features/platform/api'
import * as platformQueries from '@/features/platform/queries'
import { AdminPlansPage } from '@/pages/admin/AdminPlansPage'

describe('AdminPlansPage feature toggles', () => {
  it('lets platform admins enable and disable modules and capabilities when creating a plan', async () => {
    const user = userEvent.setup()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    vi.spyOn(platformQueries, 'usePlatformPlans').mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof platformQueries.usePlatformPlans>)

    const createSpy = vi.spyOn(platformApi, 'createPlatformPlan').mockResolvedValue(undefined)

    render(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <AdminPlansPage />
        </ToastProvider>
      </QueryClientProvider>,
    )

    await user.click(screen.getByRole('button', { name: /New plan/i }))

    await user.type(screen.getByPlaceholderText('Growth'), 'Desk Basic')
    await user.type(screen.getByPlaceholderText('2499'), '999')
    await user.type(screen.getByLabelText(/Max active drivers/i), '3')

    // Disable GPS tracking, Driver management, and Vehicle financing on this plan
    await user.click(screen.getByLabelText(/GPS tracking/i))
    await user.click(screen.getByLabelText(/Vehicle financing/i))

    await user.click(screen.getByRole('button', { name: /Create plan/i }))

    expect(createSpy).toHaveBeenCalledTimes(1)
    const payload = createSpy.mock.calls[0]?.[0]
    expect(payload?.name).toBe('Desk Basic')
    expect(payload?.amountMinor).toBe(99900)
    expect(payload?.limits).toEqual({
      max_drivers: 3,
      calendar: true,
      drivers: true,
      maintenance: true,
      compliance: true,
      tolls_and_fines: true,
      accounts_receivable: true,
      accounts_payable: true,
      invoices: true,
      security_deposits: true,
      expenses: true,
      financing: false,
      gps_tracking: false,
      reports: true,
      pdf_contracts: true,
      csv_exports: true,
      custom_branding: true,
      support: true,
    })
  })
})
