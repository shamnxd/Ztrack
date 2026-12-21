import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState, type ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ToastProvider } from '@/components/ui'
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '@/features/workspace/workspace-context'
import { AppError } from '@/lib/supabase/errors'
import type {
  Organization,
  OrganizationMember,
  PlanLimits,
  RentalBoardEntry,
} from '@/types/database'

import * as customerQueries from '@/features/customers/queries'
import * as driverQueries from '@/features/drivers/queries'
import * as financeQueries from '@/features/finance/queries'
import * as receiptPdf from '@/features/finance/receipt-pdf'
import * as workspaceSettingsHooks from '@/features/workspace/useOrganizationSettings'
import * as pdfAssets from '@/lib/pdf/pdf-assets'
import * as rentalQueries from '../queries'
import * as contractStorage from '../storage'
import * as vehicleQueries from '@/features/vehicles/queries'
import { quoteFromLines, type QuoteLine } from '../pricing'
import { AgreementMetaFields } from './AgreementMetaFields'
import { ContractPanel } from './ContractPanel'
import { ContractTermsSection } from './ContractTermsSection'
import { CommissionFields } from './CommissionFields'
import { emptyAgreementMetaDraft, emptyCommissionDraft } from '../commission'
import { DriverPicker } from './DriverPicker'
import { EditAgreementDialog } from './EditAgreementDialog'
import { ExtendDialog } from './ExtendDialog'
import { HandoverDialog } from './HandoverDialog'
import { PassCreditNoteDialog } from './PassCreditNoteDialog'
import { PaymentDialog } from './PaymentDialog'
import { PaymentsPanel } from './PaymentsPanel'
import { QuickCustomerDialog } from './QuickCustomerDialog'
import { QuickDriverDialog } from './QuickDriverDialog'
import { QuoteSummary } from './QuoteSummary'
import { RentalCardList } from './RentalCardList'
import { RentalTable } from './RentalTable'
import { ReplaceVehicleDialog } from './ReplaceVehicleDialog'
import { RenterSignaturePad, SignatureImageUploader } from './SignaturePad'
import { VehicleCheckReportEditor } from './VehicleCheckReportEditor'
import { isBilingualContractTemplateActive } from '../contract-templates'
import { emptyVehicleCheckReport } from '../vehicle-check-report'

function makeRental(overrides: Partial<RentalBoardEntry> = {}): RentalBoardEntry {
  return {
    id: 'rental-1',
    organization_id: 'org-1',
    reference: 'RNT-2028-00007',
    status: 'reserved',
    starts_at: '2028-06-01T09:00:00Z',
    ends_at: '2028-06-05T09:00:00Z',
    pickup_location: 'Airport',
    return_location: null,
    currency: 'EUR',
    total_minor: 24000,
    amount_paid_minor: 10000,
    balance_due_minor: 14000,
    deposit_minor: 30000,
    deposit_held_minor: 30000,
    payment_status: 'partially_paid',
    picked_up_at: null,
    returned_at: null,
    extension_count: 0,
    created_at: '2028-05-20T09:00:00Z',
    vehicle_id: 'vehicle-1',
    vehicle_make: 'Peugeot',
    vehicle_model: '208',
    vehicle_model_year: 2027,
    vehicle_plate: '12345-A-6',
    customer_id: 'customer-1',
    customer_name: 'Amina Tazi',
    customer_type: 'individual',
    primary_driver_id: 'customer-1',
    primary_driver_name: 'Amina Tazi',
    renter_is_not_driver: false,
    driver_count: 1,
    is_overdue: false,
    contract_version: null,
    contract_status: null,
    contract_pdf_path: null,
    contract_signed_at: null,
    ...overrides,
  }
}

function renderTable(rentals: RentalBoardEntry[]) {
  return render(
    <MemoryRouter>
      <RentalTable rentals={rentals} locale="en" timeZone="Europe/Paris" />
    </MemoryRouter>,
  )
}

describe('the rentals table', () => {
  it('shows the contract, the renter and the vehicle', () => {
    renderTable([makeRental()])

    expect(screen.getByRole('link', { name: 'RNT-2028-00007' })).toHaveAttribute(
      'href',
      '/rentals/rental-1',
    )
    expect(screen.getByText('Amina Tazi')).toBeInTheDocument()
    expect(screen.getByText('12345-A-6')).toBeInTheDocument()
  })

  it('says who is driving when it is not the renter', () => {
    renderTable([
      makeRental({
        renter_is_not_driver: true,
        primary_driver_id: 'customer-2',
        primary_driver_name: 'Youssef Bennani',
        driver_count: 2,
      }),
    ])

    expect(screen.getByText(/Youssef Bennani driving/)).toBeInTheDocument()
  })

  it('flags a rental that is past its return time', () => {
    renderTable([makeRental({ status: 'active', is_overdue: true })])
    expect(screen.getByText('Overdue')).toBeInTheDocument()
  })

  it('shows the deposit held apart from what is owed', () => {
    const { container } = renderTable([makeRental()])
    const row = within(container).getByRole('row', { name: /RNT-2028-00007/ })

    // The balance is what the customer still owes for the hire; the deposit is
    // reported separately because it is their money, held.
    expect(within(row).getByText(/€140\.00/)).toBeInTheDocument()
    expect(within(row).getByText(/€300\.00 held/)).toBeInTheDocument()
  })

  it('marks a cancelled contract without hiding it', () => {
    renderTable([makeRental({ status: 'cancelled' })])
    expect(screen.getByText('Cancelled')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'RNT-2028-00007' })).toBeInTheDocument()
  })
})

describe('the rentals card list', () => {
  it('renders the same contract on a small screen', () => {
    render(
      <MemoryRouter>
        <RentalCardList rentals={[makeRental()]} locale="en" timeZone="Europe/Paris" />
      </MemoryRouter>,
    )

    const link = screen.getByRole('link', { name: /RNT-2028-00007/i })
    expect(link).toHaveAttribute('href', '/rentals/rental-1')
    expect(within(link).getByText('Amina Tazi')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Check out/i })).toHaveAttribute(
      'href',
      '/rentals/rental-1',
    )
    expect(screen.getByRole('link', { name: /Collect payment/i })).toHaveAttribute(
      'href',
      '/rentals/rental-1',
    )
  })
})

describe('the quote', () => {
  const lines: QuoteLine[] = [
    {
      kind: 'base_rental',
      description: '4 days of hire',
      quantity: 4,
      unitAmountMinor: 5000,
      amountMinor: 20000,
      isTaxable: true,
    },
    {
      kind: 'child_seat',
      description: 'Child seat',
      quantity: 1,
      unitAmountMinor: 2000,
      amountMinor: 2000,
      isTaxable: true,
    },
    {
      kind: 'discount',
      description: 'Returning customer',
      quantity: 1,
      unitAmountMinor: -2000,
      amountMinor: -2000,
      isTaxable: true,
    },
  ]

  it('keeps the deposit out of the total', () => {
    const quote = quoteFromLines(lines, 'EUR', 2000)

    render(<QuoteSummary quote={quote} locale="en" depositMinor={30000} taxLabel="VAT" />)

    // 200 + 20 − 20 = 200, plus 20% tax = 240. The 300 deposit is stated, never added.
    expect(screen.getByText('€240.00')).toBeInTheDocument()
    expect(screen.getByText(/Refundable deposit/)).toBeInTheDocument()
    expect(screen.getByText('€300.00')).toBeInTheDocument()
  })

  it('names the tax the agency calls it', () => {
    const quote = quoteFromLines(lines, 'EUR', 750)
    render(<QuoteSummary quote={quote} locale="en" depositMinor={0} taxLabel="TVA" />)

    expect(screen.getByText(/TVA \(7\.50%\)/)).toBeInTheDocument()
  })

  it('says plainly when nothing is charged', () => {
    const quote = quoteFromLines([], 'EUR', 0)
    render(<QuoteSummary quote={quote} locale="en" depositMinor={0} taxLabel={null} />)

    expect(screen.getByText('Nothing charged yet.')).toBeInTheDocument()
  })

  it('shows advance paid and balance due without mixing them into the refundable deposit', () => {
    const quote = quoteFromLines(lines, 'EUR', 2000)
    render(
      <QuoteSummary
        quote={quote}
        locale="en"
        depositMinor={30000}
        advanceMinor={10000}
        taxLabel="VAT"
      />,
    )

    expect(screen.getByText('Advance paid')).toBeInTheDocument()
    expect(screen.getByText('−€100.00')).toBeInTheDocument()
    expect(screen.getByText('Balance due')).toBeInTheDocument()
    expect(screen.getByText('€140.00')).toBeInTheDocument()
    expect(screen.getByText('€300.00')).toBeInTheDocument()
  })

  it('requires menu selection and confirmation before removing a charge line', async () => {
    const user = userEvent.setup()
    const onRemoveLine = vi.fn()
    const quote = quoteFromLines(lines, 'EUR', 2000)

    render(
      <QuoteSummary
        quote={quote}
        locale="en"
        depositMinor={0}
        taxLabel="VAT"
        onRemoveLine={onRemoveLine}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Actions for Child seat' }))
    await user.click(await screen.findByRole('menuitem', { name: /Remove charge/i }))

    expect(screen.getByText('Remove charge?')).toBeInTheDocument()
    expect(onRemoveLine).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Remove' }))
    expect(onRemoveLine).toHaveBeenCalledWith(1)
  })
})

function renderWithWorkspace(
  ui: ReactElement,
  options: { locale?: string; currency?: string; planLimits?: PlanLimits } = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const value: WorkspaceContextValue = {
    status: 'ready',
    memberships: [],
    organization: {
      id: 'org-1',
      name: 'Test Agency',
      default_currency: options.currency ?? 'INR',
      locale: options.locale ?? 'en-IN',
      time_zone: options.locale?.startsWith('ar') ? 'Asia/Muscat' : 'Asia/Kolkata',
    } as unknown as Organization,
    membership: { role: 'owner' } as unknown as OrganizationMember,
    role: 'owner',
    planSelected: true,
    planLimits: options.planLimits ?? {},
    error: null,
    switchOrganization: vi.fn(),
    refresh: () => Promise.resolve(),
  }

  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <WorkspaceContext.Provider value={value}>{ui}</WorkspaceContext.Provider>
      </ToastProvider>
    </QueryClientProvider>,
  )
}

