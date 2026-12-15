import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ToastProvider } from '@/components/ui'
import * as workspaceApi from '@/features/workspace/api'

import { InvoiceTemplatesSection } from './InvoiceTemplatesSection'

const MOCK_ORG = {
  id: 'org-1',
  name: 'Kochi Fleet Co',
  slug: 'kochi-fleet',
  legal_name: 'Kochi Fleet Services Pvt Ltd',
  tax_identifier: '32AABCK1234F1Z5',
  email: 'billing@kochifleet.example',
  phone: '+91 484 555 0100',
  website: null,
  address_line1: '42 MG Road',
  address_line2: null,
  city: 'Kochi',
  region: 'Kerala',
  postal_code: '682016',
  country_code: 'IN',
  logo_path: null,
  default_currency: 'INR',
  time_zone: 'Asia/Kolkata',
  locale: 'en-IN',
  plan: 'starter',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

vi.mock('@/features/workspace/workspace-context', () => ({
  useOrganization: () => MOCK_ORG,
  usePermission: () => true,
}))

vi.mock('@/features/workspace/useOrganizationLogo', () => ({
  useOrganizationLogo: () => ({ data: null }),
  useOrganizationBrandingMedia: () => ({ logoUrl: null, signatureUrl: null, sealUrl: null }),
}))

vi.mock('@/features/workspace/useOrganizationSettings', () => ({
  useOrganizationSettings: () => ({
    data: {
      organization_id: 'org-1',
      date_format: 'YYYY-MM-DD',
      time_format: '24h',
      first_day_of_week: 1,
      distance_unit: 'km',
      volume_unit: 'litre',
      default_deposit_minor: 0,
      rental_reference_prefix: 'RNT',
      rental_reference_next: 1,
      rental_reference_include_year: false,
      compliance_reminder_lead_days: 30,
      contract_terms: null,
      fuel_policy: null,
      mileage_policy: null,
      late_return_policy: null,
      damage_policy: null,
      deposit_policy: null,
      contract_footer: null,
      terms_version: 1,
      tax_rate_bps: 1800,
      tax_label: 'GST',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
  }),
}))

function renderSection(onDirtyChange = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <InvoiceTemplatesSection canEdit={true} onDirtyChange={onDirtyChange} />
      </ToastProvider>
    </QueryClientProvider>,
  )
}

describe('InvoiceTemplatesSection', () => {
  beforeEach(() => {
    window.localStorage.clear()
    vi.restoreAllMocks()
  })

  it('renders live miniature previews inside each preset card, opens full View dialog, and saves numbering rules', async () => {
    const updateSpy = vi
      .spyOn(workspaceApi, 'updateOrganizationSettings')
      .mockRejectedValue(
        new Error("Could not find the 'invoice_preset' column in the schema cache"),
      )

    const onDirtyChange = vi.fn()
    renderSection(onDirtyChange)

    // Each preset card shows a real miniature preview rather than blank placeholder bars
    expect(screen.getAllByText('INV-0001').length).toBeGreaterThanOrEqual(4)
    expect(screen.getAllByText('Mid-size SUV · 4 rental days').length).toBe(4)

    expect(screen.getByRole('radio', { name: /Standard Minimal/i })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByRole('radio', { name: /Classic Accounting/i })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Editorial Monochrome/i })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Formal Tax Ledger/i })).toBeInTheDocument()

    // Clicking View on a card opens the full preview modal
    fireEvent.click(screen.getByRole('button', { name: /View Classic Accounting/i }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Download sample PDF/i })).toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: /^Close$/i })[0]!)

    fireEvent.click(screen.getByRole('radio', { name: /Editorial Monochrome/i }))
    fireEvent.change(screen.getByLabelText(/^Invoice prefix$/i), {
      target: { value: 'kc' },
    })
    fireEvent.change(screen.getByLabelText(/^Credit note prefix$/i), {
      target: { value: 'cr' },
    })
    fireEvent.change(screen.getByLabelText(/^Starting number$/i), {
      target: { value: '150' },
    })
    fireEvent.click(screen.getByRole('switch', { name: /Include year in invoice number/i }))
    fireEvent.change(screen.getByLabelText(/Payment instructions/i), {
      target: { value: 'UPI: kochifleet@hdfc' },
    })
    fireEvent.change(screen.getByLabelText(/Invoice footer note/i), {
      target: { value: 'Subject to Kochi jurisdiction.' },
    })

    const year = new Date().getFullYear()
    const expectedSample = `KC-${year}-0150`
    expect(screen.getAllByText(expectedSample).length).toBeGreaterThanOrEqual(4)
    expect(screen.getByText(`CR-${year}-0150`)).toBeInTheDocument()
    expect(onDirtyChange).toHaveBeenCalledWith(true)

    const saveButtons = screen.getAllByRole('button', { name: /Save invoice settings/i })
    fireEvent.click(saveButtons[0]!)

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith('org-1', {
        invoice_preset: 'modern',
        invoice_payment_details: 'UPI: kochifleet@hdfc',
        invoice_footer: 'Subject to Kochi jurisdiction.',
        invoice_number_prefix: 'KC',
        credit_note_prefix: 'CR',
        invoice_number_next: 150,
        invoice_number_include_year: true,
      })
    })

    const saved = JSON.parse(window.localStorage.getItem('ztrack:invoice-template:org-1')!) as {
      invoicePreset: string
      invoicePaymentDetails: string
      invoiceFooter: string
      invoicePrefix: string
      creditNotePrefix: string
      invoiceStartNumber: number
      invoiceIncludeYear: boolean
    }
    expect(saved).toEqual({
      invoicePreset: 'modern',
      invoicePaymentDetails: 'UPI: kochifleet@hdfc',
      invoiceFooter: 'Subject to Kochi jurisdiction.',
      invoicePrefix: 'KC',
      creditNotePrefix: 'CR',
      invoiceStartNumber: 150,
      invoiceIncludeYear: true,
    })
  })
})
