import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ToastProvider } from '@/components/ui'
import * as expenseQueries from '@/features/expenses/queries'
import type { AgreementContractRow } from '@/features/rentals/api'
import * as rentalQueries from '@/features/rentals/queries'
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '@/features/workspace/workspace-context'
import type { Organization, OrganizationMember, PlanLimits } from '@/types/database'

import { AgreementsPage } from './AgreementsPage'

function buildContractRow(
  overrides: Partial<AgreementContractRow> & { id: string; contract_number: string },
): AgreementContractRow {
  return {
    organization_id: 'org-1',
    rental_id: `rental-${overrides.id}`,
    version: 1,
    status: 'signed',
    rental_status: 'active',
    issued_at: '2026-12-15T09:00:00Z',
    issued_by: null,
    terms_version: 1,
    pdf_path: null,
    pdf_generated_at: null,
    pdf_sha256: null,
    pdf_byte_size: null,
    signed_at: '2026-12-15T09:05:00Z',
    renter_signature_path: null,
    renter_signature_name: null,
    agency_signature_path: null,
    agency_signature_name: null,
    agency_seal_path: null,
    superseded_at: null,
    supersede_reason: null,
    created_at: '2026-12-15T09:00:00Z',
    updated_at: '2026-12-15T09:00:00Z',
    snapshot: {
      contract_number: overrides.contract_number,
      version: 1,
      issued_at: '2026-12-15T09:00:00Z',
      agency: {
        name: 'Al Arabia Rent a Car',
        legal_name: 'Al Arabia LLC',
        name_ar: null,
        commercial_registration_no: null,
        phone: null,
        email: null,
        address_line: null,
        address_ar: null,
      },
      renter: {
        id: 'cust-1',
        display_name: 'John Doe',
        name_ar: null,
        phone: '+96890000001',
        email: null,
        address_line: null,
      },
      vehicle: {
        id: 'veh-1',
        make: 'Toyota',
        model: 'Corolla',
        year: 2025,
        registration_plate: '8469',
        color: null,
      },
      rental: {
        starts_at: '2026-12-15T09:00:00Z',
        ends_at: '2026-12-18T09:00:00Z',
        billable_days: 3,
      },
      pricing: {
        currency: 'OMR',
        daily_rate_minor: 10000,
        subtotal_minor: 30000,
        extras_minor: 0,
        discount_minor: 0,
        tax_minor: 0,
        total_minor: 30000,
        deposit_minor: 0,
      },
      lines: [],
      terms: null,
      terms_ar: null,
      notes: null,
    } as unknown as AgreementContractRow['snapshot'],
    ...overrides,
  }
}