describe('the payment dialog advance selection', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('lets the user switch between Advance and Full balance without percent chips', () => {
    renderWithWorkspace(
      <PaymentDialog
        open
        onOpenChange={vi.fn()}
        rentalId="rental-1"
        currency="INR"
        locale="en-IN"
        timeZone="Asia/Kolkata"
        balanceDueMinor={200000}
        depositHeldMinor={0}
        depositAgreedMinor={100000}
        intent="charge"
      />,
    )

    expect(screen.queryByRole('button', { name: /25%/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /50%/i })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Advance' }))

    expect(screen.getByLabelText(/^Advance/i)).toHaveValue('')
    expect(screen.getByLabelText(/Notes/i)).toHaveValue('Advance payment')

    fireEvent.click(screen.getByRole('button', { name: 'Full balance' }))
    expect(screen.getByLabelText(/^Amount/i)).toHaveValue('2000.00')
  })

  it('labels recorded advance payments with an Advance badge in PaymentsPanel', () => {
    vi.spyOn(rentalQueries, 'useRentalPayments').mockReturnValue({
      data: [
        {
          id: 'pay-adv-1',
          amount_minor: 500000,
          currency: 'INR',
          direction: 'inbound',
          purpose: 'rental_charge',
          method: 'online',
          paid_at: '2026-12-05T10:00:00Z',
          reference: 'UPI-123',
          notes: 'Advance payment recorded at booking',
          voided_at: null,
          void_reason: null,
        },
      ],
    } as ReturnType<typeof rentalQueries.useRentalPayments>)

    renderWithWorkspace(
      <PaymentsPanel
        rentalId="rental-1"
        currency="INR"
        locale="en-IN"
        timeZone="Asia/Kolkata"
        canRecord={false}
        canVoid={false}
        onRecordCharge={vi.fn()}
        onTakeDeposit={vi.fn()}
        onRefundDeposit={vi.fn()}
        depositHeldMinor={0}
        depositAgreedMinor={0}
        balanceDueMinor={1500000}
      />,
    )

    expect(screen.getByText('Advance')).toBeInTheDocument()
    expect(screen.queryByText('Rental')).not.toBeInTheDocument()
  })

  it('shows Customer credit and Refund overpayment action when balanceDueMinor is negative', () => {
    vi.spyOn(rentalQueries, 'useRentalPayments').mockReturnValue({
      data: [],
    } as unknown as ReturnType<typeof rentalQueries.useRentalPayments>)
    const onRefundCharge = vi.fn()

    renderWithWorkspace(
      <PaymentsPanel
        rentalId="rental-overpaid"
        currency="INR"
        locale="en-IN"
        timeZone="Asia/Kolkata"
        canRecord
        canVoid={false}
        onRecordCharge={vi.fn()}
        onTakeDeposit={vi.fn()}
        onRefundDeposit={vi.fn()}
        onRefundCharge={onRefundCharge}
        depositHeldMinor={0}
        depositAgreedMinor={0}
        balanceDueMinor={-25000}
      />,
    )

    expect(screen.getByText('Customer credit')).toBeInTheDocument()
    expect(screen.getByText(/250\.00/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Refund overpayment' }))
    expect(onRefundCharge).toHaveBeenCalledTimes(1)
  })

  it('offers Share and View in the More actions menu for inbound receipts without downloading', async () => {
    vi.spyOn(rentalQueries, 'useRentalPayments').mockReturnValue({
      data: [
        {
          id: 'pay-rcp-1',
          amount_minor: 7000,
          currency: 'OMR',
          direction: 'inbound',
          purpose: 'rental_charge',
          method: 'bank_transfer',
          paid_at: '2026-12-16T14:28:00Z',
          receipt_number: 'RCP-0011',
          reference: null,
          notes: null,
          voided_at: null,
          void_reason: null,
        },
      ],
    } as unknown as ReturnType<typeof rentalQueries.useRentalPayments>)

    const fakeBlob = new Blob(['%PDF-1.4'], { type: 'application/pdf' })
    const downloadSpy = vi.spyOn(pdfAssets, 'downloadPdfBlob')
    const shareSpy = vi.spyOn(receiptPdf, 'sharePaymentReceiptPdf').mockResolvedValue(null)
    vi.spyOn(pdfAssets, 'sharePdfBlob').mockResolvedValue('shared')

    renderWithWorkspace(
      <PaymentsPanel
        rentalId="rental-1"
        currency="OMR"
        locale="en"
        timeZone="Asia/Muscat"
        canRecord={false}
        canVoid={false}
        onRecordCharge={vi.fn()}
        onTakeDeposit={vi.fn()}
        onRefundDeposit={vi.fn()}
        depositHeldMinor={0}
        depositAgreedMinor={0}
        balanceDueMinor={0}
        rentalReference="RNT-2026-00011"
        customerName="Amina Tazi"
      />,
    )

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.getByRole('menuitem', { name: 'Share' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'View' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Void payment' })).toBeNull()

    await user.click(screen.getByRole('menuitem', { name: 'Share' }))
    await waitFor(() => {
      expect(shareSpy).toHaveBeenCalledTimes(1)
    })
    const [sharedData, sharedOptions] = shareSpy.mock.calls[0]!
    expect(sharedData).toMatchObject({
      receiptNumber: 'RCP-0011',
      customerName: 'Amina Tazi',
      rentalReference: 'RNT-2026-00011',
    })
    expect(sharedOptions.amountLabel).toContain('7.000')
    expect(typeof sharedOptions.onView).toBe('function')
    expect(downloadSpy).not.toHaveBeenCalled()
    expect(fakeBlob.size).toBeGreaterThan(0)

    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'View' }))
    expect(screen.getByText('Payment Receipt')).toBeInTheDocument()
    expect(screen.getAllByText('RCP-0011').length).toBeGreaterThan(0)
  })
})

describe('dialog inline server errors and single toast', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('shows server odometer error inline next to the field and emits only one toast', async () => {
    vi.spyOn(rentalQueries, 'useCheckOutRental').mockReturnValue({
      isPending: false,
      mutateAsync: vi
        .fn()
        .mockRejectedValue(
          new AppError('validation', 'Odometer reading is below recorded mileage.'),
        ),
    } as unknown as ReturnType<typeof rentalQueries.useCheckOutRental>)
    vi.spyOn(rentalQueries, 'useCheckInRental').mockReturnValue({
      isPending: false,
      mutateAsync: vi.fn(),
    } as unknown as ReturnType<typeof rentalQueries.useCheckInRental>)

    renderWithWorkspace(
      <HandoverDialog
        open
        onOpenChange={vi.fn()}
        rentalId="rental-1"
        phase="pickup"
        timeZone="Asia/Kolkata"
        distanceUnit="km"
        currentOdometer={null}
      />,
    )

    fireEvent.change(screen.getByLabelText(/Odometer/i), { target: { value: '100' } })
    fireEvent.click(screen.getByRole('button', { name: 'Hand over' }))

    const matches = await screen.findAllByText('Odometer reading is below recorded mileage.')
    // Shown once inline under the Odometer field and once inside the single toast alert.
    expect(matches).toHaveLength(2)
    expect(screen.getAllByRole('alert')).toHaveLength(1)
  })

  it('waives next-day late charge within the configured grace period and suggests it once exceeded', () => {
    vi.spyOn(rentalQueries, 'useCheckOutRental').mockReturnValue({
      isPending: false,
      mutateAsync: vi.fn(),
    } as unknown as ReturnType<typeof rentalQueries.useCheckOutRental>)
    vi.spyOn(rentalQueries, 'useCheckInRental').mockReturnValue({
      isPending: false,
      mutateAsync: vi.fn(),
    } as unknown as ReturnType<typeof rentalQueries.useCheckInRental>)

    renderWithWorkspace(
      <HandoverDialog
        open
        onOpenChange={vi.fn()}
        rentalId="rental-1"
        phase="return"
        timeZone="UTC"
        distanceUnit="km"
        currentOdometer={1000}
        endsAt="2026-12-15T10:00:00Z"
        dailyRateMinor={10000}
        currency="USD"
        returnGraceMinutes={240}
        onAddReturnLines={vi.fn()}
      />,
    )

    const returnedAtInput = screen.getByLabelText(/Returned at/i)
    // 2 hours late -> inside 4-hour grace period
    fireEvent.change(returnedAtInput, { target: { value: '2026-12-15T12:00' } })
    expect(screen.getByText(/Within the 4 hours grace period/i)).toBeInTheDocument()
    expect(screen.queryByText(/Add late-return fee/i)).toBeNull()

    // 4 hours 5 minutes late -> exceeds 4-hour grace period -> suggests 1 day charge
    fireEvent.change(returnedAtInput, { target: { value: '2026-12-15T14:05' } })
    expect(screen.queryByText(/Within the 4 hours grace period/i)).toBeNull()
    expect(screen.getByText(/Add late-return fee/i)).toBeInTheDocument()
  })
})

