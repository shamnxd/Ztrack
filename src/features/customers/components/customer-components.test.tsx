import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '@/features/workspace/workspace-context'
import type { ComplianceOptions } from '@/lib/compliance/expiry'
import type { CustomerDirectoryEntry, Organization, PlanLimits } from '@/types/database'

import { type CustomerFormValues, emptyCustomerForm } from '../schemas'
import type * as CustomerQueriesModule from '../queries'
import { CustomerCardList } from './CustomerCardList'
import { CustomerForm, type InitialCustomerDocumentPayload } from './CustomerForm'
import { CustomerTable } from './CustomerTable'
import { SensitiveValue } from './SensitiveValue'

vi.mock('../queries', async (importOriginal) => {
  const actual = await importOriginal<typeof CustomerQueriesModule>()
  return {
    ...actual,
    useDuplicateCheck: () => ({ data: [] }),
  }
})

const COMPLIANCE: ComplianceOptions = {
  timeZone: 'Europe/Lisbon',
  leadDays: 30,
  now: new Date('2026-06-15T12:00:00Z'),
}

function makeCustomer(overrides: Partial<CustomerDirectoryEntry> = {}): CustomerDirectoryEntry {
  return {
    customer_id: 'customer-1',
    organization_id: 'org-1',
    customer_type: 'individual',
    display_name: 'Amina Benali',
    first_name: 'Amina',
    last_name: 'Benali',
    company_name: null,
    email: 'amina@example.com',
    phone: '+212 600 112233',
    secondary_phone: null,
    date_of_birth: '1990-04-12',
    nationality_country_code: 'MA',
    country_code: 'MA',
    city: 'Casablanca',
    region: null,
    postal_code: null,
    address_line1: null,
    address_line2: null,
    preferred_locale: null,
    notes: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    archived_at: null,
    identity_document_count: 1,
    document_count: 2,
    identity_expires_on: '2030-04-12',
    driver_license_id: 'licence-1',
    driver_license_country: 'MA',
    driver_license_issued_on: '2015-01-01',
    driver_license_expires_on: '2030-09-30',
    driver_license_classes: ['B'],
    has_driver_license: true,
    rental_count: 3,
    first_rental_at: '2025-01-01T00:00:00Z',
    last_rental_ends_at: '2026-05-01T00:00:00Z',
    active_rental_id: null,
    active_rental_reference: null,
    active_rental_ends_at: null,
    upcoming_rental_id: null,
    upcoming_rental_reference: null,
    upcoming_rental_starts_at: null,
    outstanding_currency_count: 0,
    outstanding_minor: null,
    outstanding_currency: null,
    ...overrides,
  }
}

function renderTable(customers: CustomerDirectoryEntry[]) {
  return render(
    <MemoryRouter>
      <CustomerTable customers={customers} compliance={COMPLIANCE} locale="en" />
    </MemoryRouter>,
  )
}

