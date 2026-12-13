import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ToastProvider } from '@/components/ui'
import * as customerQueries from '@/features/customers/queries'
import * as receiptHooks from '@/features/finance/receipts'
import * as rentalQueries from '@/features/rentals/queries'
import * as orgLogoHooks from '@/features/workspace/useOrganizationLogo'
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '@/features/workspace/workspace-context'
import type {
  CustomerDirectoryEntry,
  Organization,
  OrganizationMember,
  RentalBoardEntry,
} from '@/types/database'

import { ReceiptNewPage } from './ReceiptNewPage'
import { ReceiptsPage } from './ReceiptsPage'

function makeCustomer(overrides: Partial<CustomerDirectoryEntry> = {}): CustomerDirectoryEntry {
  return {
    customer_id: 'cust-1',
    organization_id: 'org-1',
    customer_type: 'individual',
    display_name: 'Nabil Al Harthi',
    name_ar: null,
    email: 'nabil@example.com',
    phone: '+96890000001',
    city: 'Muscat',
    country_code: 'OM',
    is_blacklisted: false,
    archived_at: null,
    rental_count: 1,
    active_rental_count: 1,
    ...overrides,
  } as unknown as CustomerDirectoryEntry
}

function makeRental(overrides: Partial<RentalBoardEntry> = {}): RentalBoardEntry {
  return {
    id: 'rental-1',
    organization_id: 'org-1',
    reference: 'RNT-2026-00010',
    status: 'draft',
    starts_at: '2026-12-10T09:00:00Z',
    ends_at: '2026-12-14T09:00:00Z',
    pickup_location: 'Muscat',
    return_location: null,
    currency: 'OMR',
    total_minor: 50000,
    amount_paid_minor: 0,
    balance_due_minor: 50000,
    deposit_minor: 100000,
    deposit_held_minor: 0,
    payment_status: 'unpaid',
    picked_up_at: null,
    returned_at: null,
    extension_count: 0,
    created_at: '2026-12-10T08:00:00Z',
    vehicle_id: 'veh-1',
    vehicle_make: 'Toyota',
    vehicle_model: 'Camry',
    vehicle_model_year: 2025,
    vehicle_plate: 'OM-1234',
    customer_id: 'cust-1',
    customer_name: 'Nabil Al Harthi',
    customer_name_ar: null,
    customer_type: 'individual',
    primary_driver_id: 'cust-1',
    primary_driver_name: 'Nabil Al Harthi',
    renter_is_not_driver: false,
    driver_count: 1,
    is_overdue: false,
    contract_version: null,
    contract_status: null,
    contract_pdf_path: null,
    contract_signed_at: null,
    ...overrides,
  } as unknown as RentalBoardEntry
}

function renderWithApp(ui: ReactElement, initialEntries: string[] = ['/receipts/new']) {
  const organization = {
    id: 'org-1',
    slug: 'demo-org',
    name: 'Muscat Fleet',
    name_ar: null,
    legal_name: null,
    commercial_registration_no: null,
    tax_identifier: null,
    email: 'desk@muscatfleet.om',
    phone: '+96890000000',
    website: null,
    address_line1: null,
    address_line2: null,
    address_ar: null,
    city: 'Muscat',
    country_code: 'OM',
    default_currency: 'INR',
    time_zone: 'Asia/Muscat',
    locale: 'en',
    logo_path: null,
  } as unknown as Organization
  const membership = {
    id: 'mem-1',
    organization_id: 'org-1',
    user_id: 'user-1',
    role: 'owner',
    invited_by: null,
    joined_at: '2026-01-01T00:00:00Z',
  } as unknown as OrganizationMember
  const value: WorkspaceContextValue = {
    status: 'ready',
    memberships: [{ organization, membership }],
    organization,
    membership,
    role: 'owner',
    error: null,
    switchOrganization: vi.fn(),
    refresh: vi.fn(),
  }

  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })

  return render(
    <QueryClientProvider client={client}>
      <WorkspaceContext.Provider value={value}>
        <ToastProvider>
          <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
        </ToastProvider>
      </WorkspaceContext.Provider>
    </QueryClientProvider>,
  )
}

