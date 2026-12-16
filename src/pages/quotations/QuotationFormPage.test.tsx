import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ToastProvider } from '@/components/ui'
import * as quotationQueries from '@/features/quotations/queries'
import { calculateQuotationVehicleRateMinor } from '@/features/quotations/schemas'
import * as orgSettingsHooks from '@/features/workspace/useOrganizationSettings'
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '@/features/workspace/workspace-context'
import type { Organization, OrganizationMember, OrganizationSettings } from '@/types/database'

import QuotationFormPage from './QuotationFormPage'

function renderFormPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const value: WorkspaceContextValue = {
    status: 'ready',
    memberships: [],
    organization: {
      id: 'org-1',
      name: 'Kochi Fleet',
      default_currency: 'INR',
      locale: 'en-IN',
      time_zone: 'Asia/Kolkata',
      country_code: 'IN',
    } as unknown as Organization,
    membership: { role: 'owner' } as unknown as OrganizationMember,
    role: 'owner',
    planSelected: true,
    planLimits: { quotations: true },
    error: null,
    switchOrganization: vi.fn(),
    refresh: () => Promise.resolve(),
  }

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ToastProvider>
          <WorkspaceContext.Provider value={value}>
            <QuotationFormPage />
          </WorkspaceContext.Provider>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('QuotationFormPage', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('omits Quotation details and Terms & notes, and auto-calculates rates from selected vehicle and unit', async () => {
    const user = userEvent.setup()

    vi.spyOn(orgSettingsHooks, 'useOrganizationSettings').mockReturnValue({
      isLoading: false,
      dataUpdatedAt: 1,
      data: {
        organization_id: 'org-1',
        quotation_prefix: 'QTN',
        quotation_next_number: 2,
        quotation_terms: '1. Custom org terms',
        default_monthly_km_days: 30,
      } as OrganizationSettings,
    } as ReturnType<typeof orgSettingsHooks.useOrganizationSettings>)

    vi.spyOn(quotationQueries, 'useQuotationVehicleOptions').mockReturnValue({
      data: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          make: 'Nissan',
          model: 'Sunny',
          registration_plate: 'KL-07-1234',
          daily_rate_minor: 150000, // INR 1,500.00 / day
          monthly_rate_minor: 3500000, // INR 35,000.00 / month
          currency: 'INR',
        },
      ],
    } as ReturnType<typeof quotationQueries.useQuotationVehicleOptions>)

    const createMutate = vi.fn().mockResolvedValue({ id: 'qtn-new' })
    vi.spyOn(quotationQueries, 'useCreateQuotation').mockReturnValue({
      mutateAsync: createMutate,
      isPending: false,
    } as unknown as ReturnType<typeof quotationQueries.useCreateQuotation>)

    vi.spyOn(quotationQueries, 'useUpdateQuotation').mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
    } as unknown as ReturnType<typeof quotationQueries.useUpdateQuotation>)

    renderFormPage()

    // Manual Quotation details and Terms & notes inputs are hidden.
    expect(screen.queryByLabelText(/Quotation number/i)).toBeNull()
    expect(screen.queryByLabelText(/Quote date/i)).toBeNull()
    expect(screen.queryByLabelText(/Currency/i)).toBeNull()
    expect(screen.queryByLabelText(/Terms and conditions/i)).toBeNull()

    // Pick a fleet vehicle -> model and 1 Month rate auto-fill cleanly.
    const vehicleSelect = screen.getByRole('combobox')
    await user.selectOptions(vehicleSelect, '11111111-1111-4111-8111-111111111111')

    expect(screen.getByDisplayValue('Nissan Sunny')).toBeInTheDocument()
    expect(screen.getByDisplayValue('35000.00')).toBeInTheDocument()

    // Tap 1 Day -> rate updates automatically to daily rate.
    await user.click(screen.getByRole('button', { name: '1 Day' }))
    expect(screen.getByDisplayValue('1500.00')).toBeInTheDocument()

    // Tap 1 Week -> rate updates automatically to 7 * daily rate.
    await user.click(screen.getByRole('button', { name: '1 Week' }))
    expect(screen.getByDisplayValue('10500.00')).toBeInTheDocument()

    // Fill recipient and submit -> currency, date, and org default terms attach automatically.
    await user.type(screen.getByLabelText(/Customer \/ Company name/i), 'Global Travel')
    await user.click(screen.getByRole('button', { name: 'Create quotation' }))

    expect(createMutate).toHaveBeenCalledOnce()
    const submitted = createMutate.mock.calls[0]![0] as {
      currency: string
      terms: string | null
      items: Array<{ vehicle_id: string | null; unit: string; price_minor: number }>
    }
    expect(submitted.currency).toBe('INR')
    expect(submitted.terms).toBe('1. Custom org terms')
    expect(submitted.items[0]).toEqual({
      vehicle_id: '11111111-1111-4111-8111-111111111111',
      vehicle_model: 'Nissan Sunny',
      unit: '1 Week',
      price_minor: 1050000,
    })
  })

  it('computes daily, weekly, and monthly fallback rates accurately', () => {
    const veh = { daily_rate_minor: 1000, monthly_rate_minor: null }
    expect(calculateQuotationVehicleRateMinor(veh, '1 Day')).toBe(1000)
    expect(calculateQuotationVehicleRateMinor(veh, '2 Days')).toBe(2000)
    expect(calculateQuotationVehicleRateMinor(veh, '1 Week')).toBe(7000)
    expect(calculateQuotationVehicleRateMinor(veh, '1 Month', 30)).toBe(30000)
    expect(
      calculateQuotationVehicleRateMinor(
        { daily_rate_minor: 1000, monthly_rate_minor: 25000 },
        '2 Months',
      ),
    ).toBe(50000)
  })
})