describe('CustomerTable', () => {
  it('shows what a person at the counter is matching against', () => {
    renderTable([makeCustomer()])

    expect(screen.getByText('Amina Benali')).toBeInTheDocument()
    expect(screen.getByText('+212 600 112233')).toBeInTheDocument()
    expect(screen.getByText('amina@example.com')).toBeInTheDocument()
    expect(screen.getByText('Morocco')).toBeInTheDocument()
  })

  it('never puts a document number in the list', () => {
    // The list answers "who is this and can they drive". Reading an identifier
    // is something you do on the profile, having opened it on purpose.
    const { container } = renderTable([makeCustomer()])
    expect(container.textContent).not.toMatch(/AB123456|DL8842197/)
  })

  it('links each row to the profile', () => {
    renderTable([makeCustomer({ customer_id: 'abc-123' })])

    expect(screen.getByRole('link', { name: /Amina Benali/ })).toHaveAttribute(
      'href',
      '/customers/abc-123',
    )
  })

  it('reports a valid licence as able to drive', () => {
    renderTable([makeCustomer()])
    expect(screen.getByText('Can drive')).toBeInTheDocument()
  })

  it('reports an expired licence distinctly from a missing one', () => {
    renderTable([makeCustomer({ driver_license_expires_on: '2020-01-01' })])
    expect(screen.getByText('Licence expired')).toBeInTheDocument()

    renderTable([
      makeCustomer({
        customer_id: 'customer-2',
        has_driver_license: false,
        driver_license_expires_on: null,
      }),
    ])
    expect(screen.getAllByText('No licence on file').length).toBeGreaterThan(0)
  })

  it('flags a licence expiring inside the agency window', () => {
    renderTable([makeCustomer({ driver_license_expires_on: '2026-07-01' })])
    expect(screen.getByText('Licence expiring soon')).toBeInTheDocument()
  })

  it('says when a customer is out on a contract', () => {
    renderTable([
      makeCustomer({ active_rental_id: 'rental-1', active_rental_reference: 'RNT-00001' }),
    ])
    expect(screen.getByText('Renting now')).toBeInTheDocument()
  })

  it('marks an archived customer without hiding them', () => {
    renderTable([makeCustomer({ archived_at: '2026-05-01T00:00:00Z' })])

    expect(screen.getByText('Amina Benali')).toBeInTheDocument()
    expect(screen.getByText('Archived')).toBeInTheDocument()
  })

  it('notes when no identification is on file', () => {
    renderTable([makeCustomer({ identity_document_count: 0 })])
    expect(screen.getByText('No ID on file')).toBeInTheDocument()
  })
})

describe('outstanding balance', () => {
  it('shows the amount when exactly one currency is involved', () => {
    renderTable([
      makeCustomer({
        outstanding_currency_count: 1,
        outstanding_minor: 50_000,
        outstanding_currency: 'EUR',
      }),
    ])

    expect(screen.getByText('€500.00')).toBeInTheDocument()
  })

  it('refuses to state a total once currencies are mixed', () => {
    // Adding EUR to MAD would be a confident lie, and this product holds no
    // exchange rate.
    renderTable([makeCustomer({ outstanding_currency_count: 2, outstanding_minor: null })])

    expect(screen.getByText('2 currencies')).toBeInTheDocument()
    expect(screen.queryByText(/€|\$/)).not.toBeInTheDocument()
  })

  it('shows a dash when nothing is owed', () => {
    renderTable([makeCustomer({ outstanding_currency_count: 0 })])
    const row = screen.getByRole('row', { name: /Amina Benali/ })
    expect(within(row).getAllByText('—').length).toBeGreaterThan(0)
  })
})

describe('CustomerCardList', () => {
  it('carries the same facts for narrow screens with quick call and WhatsApp links', () => {
    render(
      <MemoryRouter>
        <CustomerCardList
          customers={[makeCustomer()]}
          compliance={COMPLIANCE}
          locale="en"
          defaultCurrency="MAD"
        />
      </MemoryRouter>,
    )

    const profileLink = screen.getByRole('link', { name: /Amina Benali/i })
    expect(within(profileLink).getByText('Amina Benali')).toBeInTheDocument()
    expect(within(profileLink).getByText('+212 600 112233')).toBeInTheDocument()
    expect(within(profileLink).getByText('Can drive')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Call/i })).toHaveAttribute('href', 'tel:+212600112233')
    expect(screen.getByRole('link', { name: /WhatsApp/i })).toHaveAttribute(
      'href',
      'https://wa.me/212600112233',
    )
  })

  it('does not expose identifiers on mobile either', () => {
    const { container } = render(
      <MemoryRouter>
        <CustomerCardList customers={[makeCustomer()]} compliance={COMPLIANCE} locale="en" />
      </MemoryRouter>,
    )
    expect(container.textContent).not.toMatch(/AB123456/)
  })
})