describe('driver picker and inline customer/driver creation', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('disables drivers already occupied on overlapping rentals while letting free drivers be selected', () => {
    const onSelect = vi.fn()
    vi.spyOn(driverQueries, 'useDrivers').mockReturnValue({
      data: [
        {
          id: 'drv-free',
          organization_id: 'org-1',
          full_name: 'Arjun Free',
          date_of_birth: null,
          phone: '+91 90000 11111',
          email: null,
          driver_type: 'chauffeur',
          status: 'active',
          default_vehicle_id: null,
          license_number: 'DL-FREE',
          license_class: null,
          license_country: 'IN',
          license_issued_on: null,
          license_expires_on: null,
          commercial_permit_number: null,
          commercial_permit_expires_on: null,
          currency: 'INR',
          daily_allowance_minor: 50000,
          notes: null,
          archived_at: null,
          created_by: null,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        },
        {
          id: 'drv-busy',
          organization_id: 'org-1',
          full_name: 'Vikram Busy',
          date_of_birth: null,
          phone: '+91 90000 22222',
          email: null,
          driver_type: 'chauffeur',
          status: 'active',
          default_vehicle_id: null,
          license_number: 'DL-BUSY',
          license_class: null,
          license_country: 'IN',
          license_issued_on: null,
          license_expires_on: null,
          commercial_permit_number: null,
          commercial_permit_expires_on: null,
          currency: 'INR',
          daily_allowance_minor: 75000,
          notes: null,
          archived_at: null,
          created_by: null,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        },
      ],
      isPending: false,
      isError: false,
    } as unknown as ReturnType<typeof driverQueries.useDrivers>)

    vi.spyOn(driverQueries, 'useDriverConflicts').mockReturnValue({
      data: [
        {
          driver_id: 'drv-busy',
          rental_id: 'rnt-10',
          reference: 'RNT-2026-00010',
          vehicle_plate: 'KA-01-AB-1234',
          starts_at: '2026-12-10T09:00:00Z',
          ends_at: '2026-12-12T09:00:00Z',
        },
      ],
    } as unknown as ReturnType<typeof driverQueries.useDriverConflicts>)

    renderWithWorkspace(
      <DriverPicker
        from="2026-12-10T09:00:00Z"
        to="2026-12-12T09:00:00Z"
        selectedId={null}
        onSelect={onSelect}
        timeZone="Asia/Kolkata"
        locale="en-IN"
      />,
    )

    const occupiedButton = screen.getByRole('button', { name: /Vikram Busy/i })
    expect(occupiedButton).toBeDisabled()
    expect(screen.getByText(/Occupied · RNT-2026-00010 \(KA-01-AB-1234\)/)).toBeInTheDocument()

    const freeButton = screen.getByRole('button', { name: /Arjun Free/i })
    expect(freeButton).toBeEnabled()
    fireEvent.click(freeButton)
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'drv-free' }))
  })

  it('creates a driver with a daily charge inside QuickDriverDialog', async () => {
    const onCreated = vi.fn()
    const mutateAsync = vi.fn().mockResolvedValue({
      id: 'drv-new',
      full_name: 'Suresh Driver',
      daily_allowance_minor: 80000,
      currency: 'INR',
      driver_type: 'chauffeur',
    })
    vi.spyOn(driverQueries, 'useCreateDriver').mockReturnValue({
      isPending: false,
      mutateAsync,
    } as unknown as ReturnType<typeof driverQueries.useCreateDriver>)

    renderWithWorkspace(<QuickDriverDialog open onOpenChange={vi.fn()} onCreated={onCreated} />)

    fireEvent.change(screen.getByLabelText(/Full name/i), { target: { value: 'Suresh Driver' } })
    fireEvent.change(screen.getByLabelText(/Daily driver rate/i), { target: { value: '800' } })
    fireEvent.click(screen.getByRole('button', { name: /Save & select driver/i }))

    await vi.waitFor(() => expect(mutateAsync).toHaveBeenCalledOnce())
    expect(mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        fullName: 'Suresh Driver',
        dailyAllowanceMinor: 80000,
        currency: 'INR',
      }),
    )
    expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ id: 'drv-new' }))
  })

  it('creates a customer inside QuickCustomerDialog and selects it immediately', async () => {
    const onCreated = vi.fn()
    const mutateAsync = vi.fn().mockResolvedValue({
      id: 'cust-new',
      organization_id: 'org-1',
      customer_type: 'individual',
      display_name: 'Meera Nair',
      first_name: 'Meera',
      last_name: 'Nair',
      company_name: null,
      email: 'meera@example.test',
      phone: '+91 98765 00000',
      secondary_phone: null,
      date_of_birth: null,
      nationality_country_code: null,
      country_code: null,
      city: 'Kochi',
      region: null,
      postal_code: null,
      address_line1: null,
      address_line2: null,
      preferred_locale: null,
      notes: null,
      created_at: '2026-12-08T00:00:00Z',
      updated_at: '2026-12-08T00:00:00Z',
      archived_at: null,
    })
    vi.spyOn(customerQueries, 'useCreateCustomer').mockReturnValue({
      isPending: false,
      mutateAsync,
    } as unknown as ReturnType<typeof customerQueries.useCreateCustomer>)
    vi.spyOn(customerQueries, 'useDuplicateCheck').mockReturnValue({
      data: [],
    } as unknown as ReturnType<typeof customerQueries.useDuplicateCheck>)

    renderWithWorkspace(<QuickCustomerDialog open onOpenChange={vi.fn()} onCreated={onCreated} />)

    expect(screen.getByLabelText(/Nationality/i)).toHaveValue('IN')
    expect(screen.getByLabelText(/Issuing country/i)).toHaveValue('IN')

    fireEvent.change(screen.getByLabelText(/First name/i), { target: { value: 'Meera' } })
    fireEvent.change(screen.getByLabelText(/Last name/i), { target: { value: 'Nair' } })
    fireEvent.change(screen.getByLabelText(/^Phone/i), { target: { value: '+91 98765 00000' } })
    fireEvent.click(screen.getByRole('button', { name: /Save & select customer/i }))

    await vi.waitFor(() => expect(mutateAsync).toHaveBeenCalledOnce())
    expect(mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        nationalityCountryCode: 'IN',
      }),
    )
    expect(onCreated).toHaveBeenCalledWith(
      expect.objectContaining({
        customer_id: 'cust-new',
        display_name: 'Meera Nair',
      }),
    )
  })

  it('attaches driving licence details and scan inside QuickCustomerDialog when provided', async () => {
    const onCreated = vi.fn()
    const mutateAsync = vi.fn().mockResolvedValue({
      id: 'cust-dl',
      organization_id: 'org-1',
      customer_type: 'individual',
      display_name: 'Salim Al Harthi',
      first_name: 'Salim',
      last_name: 'Al Harthi',
      company_name: null,
      email: null,
      phone: '+968 9123 4567',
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
      created_at: '2026-12-08T00:00:00Z',
      updated_at: '2026-12-08T00:00:00Z',
      archived_at: null,
    })
    const attachAsync = vi.fn().mockResolvedValue({
      document: {
        id: 'doc-dl-1',
        document_type: 'driver_license',
        issuing_country: 'OM',
        issued_on: '2024-05-01',
        expires_on: '2030-05-01',
        license_classes: null,
      },
      uploadError: null,
    })
    vi.spyOn(customerQueries, 'useCreateCustomer').mockReturnValue({
      isPending: false,
      mutateAsync,
    } as unknown as ReturnType<typeof customerQueries.useCreateCustomer>)
    vi.spyOn(customerQueries, 'useAttachInitialCustomerDocument').mockReturnValue({
      isPending: false,
      mutateAsync: attachAsync,
    } as unknown as ReturnType<typeof customerQueries.useAttachInitialCustomerDocument>)
    vi.spyOn(customerQueries, 'useDuplicateCheck').mockReturnValue({
      data: [],
    } as unknown as ReturnType<typeof customerQueries.useDuplicateCheck>)

    renderWithWorkspace(<QuickCustomerDialog open onOpenChange={vi.fn()} onCreated={onCreated} />, {
      locale: 'en-OM',
      currency: 'OMR',
    })

    // Asia/Muscat time zone in test workspace defaults both Nationality & Issuing country to Oman ('OM') — Arabic locale resolves 'OM'.
    fireEvent.change(screen.getByLabelText(/First name/i), { target: { value: 'Salim' } })
    fireEvent.change(screen.getByLabelText(/Driving licence number/i), {
      target: { value: 'OM-DL-7788' },
    })
    fireEvent.change(screen.getByLabelText(/Issuing country/i), {
      target: { value: 'OM' },
    })
    fireEvent.change(screen.getByLabelText(/Issued on/i), {
      target: { value: '2024-05-01' },
    })
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34])
    const file = new File([pdfBytes], 'om-dl.pdf', { type: 'application/pdf' })
    fireEvent.change(screen.getByLabelText(/Upload document/i), { target: { files: [file] } })

    await vi.waitFor(() => expect(screen.getByText('om-dl.pdf')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /Save & select customer/i }))

    await vi.waitFor(() => expect(attachAsync).toHaveBeenCalledOnce())
    const attachCall = attachAsync.mock.calls[0]?.[0] as
      | {
          customerId: string
          values: {
            documentType: string
            documentNumber: string
            issuingCountry: string | null
            issuedOn: string | null
          }
          file: File | null
        }
      | undefined
    expect(attachCall?.customerId).toBe('cust-dl')
    expect(attachCall?.values).toMatchObject({
      documentType: 'driver_license',
      documentNumber: 'OM-DL-7788',
      issuingCountry: 'OM',
      issuedOn: '2024-05-01',
    })
    expect(attachCall?.file).toBe(file)
    expect(onCreated).toHaveBeenCalledWith(
      expect.objectContaining({
        customer_id: 'cust-dl',
        has_driver_license: true,
        driver_license_id: 'doc-dl-1',
      }),
    )
  })
})