describe('ReceiptNewPage rental & contract interconnection', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('loads all non-cancelled rentals (including draft & completed without issued contract) and auto-links customer & currency', async () => {
    const draftRental = makeRental({
      id: 'rental-draft',
      reference: 'RNT-2026-00010',
      status: 'draft',
      currency: 'OMR',
      balance_due_minor: 50000,
    })
    const completedRental = makeRental({
      id: 'rental-done',
      reference: 'RNT-2026-00005',
      status: 'completed',
      currency: 'INR',
      balance_due_minor: 150000,
    })

    const rentalListCalls: Array<unknown> = []
    vi.spyOn(customerQueries, 'useCustomerList').mockReturnValue({
      data: { rows: [makeCustomer()], total: 1, page: 1, pageCount: 1, pageSize: 200 },
      isLoading: false,
    } as unknown as ReturnType<typeof customerQueries.useCustomerList>)

    vi.spyOn(rentalQueries, 'useRentalList').mockImplementation((query) => {
      rentalListCalls.push(query)
      return {
        data: {
          rows: [draftRental, completedRental],
          total: 2,
          page: 1,
          pageCount: 1,
          pageSize: 100,
        },
        isLoading: false,
        isPlaceholderData: false,
      } as unknown as ReturnType<typeof rentalQueries.useRentalList>
    })

    vi.spyOn(rentalQueries, 'useRentalContracts').mockReturnValue({
      data: [],
      isLoading: false,
    } as unknown as ReturnType<typeof rentalQueries.useRentalContracts>)

    const recordPaymentMutate = vi.fn().mockResolvedValue({
      id: 'pay-1',
      receipt_number: 'RCP-0012',
      amount_minor: 50000,
      currency: 'OMR',
    })
    vi.spyOn(rentalQueries, 'useRecordPayment').mockReturnValue({
      mutateAsync: recordPaymentMutate,
      isPending: false,
    } as unknown as ReturnType<typeof rentalQueries.useRecordPayment>)

    const createReceiptMutate = vi.fn()
    vi.spyOn(receiptHooks, 'useCreatePaymentReceipt').mockReturnValue({
      mutateAsync: createReceiptMutate,
      isPending: false,
    } as unknown as ReturnType<typeof receiptHooks.useCreatePaymentReceipt>)

    renderWithApp(<ReceiptNewPage />)

    // Must request status: 'all' so completed and draft rentals are selectable.
    expect(rentalListCalls.some((q) => (q as { status?: string }).status === 'all')).toBe(true)

    const rentalSelect = screen.getByLabelText<HTMLSelectElement>(/Rental \/ contract/i)
    expect(rentalSelect.innerHTML).toContain('RNT-2026-00010')
    expect(rentalSelect.innerHTML).toContain('RNT-2026-00005')
    expect(rentalSelect.innerHTML).toContain('Draft')
    expect(rentalSelect.innerHTML).toContain('Completed')

    // Pick draft rental directly without choosing customer first.
    fireEvent.change(rentalSelect, { target: { value: 'rental-draft' } })

    const customerSelect = screen.getByLabelText<HTMLSelectElement>('Customer')
    expect(customerSelect.value).toBe('cust-1')
    expect(screen.getByText('Contract not issued yet')).toBeInTheDocument()
    expect(screen.getByText(/Amount \(OMR\)/i)).toBeInTheDocument()

    // Submit form -> goes through canonical rental payment RPC, not standalone receipt.
    fireEvent.click(screen.getByRole('button', { name: 'Save receipt' }))

    await waitFor(() => {
      expect(recordPaymentMutate).toHaveBeenCalledWith(
        expect.objectContaining({
          amountMinor: 50000,
          direction: 'inbound',
          purpose: 'rental_charge',
          method: 'cash',
        }),
      )
    })
    expect(createReceiptMutate).not.toHaveBeenCalled()
  })

  it('auto-selects customer open rental when customer is chosen and still supports standalone mode', () => {
    const activeRental = makeRental({
      id: 'rental-active',
      reference: 'RNT-2026-00022',
      status: 'active',
      currency: 'INR',
      balance_due_minor: 250000,
    })

    vi.spyOn(customerQueries, 'useCustomerList').mockReturnValue({
      data: { rows: [makeCustomer()], total: 1, page: 1, pageCount: 1, pageSize: 200 },
      isLoading: false,
    } as unknown as ReturnType<typeof customerQueries.useCustomerList>)

    vi.spyOn(rentalQueries, 'useRentalList').mockReturnValue({
      data: { rows: [activeRental], total: 1, page: 1, pageCount: 1, pageSize: 100 },
      isLoading: false,
      isPlaceholderData: false,
    } as unknown as ReturnType<typeof rentalQueries.useRentalList>)

    vi.spyOn(rentalQueries, 'useRentalContracts').mockReturnValue({
      data: [],
      isLoading: false,
    } as unknown as ReturnType<typeof rentalQueries.useRentalContracts>)

    renderWithApp(<ReceiptNewPage />)

    fireEvent.change(screen.getByLabelText('Customer'), { target: { value: 'cust-1' } })

    const rentalSelect = screen.getByLabelText<HTMLSelectElement>(/Rental \/ contract/i)
    expect(rentalSelect.value).toBe('rental-active')
    expect(screen.getByPlaceholderText<HTMLInputElement>('0.00').value).toBe('2500.00')

    // User can explicitly switch back to standalone if needed.
    fireEvent.change(rentalSelect, { target: { value: '' } })
    expect(rentalSelect.value).toBe('')
  })
})

