import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import * as financeQueries from '@/features/finance/queries'
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '@/features/workspace/workspace-context'
import type { ApBill, ExpenseLedgerEntry, Organization, OrganizationMember } from '@/types/database'

import * as expenseQueries from '../queries'
import { RentalCostPanel } from './RentalCostPanel'

function renderCostPanel(props: Partial<React.ComponentProps<typeof RentalCostPanel>> = {}) {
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
    planLimits: { accounts_payable: true, commission_pricing: true, expenses: true },
    error: null,
    switchOrganization: vi.fn(),
    refresh: () => Promise.resolve(),
  }

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <WorkspaceContext.Provider value={value}>
          <RentalCostPanel
            rentalId="rental-1"
            locale="en-OM"
            canRecord
            currency="OMR"
            commissionAmountMinor={3000}
            commissionPayeeName="Booking Agent"
            hasPayables
            {...props}
          />
        </WorkspaceContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('RentalCostPanel', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('highlights pending agent commission balance in Payables when additional commission has not yet been paid out', () => {
    const expense: ExpenseLedgerEntry = {
      id: 'exp-1',
      organization_id: 'org-1',
      incurred_on: '2026-12-15',
      description: 'Booking Agent: Agent commission · RNT-2026-00009',
      amount_minor: 2000,
      tax_amount_minor: 0,
      net_amount_minor: 2000,
      tax_rate_bps: null,
      tax_label: null,
      currency: 'OMR',
      status: 'recorded',
      source: 'manual',
      allocation: 'rental',
      payment_method: 'cash',
      reference: 'RNT-2026-00009-COM',
      notes: null,
      odometer: null,
      category_id: 'cat-com',
      category_name: 'Agent commission',
      category_system_key: 'commission',
      category_archived: false,
      vendor_id: null,
      vendor_name: null,
      vendor_archived: false,
      effective_vehicle_id: 'veh-1',
      vehicle_plate: '8469',
      vehicle_make: 'Toyota',
      vehicle_model: 'Corolla',
      vehicle_archived: false,
      rental_id: 'rental-1',
      rental_reference: 'RNT-2026-00009',
      attachment_count: 0,
      voided_at: null,
      void_reason: null,
      created_by: null,
      created_at: '2026-12-15T09:00:00Z',
      updated_by: null,
      updated_at: '2026-12-15T09:00:00Z',
      ap_bill_payment_id: 'pay-1',
      maintenance_record_id: null,
      toll_fine_id: null,
    }

    const bill: ApBill = {
      id: 'bill-1',
      organization_id: 'org-1',
      rental_id: 'rental-1',
      vendor_id: null,
      driver_id: null,
      vehicle_id: 'veh-1',
      category_id: 'cat-com',
      maintenance_record_id: null,
      toll_fine_id: null,
      payee_name: 'Booking Agent',
      bill_number: 'RNT-2026-00009-COM',
      description: 'Agent commission · RNT-2026-00009',
      currency: 'OMR',
      issued_on: '2026-12-15',
      due_on: '2026-12-17',
      total_minor: 3000,
      amount_paid_minor: 2000,
      balance_due_minor: 1000,
      status: 'partially_paid',
      notes: null,
      void_reason: null,
      voided_at: null,
      created_by: null,
      created_at: '2026-12-15T09:00:00Z',
      updated_at: '2026-12-15T09:00:00Z',
    }

    vi.spyOn(expenseQueries, 'useRentalExpenseSummary').mockReturnValue({
      data: [{ currency: 'OMR', total_minor: 2000, expense_count: 1 }],
      isPending: false,
    } as unknown as ReturnType<typeof expenseQueries.useRentalExpenseSummary>)

    vi.spyOn(expenseQueries, 'useExpenseList').mockReturnValue({
      data: { rows: [expense], total: 1, page: 1, pageSize: 20, pageCount: 1 },
      isPending: false,
    } as unknown as ReturnType<typeof expenseQueries.useExpenseList>)

    vi.spyOn(financeQueries, 'useApBills').mockReturnValue({
      data: [bill],
      isLoading: false,
    } as unknown as ReturnType<typeof financeQueries.useApBills>)

    renderCostPanel()

    expect(screen.getByText(/Pending agent commission \(Booking Agent\)/i)).toBeTruthy()
    expect(screen.getByText('OMR 1.000')).toBeTruthy()
    expect(screen.getByRole('link', { name: /Pay in Payables/i })).toBeTruthy()
  })
})