describe('ContractTermsSection dynamic layout by user language', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('shows Policies and hides Arabic terms & click-load button for non-Arabic users', () => {
    vi.spyOn(workspaceSettingsHooks, 'useOrganizationSettings').mockReturnValue({
      data: {
        organization_id: 'org-1',
        tax_enabled: true,
        tax_rate_bps: 1800,
        tax_label: 'GST',
        contract_terms: 'Standard India terms',
        contract_terms_ar: '١. شروط قديمة',
        contract_accident_excess_minor: 150000,
        fuel_policy: 'Same level',
        mileage_policy: '',
        late_return_policy: '',
        damage_policy: '',
        deposit_policy: '',
        contract_footer: '',
        terms_version: 1,
      },
    } as unknown as ReturnType<typeof workspaceSettingsHooks.useOrganizationSettings>)

    renderWithWorkspace(<ContractTermsSection canEdit />, {
      locale: 'en-IN',
      currency: 'INR',
    })

    expect(screen.getByText('Policies')).toBeInTheDocument()
    expect(screen.getByLabelText('Fuel')).toBeInTheDocument()
    expect(screen.getByText('Full terms and conditions')).toBeInTheDocument()
    expect(screen.queryByText('Arabic terms & accident excess')).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Accident excess indemnity/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Terms and conditions in Arabic/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Load standard 16/i })).not.toBeInTheDocument()
  })

  it('shows Arabic terms & accident excess and hides Policies & click-load button for Arabic users', () => {
    vi.spyOn(workspaceSettingsHooks, 'useOrganizationSettings').mockReturnValue({
      data: {
        organization_id: 'org-1',
        tax_enabled: true,
        tax_rate_bps: 500,
        tax_label: 'VAT',
        contract_terms: '',
        contract_terms_ar: '',
        contract_accident_excess_minor: 150000,
        fuel_policy: '',
        mileage_policy: '',
        late_return_policy: '',
        damage_policy: '',
        deposit_policy: '',
        contract_footer: '',
        terms_version: 1,
      },
    } as unknown as ReturnType<typeof workspaceSettingsHooks.useOrganizationSettings>)

    renderWithWorkspace(<ContractTermsSection canEdit />, {
      locale: 'ar-OM',
      currency: 'OMR',
    })

    expect(screen.getByText('Arabic terms & accident excess')).toBeInTheDocument()
    expect(screen.getByLabelText(/Accident excess indemnity \(OMR\)/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Terms and conditions in Arabic/i)).toBeInTheDocument()
    expect(screen.queryByText('Policies')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Fuel')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Load standard 16/i })).not.toBeInTheDocument()
  })
})

describe('CommissionFields payee input', () => {
  afterEach(() => {
    cleanup()
  })

  it('shows only Payee / agent name without Recipient list dropdown', () => {
    renderWithWorkspace(
      <CommissionFields
        value={emptyCommissionDraft()}
        onChange={vi.fn()}
        days={3}
        currency="INR"
        locale="en-IN"
        customerTotalMinor={30000}
      />,
    )

    expect(screen.getByLabelText('Payee / agent name')).toBeInTheDocument()
    expect(screen.queryByLabelText(/Recipient list/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Open text or auto-filled from list/i)).not.toBeInTheDocument()
  })
})

describe('AgreementMetaFields language-specific options', () => {
  afterEach(() => {
    cleanup()
  })

  it('omits Arabic labels in CDW/PAI options for non-Arabic users even when bilingual_arabic_agreement is enabled', () => {
    const { container } = renderWithWorkspace(
      <AgreementMetaFields
        value={emptyAgreementMetaDraft()}
        onChange={vi.fn()}
        currency="INR"
        hideMileageFields
      />,
      { locale: 'en-IN', currency: 'INR', planLimits: { bilingual_arabic_agreement: true } },
    )

    expect(container.textContent).not.toMatch(/[\u0600-\u06FF]/)
  })

  it('includes Arabic labels in CDW/PAI options for Arabic users', () => {
    const { container } = renderWithWorkspace(
      <AgreementMetaFields
        value={emptyAgreementMetaDraft()}
        onChange={vi.fn()}
        currency="OMR"
        hideMileageFields
      />,
      { locale: 'ar-OM', currency: 'OMR', planLimits: { bilingual_arabic_agreement: true } },
    )

    expect(container.textContent).toMatch(/مقبول/)
    expect(container.textContent).toMatch(/اعتذار/)
  })
})

describe('SignatureImageUploader', () => {
  afterEach(() => {
    cleanup()
  })

  it('provides reuse and upload-new controls without any canvas drawing pad', () => {
    const onChange = vi.fn()
    const { container } = renderWithWorkspace(
      <SignatureImageUploader
        organizationId="org-1"
        label="Agency signature"
        hint="Upload transparent image"
        savedPath="org-1/org-signature-123.png"
        value={{ mode: 'reuse', path: 'org-1/org-signature-123.png' }}
        onChange={onChange}
        reuseLabel="Reuse saved"
        uploadNewLabel="Upload new"
        uploadLabel="Upload signature"
        replaceLabel="Replace signature"
        noneLabel="None"
        savedBadgeLabel="Saved signature"
      />,
    )

    expect(container.querySelector('canvas')).toBeNull()
    expect(screen.getByRole('button', { name: /Reuse saved/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Upload new/i })).toBeInTheDocument()

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement
    expect(fileInput).not.toBeNull()
    const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'sign.png', {
      type: 'image/png',
    })
    fireEvent.change(fileInput, { target: { files: [file] } })

    expect(onChange).toHaveBeenCalledWith({ mode: 'upload', file })
  })
})