describe('ReceiptsPage showing all inbound receipts & filters', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('shows linked draft/completed rental receipts alongside standalone receipts and passes rentalId query filter', () => {
    vi.spyOn(orgLogoHooks, 'useOrganizationLogo').mockReturnValue({
      data: null,
    } as unknown as ReturnType<typeof orgLogoHooks.useOrganizationLogo>)

    const calls: Array<unknown> = []
    vi.spyOn(receiptHooks, 'useReceiptsPage').mockImplementation((q) => {
      calls.push(q)
      return {
        data: {
          rows: [
            {
              id: 'pay-draft',
              organization_id: 'org-1',
              rental_id: 'rental-draft',
              customer_id: 'cust-1',
              direction: 'inbound',
              purpose: 'rental_charge',
              method: 'cash',
              amount_minor: 50000,
              currency: 'OMR',
              paid_at: '2026-12-13T10:00:00Z',
              reference: null,
              notes: null,
              recorded_by: 'user-1',
              receipt_number: 'RCP-0001',
              voided_at: null,
              voided_by: null,
              void_reason: null,
              created_at: '2026-12-13T10:00:00Z',
              customer_name: 'Nabil Al Harthi',
              customer_name_ar: null,
              rental_reference: 'RNT-2026-00010',
              rental_status: 'draft',
            },
            {
              id: 'pay-standalone',
              organization_id: 'org-1',
              rental_id: null,
              customer_id: 'cust-1',
              direction: 'inbound',
              purpose: 'deposit',
              method: 'card',
              amount_minor: 100000,
              currency: 'OMR',
              paid_at: '2026-12-12T10:00:00Z',
              reference: 'POS-9',
              notes: null,
              recorded_by: 'user-1',
              receipt_number: 'RCP-0002',
              voided_at: null,
              voided_by: null,
              void_reason: null,
              created_at: '2026-12-12T10:00:00Z',
              customer_name: 'Nabil Al Harthi',
              customer_name_ar: null,
              rental_reference: null,
              rental_status: null,
            },
          ],
          total: 2,
          page: 1,
          pageCount: 1,
          pageSize: 25,
        },
        isLoading: false,
        isError: false,
      } as unknown as ReturnType<typeof receiptHooks.useReceiptsPage>
    })

    renderWithApp(<ReceiptsPage />, ['/receipts?rentalId=rental-draft'])

    expect(calls[0]).toEqual(
      expect.objectContaining({
        rentalId: 'rental-draft',
        includeVoided: false,
      }),
    )
    expect(screen.getAllByText('RCP-0001').length).toBeGreaterThan(0)
    expect(screen.getAllByText('RNT-2026-00010').length).toBeGreaterThan(0)
    expect(screen.getAllByText('RCP-0002').length).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole('button', { name: /filters/i }))
    fireEvent.change(screen.getByLabelText('Voided entries'), { target: { value: 'include' } })
    expect(calls[calls.length - 1]).toEqual(
      expect.objectContaining({
        includeVoided: true,
      }),
    )
  })
})