function renderAgreementsPage(planLimits: PlanLimits = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const value: WorkspaceContextValue = {
    status: 'ready',
    memberships: [],
    organization: {
      id: 'org-1',
      name: 'Al Arabia Rent a Car',
      default_currency: 'OMR',
      locale: 'en-OM',
      time_zone: 'Asia/Muscat',
      country_code: 'OM',
    } as unknown as Organization,
    membership: { role: 'owner' } as unknown as OrganizationMember,
    role: 'owner',
    planSelected: true,
    planLimits,
    error: null,
    switchOrganization: vi.fn(),
    refresh: () => Promise.resolve(),
  }

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ToastProvider>
          <WorkspaceContext.Provider value={value}>
            <AgreementsPage />
          </WorkspaceContext.Provider>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('AgreementsPage', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('shows only Open, Closed, and Cancelled status options and allows reopening closed agreements', async () => {
    const rows: AgreementContractRow[] = [
      buildContractRow({
        id: '1',
        rental_id: 'rental-open',
        contract_number: 'RNT-2026-00001',
        status: 'issued',
        rental_status: 'active',
      }),
      buildContractRow({
        id: '2',
        rental_id: 'rental-closed',
        contract_number: 'RNT-2026-00002',
        status: 'signed',
        rental_status: 'completed',
      }),
      buildContractRow({
        id: '3',
        rental_id: 'rental-cancelled',
        contract_number: 'RNT-2026-00003',
        status: 'voided',
        rental_status: 'active',
      }),
    ]

    vi.spyOn(expenseQueries, 'useVehicleOptions').mockReturnValue({
      data: [],
    } as unknown as ReturnType<typeof expenseQueries.useVehicleOptions>)

    vi.spyOn(rentalQueries, 'useAgreementsPage').mockReturnValue({
      data: { rows, total: rows.length, page: 1, pageSize: 25, pageCount: 1 },
      isLoading: false,
      isError: false,
    } as unknown as ReturnType<typeof rentalQueries.useAgreementsPage>)

    const mutateReopen = vi.fn().mockResolvedValue({})
    vi.spyOn(rentalQueries, 'useReopenRental').mockReturnValue({
      mutateAsync: mutateReopen,
      isPending: false,
    } as unknown as ReturnType<typeof rentalQueries.useReopenRental>)

    const mutateDelete = vi.fn().mockResolvedValue(undefined)
    vi.spyOn(rentalQueries, 'useDeleteRentalContract').mockReturnValue({
      mutateAsync: mutateDelete,
      isPending: false,
    } as unknown as ReturnType<typeof rentalQueries.useDeleteRentalContract>)

    renderAgreementsPage()

    // Open filters panel to inspect status dropdown options.
    fireEvent.click(screen.getByRole('button', { name: /filters/i }))
    fireEvent.click(screen.getByRole('combobox', { name: /status/i }))

    expect(screen.getByRole('option', { name: 'All statuses' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Open' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Closed' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Cancelled' })).toBeTruthy()
    expect(screen.queryByRole('option', { name: 'Superseded' })).toBeNull()
    expect(screen.queryByRole('option', { name: 'Signed' })).toBeNull()
    expect(screen.queryByRole('option', { name: 'Voided' })).toBeNull()

    // Table renders unified lifecycle badges without version pills.
    expect(screen.getAllByText('Open').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Closed').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Cancelled').length).toBeGreaterThan(0)
    expect(screen.queryByText('Superseded')).toBeNull()
    expect(screen.queryByText('v1')).toBeNull()

    // Closed agreement shows Reopen agreement button which triggers confirmation + RPC mutation.
    const reopenButtons = screen.getAllByRole('button', { name: 'Reopen agreement' })
    expect(reopenButtons.length).toBeGreaterThan(0)
    fireEvent.click(reopenButtons[0]!)

    expect(screen.getByText('Reopen closed agreement?')).toBeTruthy()
    const dialogButtons = screen.getAllByRole('button', { name: 'Reopen agreement' })
    fireEvent.click(dialogButtons[dialogButtons.length - 1]!)

    await waitFor(() => {
      expect(mutateReopen).toHaveBeenCalledWith('rental-closed')
    })

    // Delete button removes an existing agreement after confirmation.
    const deleteButtons = screen.getAllByRole('button', { name: 'Delete' })
    fireEvent.click(deleteButtons[0]!)
    expect(screen.getByText('Delete agreement RNT-2026-00001?')).toBeTruthy()
    const confirmDeleteButtons = screen.getAllByRole('button', { name: 'Delete' })
    fireEvent.click(confirmDeleteButtons[confirmDeleteButtons.length - 1]!)

    await waitFor(() => {
      expect(mutateDelete).toHaveBeenCalledWith('1')
    })
  })

  it('shows Signed, Issued, Superseded, Voided filters and versions when versioned_contracts is enabled', () => {
    const rows: AgreementContractRow[] = [
      buildContractRow({
        id: '10',
        rental_id: 'rental-10',
        contract_number: 'RNT-2026-00010',
        version: 2,
        status: 'signed',
        rental_status: 'active',
      }),
      buildContractRow({
        id: '9',
        rental_id: 'rental-10',
        contract_number: 'RNT-2026-00010',
        version: 1,
        status: 'superseded',
        rental_status: 'active',
      }),
    ]

    vi.spyOn(expenseQueries, 'useVehicleOptions').mockReturnValue({
      data: [],
    } as unknown as ReturnType<typeof expenseQueries.useVehicleOptions>)

    vi.spyOn(rentalQueries, 'useAgreementsPage').mockReturnValue({
      data: { rows, total: rows.length, page: 1, pageSize: 25, pageCount: 1 },
      isLoading: false,
      isError: false,
    } as unknown as ReturnType<typeof rentalQueries.useAgreementsPage>)

    vi.spyOn(rentalQueries, 'useReopenRental').mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
    } as unknown as ReturnType<typeof rentalQueries.useReopenRental>)

    vi.spyOn(rentalQueries, 'useDeleteRentalContract').mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
    } as unknown as ReturnType<typeof rentalQueries.useDeleteRentalContract>)

    renderAgreementsPage({ versioned_contracts: true })

    fireEvent.click(screen.getByRole('button', { name: /filters/i }))
    fireEvent.click(screen.getByRole('combobox', { name: /status/i }))

    expect(screen.getByRole('option', { name: 'Signed' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Issued' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Superseded' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Voided' })).toBeTruthy()
    expect(screen.queryByRole('option', { name: 'Open' })).toBeNull()
    expect(screen.queryByRole('option', { name: 'Closed' })).toBeNull()

    expect(screen.getAllByText('v2').length).toBeGreaterThan(0)
    expect(screen.getAllByText('v1').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Superseded').length).toBeGreaterThan(0)
    expect(screen.getAllByRole('button', { name: 'Delete' }).length).toBeGreaterThan(0)
  })
})