describe('RenterSignaturePad', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('captures pointer strokes on a touch-none canvas and clears back to null', () => {
    const ctxStub = {
      setTransform: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      moveTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      drawImage: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      clearRect: vi.fn(),
      lineCap: 'round',
      lineJoin: 'round',
      lineWidth: 1,
      strokeStyle: '',
      fillStyle: '',
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      ctxStub as unknown as CanvasRenderingContext2D,
    )
    const pngBlob = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' })
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      callback(pngBlob)
    })

    const onChange = vi.fn()
    const { rerender } = renderWithWorkspace(
      <RenterSignaturePad
        label="Renter signature"
        clearLabel="Clear"
        hasSignature={false}
        onChange={onChange}
      />,
    )

    const canvas = screen.getByLabelText('Renter signature')
    expect(canvas.className).toContain('touch-none')

    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 20, clientY: 30 })
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 60, clientY: 55 })
    fireEvent.pointerUp(canvas, { pointerId: 1, clientX: 90, clientY: 40 })

    expect(onChange).toHaveBeenCalledWith(pngBlob)
    expect(ctxStub.strokeStyle).toBe('#1D4ED8')
    expect(ctxStub.fillStyle).toBe('#1D4ED8')
    expect(ctxStub.lineWidth).toBeGreaterThanOrEqual(4)
    expect(ctxStub.quadraticCurveTo).toHaveBeenCalled()

    rerender(
      <RenterSignaturePad
        label="Renter signature"
        clearLabel="Clear"
        placeholderLabel="Sign inside this box"
        hasSignature
        onChange={onChange}
      />,
    )

    expect(screen.getByText('Sign inside this box')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Clear/i }))
    expect(onChange).toHaveBeenLastCalledWith(null)
  })

  it('smooths multi-point strokes into subdivided bold quadratic curves without straight line segments', () => {
    const lineWidths: number[] = []
    let currentLineWidth = 1
    const ctxStub = {
      setTransform: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      moveTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(() => {
        lineWidths.push(currentLineWidth)
      }),
      drawImage: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      clearRect: vi.fn(),
      lineCap: 'round',
      lineJoin: 'round',
      get lineWidth() {
        return currentLineWidth
      },
      set lineWidth(val: number) {
        currentLineWidth = val
      },
      strokeStyle: '',
      fillStyle: '',
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      ctxStub as unknown as CanvasRenderingContext2D,
    )
    const pngBlob = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' })
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      callback(pngBlob)
    })

    const onChange = vi.fn()
    renderWithWorkspace(
      <RenterSignaturePad label="Renter signature" hasSignature={false} onChange={onChange} />,
    )

    const canvas = screen.getByLabelText('Renter signature')
    fireEvent.pointerDown(canvas, { pointerId: 2, button: 0, clientX: 10, clientY: 80 })
    fireEvent.pointerMove(canvas, { pointerId: 2, clientX: 50, clientY: 50 })
    fireEvent.pointerMove(canvas, { pointerId: 2, clientX: 100, clientY: 70 })
    fireEvent.pointerMove(canvas, { pointerId: 2, clientX: 150, clientY: 40 })

    // Live interactive brush stays comfortable at 5px (4.0px..5.0px with 0.20 thinning).
    expect(lineWidths.length).toBeGreaterThan(0)
    expect(Math.min(...lineWidths)).toBeGreaterThanOrEqual(4)
    expect(Math.max(...lineWidths)).toBeLessThanOrEqual(5)

    const liveStrokeCount = lineWidths.length
    fireEvent.pointerUp(canvas, { pointerId: 2, clientX: 190, clientY: 60 })

    expect(onChange).toHaveBeenCalledWith(pngBlob)
    expect(ctxStub.lineTo).not.toHaveBeenCalled()
    expect(ctxStub.quadraticCurveTo).toHaveBeenCalled()
    // Exported contract PNG renders vector strokes at 7px base width so the
    // signature stays crisp and bold when scaled into the contract PDF.
    const exportWidths = lineWidths.slice(liveStrokeCount)
    expect(Math.max(...exportWidths)).toBeCloseTo(7, 1)
  })
})

describe('ExtendDialog commission recalculation preview', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('previews updated per-day agent commission when extending a booking', () => {
    vi.spyOn(rentalQueries, 'useExtendRental').mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
    } as unknown as ReturnType<typeof rentalQueries.useExtendRental>)
    vi.spyOn(rentalQueries, 'usePeriodConflicts').mockReturnValue({
      data: [],
    } as unknown as ReturnType<typeof rentalQueries.usePeriodConflicts>)

    renderWithWorkspace(
      <ExtendDialog
        open
        onOpenChange={vi.fn()}
        rentalId="rental-1"
        vehicleId="vehicle-1"
        startsAt="2028-06-01T09:00:00Z"
        currentEndsAt="2028-06-03T09:00:00Z"
        dailyRateMinor={5000}
        currency="OMR"
        locale="en-OM"
        timeZone="Asia/Muscat"
        currentBillableDays={2}
        commissionMode="per_day"
        commissionRateMinor={1000}
        commissionAmountMinor={2000}
      />,
      { locale: 'en-OM', currency: 'OMR' },
    )

    expect(
      screen.getByText(
        /Agent commission \(OMR 1\.000\/day\) updates automatically from OMR 2\.000 to OMR 3\.000\./i,
      ),
    ).toBeInTheDocument()
  })

  it('previews updated per-month agent commission when extending a monthly booking', () => {
    vi.spyOn(rentalQueries, 'useExtendRental').mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
    } as unknown as ReturnType<typeof rentalQueries.useExtendRental>)
    vi.spyOn(rentalQueries, 'usePeriodConflicts').mockReturnValue({
      data: [],
    } as unknown as ReturnType<typeof rentalQueries.usePeriodConflicts>)

    renderWithWorkspace(
      <ExtendDialog
        open
        onOpenChange={vi.fn()}
        rentalId="rental-2"
        vehicleId="vehicle-1"
        startsAt="2028-06-01T09:00:00Z"
        currentEndsAt="2028-07-01T09:00:00Z"
        dailyRateMinor={4667}
        currency="OMR"
        locale="en-OM"
        timeZone="Asia/Muscat"
        currentBillableDays={30}
        monthlyDays={30}
        commissionMode="per_month"
        commissionRateMinor={10000}
        commissionAmountMinor={10000}
      />,
      { locale: 'en-OM', currency: 'OMR' },
    )

    fireEvent.change(screen.getByLabelText(/New return date/i), {
      target: { value: '16/07/2028 13:00' },
    })

    expect(
      screen.getByText(
        /Agent commission \(OMR 10\.000\/month\) updates automatically from OMR 10\.000 to OMR 15\.000\./i,
      ),
    ).toBeInTheDocument()
  })

  it('auto-calculates and submits scaled allowed KM when extending a capped booking', async () => {
    const mutateAsync = vi.fn().mockResolvedValue({})
    vi.spyOn(rentalQueries, 'useExtendRental').mockReturnValue({
      mutateAsync,
      isPending: false,
    } as unknown as ReturnType<typeof rentalQueries.useExtendRental>)
    vi.spyOn(rentalQueries, 'usePeriodConflicts').mockReturnValue({
      data: [],
    } as unknown as ReturnType<typeof rentalQueries.usePeriodConflicts>)

    renderWithWorkspace(
      <ExtendDialog
        open
        onOpenChange={vi.fn()}
        rentalId="rental-km"
        vehicleId="vehicle-1"
        startsAt="2028-06-01T10:31:00Z"
        currentEndsAt="2028-06-02T10:31:00Z"
        dailyRateMinor={7000}
        currency="OMR"
        locale="en-OM"
        timeZone="Asia/Muscat"
        currentBillableDays={1}
        kmsAllowed={200}
        ratePlan="daily"
        distanceUnit="km"
      />,
      { locale: 'en-OM', currency: 'OMR' },
    )

    const allowedInput = screen.getByLabelText<HTMLInputElement>(/Allowed KM/i)
    expect(allowedInput.value).toBe('400')
    expect(screen.getByText(/200 km → 400 km/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^Extend$/i }))
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledOnce())
    expect(mutateAsync.mock.calls[0]?.[0]).toMatchObject({
      additionalDays: 1,
      kmsAllowed: 400,
    })
  })
})

