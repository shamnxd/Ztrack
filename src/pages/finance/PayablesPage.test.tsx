import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ToastProvider } from '@/components/ui'
import * as expenseQueries from '@/features/expenses/queries'
import * as financeQueries from '@/features/finance/queries'
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '@/features/workspace/workspace-context'
import type { ApBill, Organization, OrganizationMember } from '@/types/database'

import { PayablesPage } from './PayablesPage'

function renderPayables() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const value: WorkspaceContextValue = {
    status: 'ready',
    memberships: [],
    organization: {
      id: 'org-1',
      name: 'Test Agency',
      default_currency: 'OMR',
      locale: 'en-OM',
      time_zone: 'Asia/Muscat',
      country_code: 'OM',
    } as unknown as Organization,
    membership: { role: 'owner' } as unknown as OrganizationMember,
    role: 'owner',
    planSelected: true,
    planLimits: { accounts_payable: true, commission_pricing: true },
    error: null,
    switchOrganization: vi.fn(),
    refresh: () => Promise.resolve(),
  }

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ToastProvider>
          <WorkspaceContext.Provider value={value}>
            <PayablesPage />
          </WorkspaceContext.Provider>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('PayablesPage vehicle display', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('shows the linked vehicle plate number alongside the agreement reference', () => {
    const bill: ApBill = {
      id: 'bill-1',
      organization_id: 'org-1',
      rental_id: 'rental-1',
      vendor_id: null,
      driver_id: null,
      vehicle_id: 'veh-1',
      category_id: null,
      maintenance_record_id: null,
      toll_fine_id: null,
      payee_name: 'Booking Agent',
      bill_number: 'RNT-2026-00005-COM',
      description: 'Agent commission · RNT-2026-00005',
      currency: 'OMR',
      issued_on: '2026-12-15',
      due_on: '2026-12-16',
      total_minor: 2000,
      amount_paid_minor: 0,
      balance_due_minor: 2000,
      status: 'unpaid',
      notes: null,
      void_reason: null,
      voided_at: null,
      created_by: null,
      created_at: '2026-12-15T09:00:00Z',
      updated_at: '2026-12-15T09:00:00Z',
    }

    vi.spyOn(financeQueries, 'useApBills').mockReturnValue({
      data: [bill],
      isLoading: false,
      isError: false,
    } as unknown as ReturnType<typeof financeQueries.useApBills>)

    vi.spyOn(financeQueries, 'useApBillsPage').mockReturnValue({
      data: { rows: [bill], total: 1, page: 1, pageCount: 1, pageSize: 25 },
      isLoading: false,
      isError: false,
    } as unknown as ReturnType<typeof financeQueries.useApBillsPage>)

    vi.spyOn(expenseQueries, 'useVehicleOptions').mockReturnValue({
      data: [{ id: 'veh-1', make: 'Nissan', model: 'Sunny', registration_plate: '5444 TH' }],
    } as unknown as ReturnType<typeof expenseQueries.useVehicleOptions>)

    renderPayables()

    const plateLinks = screen.getAllByRole('link', { name: '5444 TH' })
    expect(plateLinks.length).toBeGreaterThan(0)
    expect(plateLinks[0]).toHaveAttribute('href', '/vehicles/veh-1')
    expect(screen.getAllByText(/Agent commission · RNT-2026-00005/).length).toBeGreaterThan(0)
  })
})