describe('SensitiveValue', () => {
  it('masks the identifier by default', () => {
    render(<SensitiveValue value="AB123456" />)

    expect(screen.getByText('•••• 3456')).toBeInTheDocument()
    expect(screen.queryByText('AB123456')).not.toBeInTheDocument()
  })

  it('reveals the full value only when asked', async () => {
    const user = userEvent.setup()
    render(<SensitiveValue value="AB123456" />)

    await user.click(screen.getByRole('button', { name: /show the full/i }))
    expect(screen.getByText('AB123456')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /hide the full/i }))
    expect(screen.getByText('•••• 3456')).toBeInTheDocument()
  })

  it('offers no reveal control when the viewer may not see the value', () => {
    render(<SensitiveValue value="AB123456" canReveal={false} />)

    expect(screen.getByText('•••• 3456')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('renders a dash for an absent value', () => {
    render(<SensitiveValue value={null} />)
    expect(screen.getByText('—')).toBeInTheDocument()
  })
})

describe('CustomerForm initial licence & document upload', () => {
  it('submits driving licence number and uploaded scan alongside customer details', async () => {
    const user = userEvent.setup()
    const onSubmit =
      vi.fn<(values: CustomerFormValues, doc?: InitialCustomerDocumentPayload) => void>()

    render(
      <MemoryRouter>
        <CustomerForm
          enableInitialDocument
          submitLabel="Add customer"
          onSubmit={onSubmit}
          onCancel={vi.fn()}
        />
      </MemoryRouter>,
    )

    await user.type(screen.getByLabelText(/First name/i), 'Tariq')
    await user.type(screen.getByLabelText(/Driving licence number/i), 'DL-2026-9911')

    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34])
    const scanFile = new File([pdfBytes], 'driving-licence.pdf', { type: 'application/pdf' })
    const fileInput = screen.getByLabelText(/Upload document/i)
    await user.upload(fileInput, scanFile)

    await waitFor(() => expect(screen.getByText('driving-licence.pdf')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Add customer' }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce())
    const call = onSubmit.mock.calls[0]
    expect(call?.[0]).toMatchObject({ firstName: 'Tariq' })
    expect(call?.[1]?.values).toMatchObject({
      documentType: 'driver_license',
      documentNumber: 'DL-2026-9911',
    })
    expect(call?.[1]?.file?.name).toBe('driving-licence.pdf')
  })

  it('requires a document number when a scan is uploaded', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()

    render(
      <MemoryRouter>
        <CustomerForm
          enableInitialDocument
          submitLabel="Add customer"
          onSubmit={onSubmit}
          onCancel={vi.fn()}
        />
      </MemoryRouter>,
    )

    await user.type(screen.getByLabelText(/First name/i), 'Tariq')
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34])
    await user.upload(
      screen.getByLabelText(/Upload document/i),
      new File([pdfBytes], 'scan.pdf', { type: 'application/pdf' }),
    )

    await waitFor(() => expect(screen.getByText('scan.pdf')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Add customer' }))

    const errors = await screen.findAllByText(
      /Enter the driving licence or document number to attach this scan/i,
    )
    expect(errors.length).toBeGreaterThanOrEqual(1)
    expect(screen.getByLabelText(/Driving licence number/i)).toHaveAttribute('aria-invalid', 'true')
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('adapts fields when document type changes and hides validity & country for Other document', async () => {
    const user = userEvent.setup()
    const onSubmit =
      vi.fn<(values: CustomerFormValues, doc?: InitialCustomerDocumentPayload) => void>()

    render(
      <MemoryRouter>
        <CustomerForm
          enableInitialDocument
          submitLabel="Add customer"
          onSubmit={onSubmit}
          onCancel={vi.fn()}
        />
      </MemoryRouter>,
    )

    // Initially Driving licence: shows Issued on, Expires on, Issuing country, Vehicle classes
    expect(screen.getByLabelText(/Issued on/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Expires on/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Issuing country/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Vehicle classes/i)).toBeInTheDocument()

    // Switch to Passport -> Passport number + dates + country, but no Vehicle classes
    const docTypeSelect = screen.getByLabelText(/^Type$/i)
    await user.selectOptions(docTypeSelect, 'passport')
    expect(screen.getByLabelText(/Passport number/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Issued on/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Expires on/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Issuing country/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/Vehicle classes/i)).not.toBeInTheDocument()

    // Fill validity dates on Passport, then switch to Other document -> hides & clears country & dates
    await user.type(screen.getByLabelText(/Issued on/i), '2024-01-10')
    await user.type(screen.getByLabelText(/Expires on/i), '2034-01-10')
    await user.selectOptions(docTypeSelect, 'other')

    expect(screen.queryByLabelText(/Issued on/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Expires on/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Issuing country/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Vehicle classes/i)).not.toBeInTheDocument()

    await user.type(screen.getByLabelText(/First name/i), 'Ali')
    await user.type(screen.getByLabelText(/Document number/i), 'NOC-7788')
    await user.click(screen.getByRole('button', { name: 'Add customer' }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce())
    expect(onSubmit.mock.calls[0]?.[1]?.values).toMatchObject({
      documentType: 'other',
      documentNumber: 'NOC-7788',
      issuingCountry: null,
      issuedOn: null,
      expiresOn: null,
      licenseClasses: null,
    })
  })
})

function makeWorkspaceValue(
  locale: string,
  planLimits: PlanLimits = { bilingual_arabic_agreement: false },
): WorkspaceContextValue {
  return {
    status: 'ready',
    memberships: [],
    organization: { locale } as Organization,
    membership: null,
    role: 'admin',
    planSelected: true,
    planLimits,
    error: null,
    switchOrganization: vi.fn(),
    refresh: vi.fn(() => Promise.resolve()),
  }
}

describe('CustomerForm bilingual Name in English & Name in Arabic vs First/Last name', () => {
  it('renders First name and Last name for non-bilingual workspaces', () => {
    for (const locale of ['en-US', 'ar-OM'] as const) {
      const { unmount } = render(
        <MemoryRouter>
          <WorkspaceContext.Provider
            value={makeWorkspaceValue(locale, { bilingual_arabic_agreement: false })}
          >
            <CustomerForm submitLabel="Save" onSubmit={vi.fn()} onCancel={vi.fn()} />
          </WorkspaceContext.Provider>
        </MemoryRouter>,
      )

      expect(screen.queryByLabelText(/Name in Arabic/i)).not.toBeInTheDocument()
      expect(screen.queryByLabelText(/Name in English/i)).not.toBeInTheDocument()
      expect(screen.getByLabelText(/First name/i)).toBeInTheDocument()
      expect(screen.getByLabelText(/Last name/i)).toBeInTheDocument()
      unmount()
    }
  })

  it('renders Name in English and Name in Arabic instead of First/Last name for Bilingual Arabic & English enabled users', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()

    render(
      <MemoryRouter>
        <WorkspaceContext.Provider
          value={makeWorkspaceValue('en-OM', { bilingual_arabic_agreement: true })}
        >
          <CustomerForm
            defaultValues={{
              ...emptyCustomerForm(),
              firstName: 'Ahmed',
              lastName: 'Al Harthy',
              nameAr: '',
            }}
            submitLabel="Save"
            onSubmit={onSubmit}
            onCancel={vi.fn()}
          />
        </WorkspaceContext.Provider>
      </MemoryRouter>,
    )

    expect(screen.queryByLabelText(/First name/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Last name/i)).not.toBeInTheDocument()

    const englishInput = screen.getByLabelText<HTMLInputElement>(/Name in English/i)
    const arabicInput = screen.getByLabelText<HTMLInputElement>(/Name in Arabic/i)
    expect(englishInput.value).toBe('Ahmed Al Harthy')

    await user.type(arabicInput, 'أحمد الحارثي')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        firstName: 'Ahmed Al Harthy',
        lastName: null,
        nameAr: 'أحمد الحارثي',
      }),
    )
  })
})