describe('ContractPanel workflow modes', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  const mockContract = {
    id: 'contract-1',
    organization_id: 'org-1',
    rental_id: 'rental-1',
    version: 1,
    contract_number: 'RNT-2028-00007',
    status: 'issued' as const,
    issued_at: '2028-06-01T09:00:00Z',
    issued_by: null,
    terms_version: 1,
    signed_at: null,
    renter_signature_name: null,
    renter_signature_path: null,
    agency_signature_name: null,
    agency_signature_path: null,
    agency_seal_path: null,
    pdf_path: null,
    pdf_generated_at: null,
    pdf_byte_size: null,
    pdf_sha256: null,
    superseded_at: null,
    supersede_reason: null,
    created_at: '2028-06-01T09:00:00Z',
    updated_at: '2028-06-01T09:00:00Z',
    snapshot: {
      contract_number: 'RNT-2028-00007',
      version: 1,
      issued_at: '2028-06-01T09:00:00Z',
      agency: { name: 'Test Agency' },
      renter: { id: 'cust-1', display_name: 'Amina Tazi' },
      vehicle: { id: 'veh-1', make: 'Peugeot', model: '208', registration_plate: 'RNT-001' },
      rental: { starts_at: '2028-06-01T09:00:00Z', ends_at: '2028-06-05T09:00:00Z' },
      pricing: { currency: 'EUR', total_minor: 24000 },
      lines: [],
    },
  }

  function stubContractPanelQueries() {
    vi.spyOn(rentalQueries, 'useRentalContracts').mockReturnValue({
      data: [mockContract],
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof rentalQueries.useRentalContracts>)
    vi.spyOn(rentalQueries, 'useIssueContract').mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
    } as unknown as ReturnType<typeof rentalQueries.useIssueContract>)
    vi.spyOn(rentalQueries, 'useSignContract').mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
    } as unknown as ReturnType<typeof rentalQueries.useSignContract>)
  }

  it('hides Issue/Reissue and shows Closed status and Reopen agreement in default auto-generated mode', () => {
    stubContractPanelQueries()
    const onReopen = vi.fn()

    renderWithWorkspace(
      <ContractPanel
        rentalId="rental-1"
        organizationId="org-1"
        canIssue
        canIssueReason=""
        locale="en"
        timeZone="UTC"
        rentalStatus="completed"
        onReopen={onReopen}
      />,
      { planLimits: {} },
    )

    expect(screen.queryByRole('button', { name: /Issue contract|Reissue/i })).toBeNull()
    expect(screen.getByText('Closed')).toBeInTheDocument()
    expect(screen.queryByText('v1')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /Reopen agreement/i }))
    expect(onReopen).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: /Delete/i })).toBeNull()
  })

  it('shows Issue/Reissue, version number, and Issued status when versioned_contracts is enabled', () => {
    stubContractPanelQueries()

    renderWithWorkspace(
      <ContractPanel
        rentalId="rental-1"
        organizationId="org-1"
        canIssue
        canIssueReason=""
        locale="en"
        timeZone="UTC"
        rentalStatus="active"
      />,
      { planLimits: { versioned_contracts: true } },
    )

    expect(screen.getByRole('button', { name: /Reissue/i })).toBeInTheDocument()
    expect(screen.getByText('v1')).toBeInTheDocument()
    expect(screen.getByText('Issued')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Delete/i })).toBeNull()
  })

  it('lets staff view an issued contract and share its PDF without downloading', async () => {
    stubContractPanelQueries()
    const fakeBlob = new Blob(['%PDF-1.4'], { type: 'application/pdf' })
    const renderSpy = vi
      .spyOn(contractStorage, 'resolveAndRenderContractPdf')
      .mockResolvedValue(fakeBlob)
    vi.spyOn(contractStorage, 'storeContractPdf').mockResolvedValue('org-1/rental-1/c.pdf')
    const downloadSpy = vi.spyOn(pdfAssets, 'downloadPdfBlob')
    const shareSpy = vi.spyOn(pdfAssets, 'sharePdfBlob').mockResolvedValue('shared')

    renderWithWorkspace(
      <ContractPanel
        rentalId="rental-1"
        organizationId="org-1"
        canIssue
        canIssueReason=""
        locale="en"
        timeZone="UTC"
        rentalStatus="active"
      />,
      { planLimits: { pdf_contracts: true } },
    )

    fireEvent.click(screen.getByRole('button', { name: 'View' }))
    expect(screen.getByText(/Rental Agreement/i)).toBeInTheDocument()
    expect(screen.getAllByText('Amina Tazi').length).toBeGreaterThan(0)
    expect(downloadSpy).not.toHaveBeenCalled()

    const closeButtons = screen.getAllByRole('button', { name: 'Close' })
    fireEvent.click(closeButtons[closeButtons.length - 1]!)

    fireEvent.click(screen.getByRole('button', { name: 'Share PDF' }))
    await waitFor(() => {
      expect(renderSpy).toHaveBeenCalledTimes(1)
      expect(shareSpy).toHaveBeenCalledWith(
        fakeBlob,
        'RNT-2028-00007.pdf',
        expect.objectContaining({ title: 'Contract RNT-2028-00007' }),
      )
    })
    expect(downloadSpy).not.toHaveBeenCalled()
  })
})

describe('EditAgreementDialog', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('lets staff edit customer, days/dates, and rate with live balance preview and saves', async () => {
    const mutateAsync = vi.fn().mockResolvedValue({ id: 'rental-1' })
    const onOpenChange = vi.fn()
    vi.spyOn(rentalQueries, 'useUpdateRentalAgreement').mockReturnValue({
      mutateAsync,
      isPending: false,
    } as unknown as ReturnType<typeof rentalQueries.useUpdateRentalAgreement>)
    vi.spyOn(rentalQueries, 'usePeriodConflicts').mockReturnValue({
      data: [],
    } as unknown as ReturnType<typeof rentalQueries.usePeriodConflicts>)
    vi.spyOn(customerQueries, 'useCustomerList').mockReturnValue({
      data: {
        rows: [
          {
            customer_id: 'cust-1',
            display_name: 'Amira Saleh',
          },
          {
            customer_id: 'cust-2',
            display_name: 'Tariq Nasser',
          },
        ],
      },
      isPending: false,
    } as unknown as ReturnType<typeof customerQueries.useCustomerList>)

    renderWithWorkspace(
      <EditAgreementDialog
        open
        onOpenChange={onOpenChange}
        rentalId="rental-1"
        vehicleId="vehicle-1"
        customerId="cust-1"
        startsAt="2028-06-01T09:00:00Z"
        endsAt="2028-06-03T09:00:00Z"
        ratePlan="daily"
        dailyRateMinor={5000}
        monthlyRateMinor={null}
        extrasMinor={0}
        nonBaseDiscountMinor={0}
        taxRateBps={0}
        taxableExtrasNetMinor={0}
        amountPaidMinor={4000}
        currency="OMR"
        locale="en-OM"
        timeZone="Asia/Muscat"
      />,
      { locale: 'en-OM', currency: 'OMR' },
    )

    fireEvent.change(screen.getByLabelText(/Customer/i), { target: { value: 'cust-2' } })
    fireEvent.change(screen.getByLabelText(/^Days$/i), { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText(/Daily rate/i), { target: { value: '6' } })

    expect(screen.getAllByText('OMR 18.000')).toHaveLength(2)
    expect(screen.getByText('OMR 14.000')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Save changes/i }))

    await vi.waitFor(() => expect(mutateAsync).toHaveBeenCalledOnce())
    expect(mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        customerId: 'cust-2',
        dailyRateMinor: 6000,
      }),
    )
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})

describe('PassCreditNoteDialog', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('creates a linked credit note and discount line item at the end of a contract', async () => {
    const addChargeAsync = vi.fn().mockResolvedValue({ id: 'line-cn-1' })
    const createInvoiceAsync = vi.fn().mockResolvedValue({ id: 'inv-cn-1' })
    const onOpenChange = vi.fn()

    vi.spyOn(rentalQueries, 'useAddCharge').mockReturnValue({
      mutateAsync: addChargeAsync,
      isPending: false,
    } as unknown as ReturnType<typeof rentalQueries.useAddCharge>)
    vi.spyOn(financeQueries, 'useInvoices').mockReturnValue({
      data: [],
    } as unknown as ReturnType<typeof financeQueries.useInvoices>)
    vi.spyOn(financeQueries, 'useCreateInvoice').mockReturnValue({
      mutateAsync: createInvoiceAsync,
      isPending: false,
    } as unknown as ReturnType<typeof financeQueries.useCreateInvoice>)
    vi.spyOn(workspaceSettingsHooks, 'useOrganizationSettings').mockReturnValue({
      data: null,
    } as unknown as ReturnType<typeof workspaceSettingsHooks.useOrganizationSettings>)

    renderWithWorkspace(
      <MemoryRouter>
        <PassCreditNoteDialog
          open
          onOpenChange={onOpenChange}
          rentalId="rental-1"
          rentalReference="RNT-2028-00010"
          customerId="cust-1"
          vehiclePlate="OM-100"
          customerName="Amira Saleh"
          currency="OMR"
          locale="en-OM"
          timeZone="Asia/Muscat"
          totalMinor={18000}
          amountPaidMinor={18000}
          preTaxNetMinor={18000}
          taxRateBps={0}
          taxLabel={null}
          lineCount={1}
          createFormalCreditNote
        />
      </MemoryRouter>,
      { locale: 'en-OM', currency: 'OMR' },
    )

    fireEvent.change(screen.getByLabelText(/Credit amount/i), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: /Pass credit note/i }))

    await vi.waitFor(() => expect(createInvoiceAsync).toHaveBeenCalledOnce())
    expect(addChargeAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'discount',
        unitAmountMinor: -3000,
        amountMinor: -3000,
      }),
    )
    expect(createInvoiceAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        rentalId: 'rental-1',
        customerId: 'cust-1',
        documentType: 'credit_note',
        totalMinor: 3000,
        rentalLineItemId: 'line-cn-1',
      }),
    )
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})

