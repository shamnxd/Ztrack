import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ToastProvider } from '@/components/ui'
import * as customerQueries from '@/features/customers/queries'
import * as rentalQueries from '@/features/rentals/queries'
import * as vehicleQueries from '@/features/vehicles/queries'
import * as workspaceSettingsHooks from '@/features/workspace/useOrganizationSettings'
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '@/features/workspace/workspace-context'
import type {
  CustomerDirectoryEntry,
  Organization,
  OrganizationMember,
  OrganizationSettings,
  VehicleFleetEntry,
} from '@/types/database'

import { RentalNewPage } from './RentalNewPage'

function renderNewRental(initialEntry = '/rentals/new', planLimits: Record<string, unknown> = {}) {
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
    planLimits,
    error: null,
    switchOrganization: vi.fn(),
    refresh: () => Promise.resolve(),
  }

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <ToastProvider>
          <WorkspaceContext.Provider value={value}>
            <RentalNewPage />
          </WorkspaceContext.Provider>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('RentalNewPage default collection period', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(workspaceSettingsHooks, 'useOrganizationSettings').mockReturnValue({
      data: {
        organization_id: 'org-1',
        return_grace_minutes: 0,
        default_deposit_minor: 0,
        tax_rate_bps: 0,
        tax_enabled: false,
        tax_label: null,
        default_excess_km_rate_minor: 0,
        date_format: 'dmy',
        time_format: '24h',
      } as unknown as OrganizationSettings,
    } as ReturnType<typeof workspaceSettingsHooks.useOrganizationSettings>)
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('defaults collection to current date and time and return to 3 days later', () => {
    // 2026-12-15T13:48:00Z is 17:48 on 15/12/2026 in Asia/Muscat (+04:00).
    vi.setSystemTime(new Date('2026-12-15T13:48:00Z'))

    renderNewRental()

    expect(screen.getByLabelText(/^Collection\s*\*?$/i)).toHaveValue('15/12/2026 17:48')
    expect(screen.getByLabelText(/^Days$/i)).toHaveValue(3)
    expect(screen.getByLabelText(/^Return\s*\*?$/i)).toHaveValue('18/12/2026 17:48')

    // Changing the number of days automatically calculates the Return date & time.
    fireEvent.change(screen.getByLabelText(/^Days$/i), { target: { value: '5' } })
    expect(screen.getByLabelText(/^Return\s*\*?$/i)).toHaveValue('20/12/2026 17:48')
  })

  it('keeps calendar prefill dates when from and to params are supplied', () => {
    vi.setSystemTime(new Date('2026-12-15T13:48:00Z'))

    renderNewRental(
      '/rentals/new?from=2026-12-20T05%3A30%3A00.000Z&to=2026-12-22T05%3A30%3A00.000Z',
    )

    // With prefill present, step opens on Vehicle; Period summary still uses prefill (2 days).
    expect(screen.getByText(/20\/12\/2026/)).toBeInTheDocument()
  })

  it('shows Monthly rate prefilled from the vehicle when selecting a 30-day monthly rental', () => {
    vi.useRealTimers()
    const vehicle = {
      vehicle_id: 'veh-1',
      organization_id: 'org-1',
      make: 'Toyota',
      model: 'Corolla',
      model_year: 2025,
      registration_plate: '8469 TH',
      vin: null,
      color: 'White',
      category: 'Sedan',
      fuel_type: 'petrol',
      transmission: 'automatic',
      seats: 5,
      odometer: 10000,
      daily_rate_minor: 10_000,
      monthly_rate_minor: 140_000,
      currency: 'OMR',
      insurance_expires_on: null,
      inspection_expires_on: null,
      registration_expires_on: null,
      next_service_on: null,
      notes: null,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      archived_at: null,
      operational_status: 'available',
      current_rental_id: null,
      current_rental_reference: null,
      current_customer_id: null,
      current_rental_ends_at: null,
      next_rental_id: null,
      next_rental_reference: null,
      next_customer_id: null,
      next_rental_starts_at: null,
      effective_status: 'available',
      is_available_now: true,
      acquisition_method: null,
      acquired_on: null,
      acquisition_price_minor: null,
      acquisition_currency: null,
      acquisition_supplier: null,
      acquisition_notes: null,
    } as VehicleFleetEntry

    const customer = {
      customer_id: 'cust-1',
      organization_id: 'org-1',
      customer_type: 'individual',
      display_name: 'Ali Said',
      first_name: 'Ali',
      last_name: 'Said',
      company_name: null,
      name_ar: null,
      email: null,
      phone: '+96890000001',
      secondary_phone: null,
      date_of_birth: null,
      nationality_country_code: 'OM',
      country_code: null,
      city: null,
      region: null,
      postal_code: null,
      address_line1: null,
      address_line2: null,
      preferred_locale: null,
      notes: null,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      archived_at: null,
      identity_document_count: 0,
      document_count: 1,
      identity_expires_on: null,
      driver_license_id: 'doc-1',
      driver_license_country: 'OM',
      driver_license_issued_on: '2024-01-01',
      driver_license_expires_on: '2030-01-01',
      driver_license_classes: ['B'],
      has_driver_license: true,
      rental_count: 0,
      first_rental_at: null,
      last_rental_ends_at: null,
      active_rental_id: null,
      active_rental_reference: null,
      active_rental_ends_at: null,
      upcoming_rental_id: null,
      upcoming_rental_reference: null,
      upcoming_rental_starts_at: null,
      outstanding_currency_count: 0,
      outstanding_minor: null,
      outstanding_currency: null,
    } as CustomerDirectoryEntry

    vi.spyOn(vehicleQueries, 'useVehicle').mockReturnValue({
      data: vehicle,
      isLoading: false,
      isError: false,
    } as unknown as ReturnType<typeof vehicleQueries.useVehicle>)
    vi.spyOn(rentalQueries, 'useAvailableVehicles').mockReturnValue({
      data: ['veh-1'],
      isLoading: false,
    } as unknown as ReturnType<typeof rentalQueries.useAvailableVehicles>)
    vi.spyOn(vehicleQueries, 'useVehicleList').mockReturnValue({
      data: [vehicle],
      isLoading: false,
      isError: false,
    } as unknown as ReturnType<typeof vehicleQueries.useVehicleList>)
    vi.spyOn(customerQueries, 'useCustomerList').mockReturnValue({
      data: { rows: [customer], total: 1, page: 1, pageCount: 1, pageSize: 8 },
      isPending: false,
      isLoading: false,
      isError: false,
    } as unknown as ReturnType<typeof customerQueries.useCustomerList>)
    vi.spyOn(rentalQueries, 'usePeriodConflicts').mockReturnValue({
      data: [],
    } as unknown as ReturnType<typeof rentalQueries.usePeriodConflicts>)

    renderNewRental(
      '/rentals/new?vehicle=veh-1&from=2026-12-01T09%3A00%3A00.000Z&to=2026-12-31T09%3A00%3A00.000Z',
      { commission_pricing: true },
    )

    // Step 2 (Vehicle) -> Continue to People -> Select customer -> Continue to Pricing.
    fireEvent.click(screen.getAllByRole('button', { name: /Continue/i })[0]!)
    fireEvent.click(screen.getByRole('button', { name: /Ali Said/i }))
    fireEvent.click(screen.getAllByRole('button', { name: /Continue/i })[0]!)

    const monthlyRateInput = screen.getByLabelText(/Monthly rate/i)
    expect(monthlyRateInput).toHaveValue('140.000')
    expect(screen.getAllByText(/OMR 140\.000/).length).toBeGreaterThan(0)
    expect(screen.getByLabelText(/Commission \/ month \(OMR\)/i)).toBeInTheDocument()
  })
})
