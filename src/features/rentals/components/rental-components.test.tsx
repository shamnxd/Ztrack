import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ToastProvider } from '@/components/ui'
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '@/features/workspace/workspace-context'
import { AppError } from '@/lib/supabase/errors'
import type { Organization, OrganizationMember, RentalBoardEntry } from '@/types/database'

import * as rentalQueries from '../queries'
import { quoteFromLines, type QuoteLine } from '../pricing'
import { HandoverDialog } from './HandoverDialog'
import { PaymentDialog } from './PaymentDialog'
import { PaymentsPanel } from './PaymentsPanel'
import { QuoteSummary } from './QuoteSummary'
import { RentalCardList } from './RentalCardList'
import { RentalTable } from './RentalTable'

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

    const link = screen.getByRole('link')
    expect(link).toHaveAttribute('href', '/rentals/rental-1')
    expect(within(link).getByText('Amina Tazi')).toBeInTheDocument()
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
})

function renderWithWorkspace(ui: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const value: WorkspaceContextValue = {
    status: 'ready',
    memberships: [],
    organization: {
      id: 'org-1',
      name: 'Test Agency',
      default_currency: 'INR',
      locale: 'en-IN',
      time_zone: 'Asia/Kolkata',
    } as unknown as Organization,
    membership: { role: 'owner' } as unknown as OrganizationMember,
    role: 'owner',
    planSelected: true,
    planLimits: {},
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
})