describe('VehicleCheckReportEditor and bilingual handover gating', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('places —, X, and 0 marks at exact tapped spots on the car without filling whole panels', () => {
    let latest = emptyVehicleCheckReport()

    function Harness() {
      const [report, setReport] = useState(emptyVehicleCheckReport())
      return (
        <VehicleCheckReportEditor
          value={report}
          onChange={(next) => {
            latest = next
            setReport(next)
          }}
          mode="full"
        />
      )
    }

    renderWithWorkspace(<Harness />)

    // In full mode, starts on OUT tab and only shows the OUT diagram
    const outSvg = screen.getByRole('img', { name: 'OUT vehicle inspection diagram' })
    expect(outSvg).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'IN vehicle inspection diagram' })).toBeNull()

    // Mock 1:1 bounding box matching 100 x 136 SVG viewBox for exact coordinate assertions.
    vi.spyOn(outSvg, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 100,
      height: 136,
      right: 100,
      bottom: 136,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })

    // Tap the front-right corner of the bumper with Scratch (—)
    fireEvent.click(outSvg, { clientX: 74, clientY: 18 })
    expect(latest.out_marks).toHaveLength(1)
    expect(latest.out_marks[0]).toEqual({
      kind: 'scratch',
      points: [
        { x: 69.5, y: 18 },
        { x: 78.5, y: 18 },
      ],
    })
    expect(screen.getByText('Front bumper (Right)')).toBeInTheDocument()

    // Switch to Dent (X) and tap the front-left corner of the bumper — both stay cleanly
    fireEvent.click(screen.getByRole('button', { name: 'Dent (X)' }))
    fireEvent.click(outSvg, { clientX: 26, clientY: 19 })
    expect(latest.out_marks).toHaveLength(2)
    expect(latest.out_marks[1]).toEqual({ kind: 'dent', x: 26, y: 19 })
    expect(screen.getByText('Front bumper (Left)')).toBeInTheDocument()

    // Switch to Missing (0) and tap Rear-left wheel
    fireEvent.click(screen.getByRole('button', { name: 'Missing (0)' }))
    fireEvent.click(outSvg, { clientX: 20, clientY: 104 })
    expect(latest.out_marks).toHaveLength(3)
    expect(latest.out_marks[2]).toEqual({ kind: 'missing', x: 20, y: 104 })

    // Erase only the front-left dent by tapping near it with the Clear tool
    const clearButtons = screen.getAllByRole('button', { name: 'Clear' })
    fireEvent.click(clearButtons[0]!)
    fireEvent.click(outSvg, { clientX: 27, clientY: 19 })
    expect(latest.out_marks).toHaveLength(2)
    expect(screen.queryByText('Front bumper (Left)')).toBeNull()
    expect(screen.getByText('Front bumper (Right)')).toBeInTheDocument()

    // Remove the missing mark via chip button
    fireEvent.click(screen.getByRole('button', { name: 'Remove mark on Rear-left wheel' }))
    expect(latest.out_marks).toHaveLength(1)

    // Switch to IN tab and copy OUT marks in one tap
    fireEvent.click(screen.getByRole('tab', { name: /IN \(Check-in\)/i }))
    expect(screen.getByRole('img', { name: 'IN vehicle inspection diagram' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Same as OUT' }))
    expect(latest.in_marks).toHaveLength(1)

    // Switch back to OUT and clear all OUT marks
    fireEvent.click(screen.getByRole('tab', { name: /OUT \(Check-out\)/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Clear OUT' }))
    expect(latest.out_marks).toHaveLength(0)
  })

  it('shows only phase-relevant inspection diagrams inside HandoverDialog and enforces bilingual_om template gating', () => {
    expect(isBilingualContractTemplateActive('bilingual_om', true)).toBe(true)
    expect(isBilingualContractTemplateActive('standard', true)).toBe(false)
    expect(isBilingualContractTemplateActive('classic_corporate', true)).toBe(false)
    expect(isBilingualContractTemplateActive('compact_desk', true)).toBe(false)
    expect(isBilingualContractTemplateActive(undefined, false)).toBe(false)

    vi.spyOn(rentalQueries, 'useCheckOutRental').mockReturnValue({
      isPending: false,
      mutateAsync: vi.fn(),
    } as unknown as ReturnType<typeof rentalQueries.useCheckOutRental>)
    vi.spyOn(rentalQueries, 'useCheckInRental').mockReturnValue({
      isPending: false,
      mutateAsync: vi.fn(),
    } as unknown as ReturnType<typeof rentalQueries.useCheckInRental>)

    renderWithWorkspace(
      <HandoverDialog
        open
        onOpenChange={vi.fn()}
        rentalId="rental-1"
        phase="pickup"
        timeZone="Asia/Muscat"
        distanceUnit="km"
        currentOdometer={1200}
        showVehicleCheckReport={false}
      />,
    )

    expect(screen.queryByRole('img', { name: 'OUT vehicle inspection diagram' })).toBeNull()
    cleanup()

    renderWithWorkspace(
      <HandoverDialog
        open
        onOpenChange={vi.fn()}
        rentalId="rental-1"
        phase="pickup"
        timeZone="Asia/Muscat"
        distanceUnit="km"
        currentOdometer={1200}
        showVehicleCheckReport
      />,
    )

    expect(screen.getByRole('img', { name: 'OUT vehicle inspection diagram' })).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'IN vehicle inspection diagram' })).toBeNull()
    cleanup()

    renderWithWorkspace(
      <HandoverDialog
        open
        onOpenChange={vi.fn()}
        rentalId="rental-1"
        phase="return"
        timeZone="Asia/Muscat"
        distanceUnit="km"
        currentOdometer={1200}
        showVehicleCheckReport
        initialVehicleCheckReport={{
          out_marks: [{ kind: 'dent', x: 50, y: 19 }],
          in_marks: [],
          checklist: [false, false, false, false, false],
        }}
      />,
    )

    expect(screen.getByRole('img', { name: 'IN vehicle inspection diagram' })).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'OUT vehicle inspection diagram' })).toBeNull()
    expect(screen.getByText(/1 area\(s\) marked at check-out/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Same as OUT' })).toBeInTheDocument()
  })

  it('blocks hand-over inside HandoverDialog when vehicle has an open non-revenue movement and links to close it', () => {
    vi.spyOn(rentalQueries, 'useCheckOutRental').mockReturnValue({
      isPending: false,
      mutateAsync: vi.fn(),
    } as unknown as ReturnType<typeof rentalQueries.useCheckOutRental>)
    vi.spyOn(rentalQueries, 'useCheckInRental').mockReturnValue({
      isPending: false,
      mutateAsync: vi.fn(),
    } as unknown as ReturnType<typeof rentalQueries.useCheckInRental>)

    renderWithWorkspace(
      <MemoryRouter>
        <HandoverDialog
          open
          onOpenChange={vi.fn()}
          rentalId="rental-1"
          phase="pickup"
          timeZone="Asia/Muscat"
          distanceUnit="km"
          currentOdometer={1200}
          openMovement={{
            id: 'mov-99',
            operator_name: 'Workshop Driver',
            started_at: '2026-12-17T08:00:00Z',
          }}
          movementCloseHref="/vehicle-movements/mov-99/edit?action=return&returnTo=%2Frentals%2Frental-1"
        />
      </MemoryRouter>,
    )

    expect(screen.getByText('Open non-revenue movement')).toBeInTheDocument()
    expect(screen.getByText(/Workshop Driver/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Close movement/i })).toHaveAttribute(
      'href',
      '/vehicle-movements/mov-99/edit?action=return&returnTo=%2Frentals%2Frental-1',
    )
    expect(screen.getByRole('button', { name: 'Hand over' })).toBeDisabled()
  })

  it('syncs refreshed currentOdometer into HandoverDialog when untouched, without overwriting manual edits', () => {
    vi.spyOn(rentalQueries, 'useCheckOutRental').mockReturnValue({
      isPending: false,
      mutateAsync: vi.fn(),
    } as unknown as ReturnType<typeof rentalQueries.useCheckOutRental>)
    vi.spyOn(rentalQueries, 'useCheckInRental').mockReturnValue({
      isPending: false,
      mutateAsync: vi.fn(),
    } as unknown as ReturnType<typeof rentalQueries.useCheckInRental>)

    function Harness() {
      const [currentOdometer, setCurrentOdometer] = useState(153599)
      return (
        <>
          <button type="button" onClick={() => setCurrentOdometer(153831)}>
            Refresh to 153831
          </button>
          <button type="button" onClick={() => setCurrentOdometer(153850)}>
            Refresh to 153850
          </button>
          <HandoverDialog
            open
            onOpenChange={vi.fn()}
            rentalId="rental-1"
            phase="pickup"
            timeZone="Asia/Muscat"
            distanceUnit="km"
            currentOdometer={currentOdometer}
          />
        </>
      )
    }

    renderWithWorkspace(<Harness />)

    expect(screen.getByLabelText(/Odometer/i)).toHaveValue('153599')

    fireEvent.click(screen.getByText('Refresh to 153831'))
    expect(screen.getByLabelText(/Odometer/i)).toHaveValue('153831')
    expect(screen.getByText(/Last recorded: 153,831 km/i)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/Odometer/i), { target: { value: '153900' } })
    fireEvent.click(screen.getByText('Refresh to 153850'))
    expect(screen.getByLabelText(/Odometer/i)).toHaveValue('153900')
  })

  it('marks returning IN damages and fresh replacement OUT damages separately only when bilingual contract is active', async () => {
    const swapMutate = vi.fn().mockResolvedValue({})
    const issueMutate = vi.fn().mockResolvedValue({})
    const uploadMutate = vi.fn().mockResolvedValue({})

    vi.spyOn(rentalQueries, 'useSwapVehicle').mockReturnValue({
      isPending: false,
      mutateAsync: swapMutate,
    } as unknown as ReturnType<typeof rentalQueries.useSwapVehicle>)
    vi.spyOn(rentalQueries, 'useIssueContract').mockReturnValue({
      isPending: false,
      mutateAsync: issueMutate,
    } as unknown as ReturnType<typeof rentalQueries.useIssueContract>)
    vi.spyOn(rentalQueries, 'useUploadConditionPhoto').mockReturnValue({
      isPending: false,
      mutateAsync: uploadMutate,
    } as unknown as ReturnType<typeof rentalQueries.useUploadConditionPhoto>)
    vi.spyOn(rentalQueries, 'useAvailableVehicles').mockReturnValue({
      isPending: false,
      isError: false,
      data: ['veh-2'],
    } as unknown as ReturnType<typeof rentalQueries.useAvailableVehicles>)
    vi.spyOn(vehicleQueries, 'useVehicleList').mockReturnValue({
      isPending: false,
      isError: false,
      data: {
        rows: [
          {
            vehicle_id: 'veh-2',
            organization_id: 'org-1',
            make: 'Toyota',
            model: 'Corolla',
            model_year: 2026,
            registration_plate: '5511-AB',
            odometer: 4200,
            fuel_percent: 90,
            daily_rate_minor: 15_000,
            monthly_rate_minor: null,
            currency: 'OMR',
            status: 'available',
            archived_at: null,
          },
        ],
        totalCount: 1,
      },
    } as unknown as ReturnType<typeof vehicleQueries.useVehicleList>)

    renderWithWorkspace(
      <ReplaceVehicleDialog
        open
        onOpenChange={vi.fn()}
        rentalId="rental-1"
        currentVehicleLabel="Nissan Sunny · 1234-AA"
        currentLegOdometerOut={1200}
        endsAt="2028-06-05T09:00:00Z"
        timeZone="Asia/Muscat"
        distanceUnit="km"
        locale="en"
        showVehicleCheckReport
        initialVehicleCheckReport={{
          out_marks: [{ kind: 'dent', x: 50, y: 19 }],
          in_marks: [],
          checklist: [true, false, false, false, false],
        }}
      />,
    )

    // Returning vehicle section renders IN diagram (without OUT diagram)
    expect(screen.getByRole('img', { name: 'IN vehicle inspection diagram' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Rear bumper' }))

    // Pick replacement vehicle
    fireEvent.click(screen.getByRole('button', { name: /Toyota Corolla/i }))

    // Replacement KM reading, prefilled fuel out, condition notes, photo upload, and fresh OUT Vehicle Check Report appear
    const odoOutInput = screen.getByLabelText(/Replacement odometer out \(km\)/i)
    expect(odoOutInput).toHaveValue('4200')
    expect(screen.getByLabelText(/Replacement fuel out/i)).toHaveValue('90')
    fireEvent.change(odoOutInput, { target: { value: '4210' } })

    const conditionInput = screen.getByLabelText(/Replacement vehicle condition/i)
    fireEvent.change(conditionInput, { target: { value: 'Clean body, minor rear scuff' } })

    expect(screen.getAllByRole('button', { name: 'Add photos' })).toHaveLength(2)
    expect(screen.getByRole('img', { name: 'OUT vehicle inspection diagram' })).toBeInTheDocument()
    // Replacement diagram starts clean — only the newly tapped Front bumper mark is placed on it
    const frontBumperButtons = screen.getAllByRole('button', { name: 'Front bumper' })
    fireEvent.click(frontBumperButtons[frontBumperButtons.length - 1]!)

    fireEvent.click(screen.getByRole('button', { name: 'Confirm replacement' }))

    await waitFor(() => expect(swapMutate).toHaveBeenCalledTimes(1))
    expect(swapMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        replacementVehicleId: 'veh-2',
        newOdometerOut: 4210,
        newFuelOut: 90,
        notes: 'Condition (5511-AB): Clean body, minor rear scuff',
        updateCheckReport: true,
        oldCheckReport: {
          out_marks: [{ kind: 'dent', x: 50, y: 19 }],
          in_marks: [
            {
              kind: 'scratch',
              points: [
                { x: 45.5, y: 117 },
                { x: 54.5, y: 117 },
              ],
            },
          ],
          checklist: [true, false, false, false, false],
        },
        newCheckReport: {
          out_marks: [
            {
              kind: 'scratch',
              points: [
                { x: 45.5, y: 19 },
                { x: 54.5, y: 19 },
              ],
            },
          ],
          in_marks: [],
          checklist: [false, false, false, false, false],
        },
      }),
    )
  })

  it('hides vehicle damage check report inside ReplaceVehicleDialog when bilingual contract is not active', async () => {
    const swapMutate = vi.fn().mockResolvedValue({})
    vi.spyOn(rentalQueries, 'useSwapVehicle').mockReturnValue({
      isPending: false,
      mutateAsync: swapMutate,
    } as unknown as ReturnType<typeof rentalQueries.useSwapVehicle>)
    vi.spyOn(rentalQueries, 'useIssueContract').mockReturnValue({
      isPending: false,
      mutateAsync: vi.fn().mockResolvedValue({}),
    } as unknown as ReturnType<typeof rentalQueries.useIssueContract>)
    vi.spyOn(rentalQueries, 'useUploadConditionPhoto').mockReturnValue({
      isPending: false,
      mutateAsync: vi.fn().mockResolvedValue({}),
    } as unknown as ReturnType<typeof rentalQueries.useUploadConditionPhoto>)
    vi.spyOn(rentalQueries, 'useAvailableVehicles').mockReturnValue({
      isPending: false,
      isError: false,
      data: ['veh-2'],
    } as unknown as ReturnType<typeof rentalQueries.useAvailableVehicles>)
    vi.spyOn(vehicleQueries, 'useVehicleList').mockReturnValue({
      isPending: false,
      isError: false,
      data: {
        rows: [
          {
            vehicle_id: 'veh-2',
            organization_id: 'org-1',
            make: 'Toyota',
            model: 'Corolla',
            model_year: 2026,
            registration_plate: '5511-AB',
            odometer: 4200,
            fuel_percent: 80,
            daily_rate_minor: 15_000,
            monthly_rate_minor: null,
            currency: 'OMR',
            status: 'available',
            archived_at: null,
          },
        ],
        totalCount: 1,
      },
    } as unknown as ReturnType<typeof vehicleQueries.useVehicleList>)

    renderWithWorkspace(
      <ReplaceVehicleDialog
        open
        onOpenChange={vi.fn()}
        rentalId="rental-1"
        currentVehicleLabel="Nissan Sunny · 1234-AA"
        currentLegOdometerOut={1200}
        endsAt="2028-06-05T09:00:00Z"
        timeZone="Asia/Muscat"
        distanceUnit="km"
        locale="en"
        showVehicleCheckReport={false}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /Toyota Corolla/i }))
    expect(screen.queryByRole('img', { name: 'IN vehicle inspection diagram' })).toBeNull()
    expect(screen.queryByRole('img', { name: 'OUT vehicle inspection diagram' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Confirm replacement' }))
    await waitFor(() => expect(swapMutate).toHaveBeenCalledTimes(1))
    expect(swapMutate.mock.calls[0]?.[0]).not.toHaveProperty('updateCheckReport')
  })
})