describe('CustomerForm corporate CR & authorized individual ID (GCC & India)', () => {
  it('shows GCC CR & Authorized individual ID cards and submits both documents with taxIdentifier', async () => {
    const user = userEvent.setup()
    const onSubmit =
      vi.fn<
        (
          values: CustomerFormValues,
          doc?: InitialCustomerDocumentPayload,
          extra?: readonly InitialCustomerDocumentPayload[],
        ) => void
      >()

    render(
      <MemoryRouter>
        <CustomerForm
          enableInitialDocument
          countryCode="OM"
          submitLabel="Add company"
          onSubmit={onSubmit}
          onCancel={vi.fn()}
        />
      </MemoryRouter>,
    )

    await user.selectOptions(screen.getByLabelText(/Customer type/i), 'company')

    expect(screen.getByLabelText(/VAT \/ TRN number/i)).toBeInTheDocument()
    expect(screen.getByText('CR / Registration')).toBeInTheDocument()
    expect(screen.getByText('Authorized individual ID')).toBeInTheDocument()

    // CR card does not show Issued on / Expires on; Authorized Civil ID shows 1 pair of dates
    expect(screen.getAllByLabelText(/Issued on/i)).toHaveLength(1)
    expect(screen.getAllByLabelText(/Expires on/i)).toHaveLength(1)

    const authorizedTypeSelect = screen.getByLabelText(/^Type$/i)
    expect(
      within(authorizedTypeSelect).getByRole('option', { name: 'Resident ID / Iqama' }),
    ).toBeInTheDocument()
    expect(
      within(authorizedTypeSelect).getByRole('option', { name: 'Visit / Entry visa' }),
    ).toBeInTheDocument()
    expect(
      within(authorizedTypeSelect).getByRole('option', { name: 'Authorization letter / NOC' }),
    ).toBeInTheDocument()

    await user.type(screen.getByLabelText(/Company name/i), 'Muscat Fleet LLC')
    await user.type(screen.getByLabelText(/VAT \/ TRN number/i), 'OM1100001234')
    await user.type(screen.getByLabelText(/CR \/ Registration number/i), 'CR-445566')
    await user.type(screen.getByLabelText(/Authorized individual name/i), 'Salim Al Balushi')

    const idInputs = screen.getAllByLabelText(/Civil ID \/ Emirates ID \/ National ID number/i)
    await user.type(idInputs[0]!, '11223344')

    await user.click(screen.getByRole('button', { name: 'Add company' }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce())
    const call = onSubmit.mock.calls[0]
    expect(call?.[0]).toMatchObject({
      customerType: 'company',
      companyName: 'Muscat Fleet LLC',
      taxIdentifier: 'OM1100001234',
    })
    expect(call?.[1]?.values).toMatchObject({
      documentType: 'company_registration',
      documentNumber: 'CR-445566',
    })
    expect(call?.[2]?.[0]?.values).toMatchObject({
      documentType: 'national_id',
      documentNumber: '11223344',
      holderName: 'Salim Al Balushi',
    })
  })

  it('shows simple India labels and hides Issued on / Expires on for PAN and Aadhaar', async () => {
    const user = userEvent.setup()

    render(
      <MemoryRouter>
        <CustomerForm
          enableInitialDocument
          countryCode="IN"
          submitLabel="Add company"
          onSubmit={vi.fn()}
          onCancel={vi.fn()}
        />
      </MemoryRouter>,
    )

    await user.selectOptions(screen.getByLabelText(/Customer type/i), 'company')

    expect(screen.getByLabelText(/GSTIN/i)).toBeInTheDocument()
    expect(screen.getByText('Company registration')).toBeInTheDocument()
    expect(screen.getByLabelText(/^Registration number$/i)).toBeInTheDocument()

    const authorizedTypeSelect = screen.getByLabelText(/^Type$/i)
    expect(
      within(authorizedTypeSelect).getByRole('option', { name: 'PAN Card' }),
    ).toBeInTheDocument()
    expect(
      within(authorizedTypeSelect).getByRole('option', { name: 'Aadhaar' }),
    ).toBeInTheDocument()

    // Driving licence (default authorized type in India) shows 1 pair of dates; switching to PAN hides them
    expect(screen.getAllByLabelText(/Issued on/i)).toHaveLength(1)
    expect(screen.getAllByLabelText(/Expires on/i)).toHaveLength(1)

    await user.selectOptions(authorizedTypeSelect, 'tax_id')
    expect(screen.queryByLabelText(/Issued on/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Expires on/i)).not.toBeInTheDocument()

    await user.selectOptions(authorizedTypeSelect, 'national_id')
    expect(screen.queryByLabelText(/Issued on/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Expires on/i)).not.toBeInTheDocument()
  })
})
