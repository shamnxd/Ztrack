import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ToastProvider } from '@/components/ui'
import * as quotationQueries from '@/features/quotations/queries'
import * as quotationPdf from '@/features/quotations/quotation-pdf'
import * as orgSettingsHooks from '@/features/workspace/useOrganizationSettings'
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '@/features/workspace/workspace-context'
import type {
  Organization,
  OrganizationMember,
  OrganizationSettings,
  Quotation,
} from '@/types/database'

import QuotationsPage from './QuotationsPage'

const sampleQuotation: Quotation = {
  id: 'qtn-1',
  organization_id: 'org-1',
  quotation_number: 'QTN-0001',
  quote_date: '2026-07-15',
  customer_id: null,
  recipient_name: 'Global Travel LLC',
  recipient_name_ar: null,
  currency: 'OMR',
  items: [
    {
      vehicle_id: null,
      vehicle_model: 'Nissan Sunny',
      unit: '1 Month',
      price_minor: 140000,
    },
  ],
  terms: '1. 3000kms free for 1 month',
  notes: null,
  converted_rental_id: null,
  created_by: null,
  created_at: '2026-07-15T09:00:00Z',
  updated_at: '2026-07-15T09:00:00Z',
}

function renderQuotationsPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const value: WorkspaceContextValue = {
    status: 'ready',
    memberships: [],
    organization: {
      id: 'org-1',
      name: 'Al Yusr Rent a Car',
      legal_name: 'AL YUSR RENT A CAR LLC',
      name_ar: 'اليسر لتأجير السيارات',
      default_currency: 'OMR',
      locale: 'en-OM',
      time_zone: 'Asia/Muscat',
      country_code: 'OM',
      phone: '+968 9000 0000',
      email: 'desk@alyusr.example',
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
            <QuotationsPage />
          </WorkspaceContext.Provider>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('QuotationsPage', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('lists quotes with Create rental link, opens View preview, triggers Share dialog, and opens config modal', async () => {
    vi.spyOn(orgSettingsHooks, 'useOrganizationSettings').mockReturnValue({
      data: {
        organization_id: 'org-1',
        quotation_prefix: 'QTN',
        quotation_next_number: 2,
        quotation_terms: '1. 3000kms free for 1 month',
      } as OrganizationSettings,
    } as ReturnType<typeof orgSettingsHooks.useOrganizationSettings>)

    vi.spyOn(quotationQueries, 'useQuotations').mockReturnValue({
      data: [sampleQuotation],
      isLoading: false,
      isError: false,
    } as ReturnType<typeof quotationQueries.useQuotations>)

    vi.spyOn(quotationQueries, 'useDeleteQuotation').mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
    } as unknown as ReturnType<typeof quotationQueries.useDeleteQuotation>)

    vi.spyOn(quotationQueries, 'useUpdateQuotationSettings').mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
    } as unknown as ReturnType<typeof quotationQueries.useUpdateQuotationSettings>)

    const shareSpy = vi.spyOn(quotationPdf, 'shareQuotationPdf').mockResolvedValue({
      blob: new Blob(['pdf'], { type: 'application/pdf' }),
      fileName: 'QTN-0001.pdf',
      title: 'Quotation QTN-0001',
      description: 'Global Travel LLC · QTN-0001',
      shareText: 'Quotation QTN-0001 for Global Travel LLC',
    })

    renderQuotationsPage()

    expect(screen.getByText('QTN-0001')).toBeTruthy()
    expect(screen.getByText('Global Travel LLC')).toBeTruthy()
    expect(screen.getByText('Nissan Sunny (1 Month)')).toBeTruthy()
    expect(screen.getAllByText('OMR 140.000').length).toBeGreaterThan(0)

    const createRentalLink = screen.getByRole('link', { name: /create rental/i })
    expect(createRentalLink.getAttribute('href')).toBe('/rentals/new?quotationId=qtn-1')

    // View opens in-app quotation preview matching template without downloading.
    fireEvent.click(screen.getByRole('button', { name: 'View' }))
    expect(screen.getByText('QUOTATION')).toBeTruthy()
    expect(screen.getByText('Terms and conditions')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    // Share triggers PdfShareDialog fallback without downloading.
    fireEvent.click(screen.getByRole('button', { name: 'Share' }))
    await waitFor(() => {
      expect(shareSpy).toHaveBeenCalled()
    })
    expect(screen.getByText('Global Travel LLC · QTN-0001')).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]!)

    // Small config gear button opens numbering & terms settings dialog.
    fireEvent.click(screen.getByRole('button', { name: 'Quotation numbering & terms' }))
    expect(screen.getByText('Numbering prefix')).toBeTruthy()
    expect(screen.getByText('Default terms and conditions')).toBeTruthy()
  })
})
