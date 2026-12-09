import {
  ArrowLeft,
  CalendarClock,
  Check,
  MoreHorizontal,
  Plus,
  Repeat,
  RotateCcw,
  Trash2,
  UserRound,
  Wallet,
  XCircle,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { customerDetailPath, driverEditPath, paths, vehicleDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Field,
  Input,
  PageHeader,
  Skeleton,
  useToast,
} from '@/components/ui'
import { RentalCostPanel } from '@/features/expenses/components/RentalCostPanel'
import { INVOICE_STATUS_LABELS, INVOICE_STATUS_TONES } from '@/features/finance/invoices'
import { useInvoices } from '@/features/finance/queries'
import { AddChargeForm } from '@/features/rentals/components/AddChargeForm'
import { ConditionPhotos } from '@/features/rentals/components/ConditionPhotos'
import { ContractPanel } from '@/features/rentals/components/ContractPanel'
import { ExtendDialog } from '@/features/rentals/components/ExtendDialog'
import { HandoverDialog } from '@/features/rentals/components/HandoverDialog'
import { PaymentDialog } from '@/features/rentals/components/PaymentDialog'
import { PaymentsPanel } from '@/features/rentals/components/PaymentsPanel'
import { QuoteSummary } from '@/features/rentals/components/QuoteSummary'
import {
  OverdueBadge,
  PaymentStatusBadge,
  RentalStatusBadge,
} from '@/features/rentals/components/RentalBadges'
import { SubstituteVehicleDialog } from '@/features/rentals/components/SubstituteVehicleDialog'
import {
  ACTION_LABELS,
  RENTAL_STATUS_DESCRIPTIONS,
  actionState,
  primaryAction,
  type RentalAction,
} from '@/features/rentals/lifecycle'
import { quoteFromRows } from '@/features/rentals/pricing'
import {
  useAddCharge,
  useCancelRental,
  useCompleteRental,
  useConfirmRental,
  useDeleteRental,
  useRemoveCharge,
  useRental,
  useRentalBoardEntry,
  useRentalDrivers,
  useRentalLineItems,
  useRentalUsage,
} from '@/features/rentals/queries'
import { TOLL_STATUS_LABELS, TOLL_STATUS_TONES } from '@/features/tolls/domain'
import { useTollsAndFines } from '@/features/tolls/queries'
import { useDistanceUnit } from '@/features/workspace/useOrganizationSettings'
import {
  useOrganization,
  usePermission,
  usePlanFeature,
} from '@/features/workspace/workspace-context'
import { formatDateTime } from '@/lib/datetime/format'
import { formatMoney } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import { cn } from '@/lib/utils/cn'

type RentalDetailTab = 'overview' | 'money' | 'photos' | 'documents'

const RENTAL_DETAIL_TABS: ReadonlyArray<{ id: RentalDetailTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'money', label: 'Money' },
  { id: 'photos', label: 'Photos' },
  { id: 'documents', label: 'Documents' },
]

/**
 * One rental contract, and everything the desk does to it.
 *
 * The actions offered are the ones the lifecycle actually allows in the current
 * state; the rest are shown disabled with the reason, rather than hidden. A
 * button that vanishes teaches nobody anything, and "why can't I complete
 * this?" is the question the desk actually has.
 */
export function RentalDetailPage() {
  const { rentalId } = useParams<{ rentalId: string }>()
  const organization = useOrganization()
  const distanceUnit = useDistanceUnit()
  const navigate = useNavigate()
  const toast = useToast()

  const canUpdate = usePermission('rentals.update')
  const canDelete = usePermission('rentals.delete')
  const canRecordPayment = usePermission('payments.create')
  const canVoidPayment = usePermission('payments.delete')
  const canManagePhotos = usePermission('rentals.update')
  const canRemovePhotos = usePermission('rentals.delete')
  const canViewExpenses = usePermission('expenses.view')
  const canRecordExpense = usePermission('expenses.create')
  const canViewInvoices = usePermission('invoices.view')
  const canCreateInvoices = usePermission('invoices.create')
  const canViewTolls = usePermission('tolls.view')
  const canCreateTolls = usePermission('tolls.create')
  const canViewPayments = usePermission('payments.view')

  const hasExpenses = usePlanFeature('expenses')
  const hasInvoices = usePlanFeature('invoices')
  const hasTolls = usePlanFeature('tolls_and_fines')
  const hasAr = usePlanFeature('accounts_receivable')

  const invoicesQuery = useInvoices()
  const tollsQuery = useTollsAndFines()

  const rentalQuery = useRental(rentalId)
  const boardQuery = useRentalBoardEntry(rentalId)
  const linesQuery = useRentalLineItems(rentalId)
  const driversQuery = useRentalDrivers(rentalId)
  const usageQuery = useRentalUsage(rentalId)

  const confirmRental = useConfirmRental(rentalId ?? '')
  const completeRental = useCompleteRental(rentalId ?? '')
  const cancelRental = useCancelRental(rentalId ?? '')
  const addCharge = useAddCharge(rentalId ?? '')
  const removeCharge = useRemoveCharge()
  const deleteRental = useDeleteRental()

  const [handover, setHandover] = useState<'pickup' | 'return' | null>(null)
  const [payment, setPayment] = useState<
    'charge' | 'deposit' | 'refund-deposit' | 'refund-charge' | 'retain-deposit' | null
  >(null)
  const [isExtending, setIsExtending] = useState(false)
  const [isSubstituting, setIsSubstituting] = useState(false)
  const [isCancelling, setIsCancelling] = useState(false)
  const [isCompletingConfirm, setIsCompletingConfirm] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [cancelReason, setCancelReason] = useState('')
  const [mobileTab, setMobileTab] = useState<RentalDetailTab>('overview')
  const [showAddCharge, setShowAddCharge] = useState(false)

  const rental = rentalQuery.data
  const board = boardQuery.data
  const lines = useMemo(() => linesQuery.data ?? [], [linesQuery.data])
  const drivers = driversQuery.data ?? []

  const locale = organization.locale
  const timeZone = organization.time_zone
  const when = (iso: string) => formatDateTime(new Date(iso), { locale, timeZone })

  const quote = useMemo(
    () =>
      quoteFromRows(
        lines,
        rental?.currency ?? organization.default_currency,
        rental?.tax_rate_bps ?? 0,
      ),
    [lines, rental?.currency, rental?.tax_rate_bps, organization.default_currency],
  )

  if (rentalQuery.isError) {
    return (
      <Card>
        <ErrorState error={rentalQuery.error} onRetry={() => void rentalQuery.refetch()} />
      </Card>
    )
  }

  if (!rental || !rentalId) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Card>
          <CardBody className="space-y-3">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
          </CardBody>
        </Card>
      </div>
    )
  }

  const snapshot = {
    status: rental.status,
    hasPrimaryDriver: drivers.some((driver) => driver.driver_role === 'primary'),
    returnedAt: rental.returned_at,
    depositHeldMinor: rental.deposit_held_minor,
    balanceDueMinor: rental.balance_due_minor,
  }

  const state = (action: RentalAction) => actionState(action, snapshot)
  const next = primaryAction(snapshot)

  const hasMissingAgreedDeposit = rental.deposit_minor > 0 && rental.deposit_held_minor === 0

  const executeComplete = async () => {
    try {
      await completeRental.mutateAsync()
      setIsCompletingConfirm(false)
      toast.success('Rental completed', 'The vehicle is back in the fleet.')
    } catch (error) {
      toast.error('Could not do that', toErrorMessage(error))
    }
  }

  const runPrimary = async () => {
    try {
      if (next === 'confirm') {
        await confirmRental.mutateAsync()
        toast.success('Reservation confirmed', 'The vehicle is now held for these dates.')
      } else if (next === 'check-out') {
        setHandover('pickup')
      } else if (next === 'check-in') {
        setHandover('return')
      } else if (next === 'complete') {
        if (rental.balance_due_minor > 0 || hasMissingAgreedDeposit) {
          setIsCompletingConfirm(true)
          return
        }
        await executeComplete()
      }
    } catch (error) {
      toast.error('Could not do that', toErrorMessage(error))
    }
  }

  const confirmCancel = async () => {
    try {
      await cancelRental.mutateAsync(cancelReason.trim() || null)
      toast.success('Reservation cancelled', 'The vehicle is free again, and the record is kept.')
      setIsCancelling(false)
      setCancelReason('')
    } catch (error) {
      toast.error('Could not cancel this', toErrorMessage(error))
    }
  }

  const confirmDelete = async () => {
    try {
      await deleteRental.mutateAsync(rentalId)
      toast.success('Draft removed', 'Nothing was attached to it.')
      void navigate(paths.rentals)
    } catch (error) {
      toast.error('Could not remove this draft', toErrorMessage(error))
    }
  }

  const vehicleLabel = board
    ? `${board.vehicle_make} ${board.vehicle_model} · ${board.vehicle_plate}`
    : 'this vehicle'

  const menuActions: RentalAction[] = ['extend', 'substitute-vehicle', 'cancel']

  const statusDescription =
    rental.status === 'active' && rental.returned_at !== null
      ? 'Returned — settle final charges or deposit to complete.'
      : RENTAL_STATUS_DESCRIPTIONS[rental.status]

  const canLifecyclePrimary = Boolean(canUpdate && next && state(next).available)
  const canPayPrimary =
    !canLifecyclePrimary &&
    canRecordPayment &&
    rental.status !== 'cancelled' &&
    rental.balance_due_minor > 0
  const canRefundDepositPrimary =
    !canLifecyclePrimary &&
    !canPayPrimary &&
    canRecordPayment &&
    rental.status !== 'cancelled' &&
    rental.deposit_held_minor > 0 &&
    rental.returned_at !== null
  const showStickyMobileBar =
    canLifecyclePrimary || canPayPrimary || canRefundDepositPrimary || canUpdate || canRecordPayment

  const renderMoreMenu = (side: 'top' | 'bottom' = 'bottom') =>
    canUpdate || canRecordPayment ? (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="secondary" aria-label="More actions">
            <MoreHorizontal className="size-4" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" side={side}>
          {canRecordPayment && state('record-payment').available ? (
            <DropdownMenuItem onSelect={() => setPayment('charge')}>
              <Wallet aria-hidden="true" />
              Record payment
            </DropdownMenuItem>
          ) : null}
          {canRecordPayment && state('refund-deposit').available ? (
            <DropdownMenuItem onSelect={() => setPayment('refund-deposit')}>
              <RotateCcw aria-hidden="true" />
              Refund deposit
            </DropdownMenuItem>
          ) : null}
          {canUpdate
            ? menuActions.map((action) => {
                const status = state(action)
                return (
                  <DropdownMenuItem
                    key={action}
                    disabled={!status.available}
                    onSelect={() => {
                      if (action === 'extend') setIsExtending(true)
                      if (action === 'substitute-vehicle') setIsSubstituting(true)
                      if (action === 'cancel') setIsCancelling(true)
                    }}
                  >
                    {action === 'extend' ? <CalendarClock className="size-4" /> : null}
                    {action === 'substitute-vehicle' ? <Repeat className="size-4" /> : null}
                    {action === 'cancel' ? <XCircle className="size-4" /> : null}
                    {ACTION_LABELS[action]}
                  </DropdownMenuItem>
                )
              })
            : null}

          {canDelete && usageQuery.data?.can_delete ? (
            <DropdownMenuItem onSelect={() => setIsDeleting(true)}>
              <Trash2 className="size-4" />
              Delete draft
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    ) : null

  return (
    <div className="space-y-6">
      <div>
        <Link
          to={paths.rentals}
          className="text-ink-subtle hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem] transition-colors"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          All rentals
        </Link>
      </div>

      <PageHeader
        title={rental.reference}
        description={statusDescription}
        actions={
          <div className="hidden flex-wrap items-center gap-2 lg:flex">
            {canUpdate && next ? (
              <Button
                variant="primary"
                leadingIcon={<Check />}
                onClick={() => void runPrimary()}
                isLoading={confirmRental.isPending || completeRental.isPending}
              >
                {ACTION_LABELS[next]}
              </Button>
            ) : null}

            {renderMoreMenu('bottom')}
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <RentalStatusBadge status={rental.status} returnedAt={rental.returned_at} />
        <PaymentStatusBadge status={rental.payment_status} />
        <OverdueBadge isOverdue={board?.is_overdue ?? false} />
        {rental.extension_count > 0 ? (
          <span className="text-ink-subtle text-[0.75rem]">
            Extended {rental.extension_count} {rental.extension_count === 1 ? 'time' : 'times'}
          </span>
        ) : null}
      </div>

      <div
        role="tablist"
        aria-label="Rental sections"
        className="border-line bg-surface-inset grid grid-cols-4 gap-1 rounded-lg border p-1 lg:hidden"
      >
        {RENTAL_DETAIL_TABS.map((tab) => {
          const isActive = mobileTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setMobileTab(tab.id)}
              className={cn(
                'min-h-11 rounded-md px-2 text-xs font-medium transition-colors',
                isActive ? 'bg-surface text-ink shadow-raised' : 'text-ink-muted hover:text-ink',
              )}
            >
              {tab.label}
            </button>
          )
        })}
      </div>

      {next && !state(next).available ? (
        <Alert tone="caution" title={`Cannot ${ACTION_LABELS[next].toLowerCase()} yet`}>
          {state(next).reason}
        </Alert>
      ) : null}

      {rental.status === 'cancelled' && rental.cancellation_reason ? (
        <Alert tone="info" title="Cancelled">
          {rental.cancellation_reason}
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <div className={cn('space-y-6 lg:block', mobileTab !== 'overview' && 'hidden')}>
            <Card>
              <CardHeader title="The hire" />
              <CardBody>
                <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                  <Detail label="Collection">{when(rental.starts_at)}</Detail>
                  <Detail label="Return">
                    {when(rental.ends_at)}
                    {rental.original_ends_at && rental.original_ends_at !== rental.ends_at ? (
                      <span className="text-ink-subtle block text-[0.75rem]">
                        Originally {when(rental.original_ends_at)}
                      </span>
                    ) : null}
                  </Detail>
                  <Detail label="Collected from">{rental.pickup_location ?? '—'}</Detail>
                  <Detail label="Returned to">{rental.return_location ?? '—'}</Detail>
                  <Detail label="Days charged">{rental.billable_days ?? '—'}</Detail>
                  <Detail label="Vehicle">
                    {board ? (
                      <Link to={vehicleDetailPath(board.vehicle_id)} className="hover:underline">
                        {vehicleLabel}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </Detail>
                </dl>

                {rental.notes ? (
                  <div className="border-line mt-4 border-t pt-3">
                    <p className="text-ink-subtle text-[0.75rem]">Notes</p>
                    <p className="text-ink mt-1 text-[0.8125rem] whitespace-pre-wrap">
                      {rental.notes}
                    </p>
                  </div>
                ) : null}
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="People" description="Customer and assigned driver." />
              <CardBody className="space-y-3">
                {board ? (
                  <Person
                    name={board.customer_name}
                    role="Customer"
                    to={customerDetailPath(board.customer_id)}
                  />
                ) : null}

                {board?.assigned_driver_id && board.assigned_driver_name ? (
                  <Person
                    name={board.assigned_driver_name}
                    role="Assigned driver"
                    to={driverEditPath(board.assigned_driver_id)}
                    detail={
                      (board.assigned_driver_daily_minor ?? 0) > 0
                        ? `${formatMoney(board.assigned_driver_daily_minor ?? 0, rental.currency, { locale })} / day`
                        : null
                    }
                  />
                ) : null}

                {drivers
                  .filter((driver) => !board || driver.customer_id !== board.customer_id)
                  .map((driver) => (
                    <Person
                      key={driver.id}
                      name={driver.customer?.display_name ?? 'Unknown'}
                      role="Authorised driver"
                      to={customerDetailPath(driver.customer_id)}
                      detail={
                        driver.license_number
                          ? `Licence ${driver.license_number}${driver.license_expires_on ? `, expires ${driver.license_expires_on}` : ''}`
                          : null
                      }
                    />
                  ))}
              </CardBody>
            </Card>
          </div>

          <div className={cn('space-y-6 lg:block', mobileTab !== 'money' && 'hidden')}>
            <Card>
              <CardHeader
                title="Charges"
                description="Contract line items and totals."
                actions={
                  canUpdate && rental.status !== 'completed' && rental.status !== 'cancelled' ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      leadingIcon={<Plus />}
                      aria-expanded={showAddCharge}
                      onClick={() => setShowAddCharge((open) => !open)}
                    >
                      {showAddCharge ? 'Hide charge form' : 'Add charge'}
                    </Button>
                  ) : null
                }
              />
              <CardBody className="space-y-4">
                <QuoteSummary
                  quote={quote}
                  locale={locale}
                  depositMinor={rental.deposit_minor}
                  taxLabel={rental.tax_label}
                  countryCode={organization.country_code}
                  {...(canUpdate && rental.status !== 'completed' && rental.status !== 'cancelled'
                    ? {
                        onRemoveLine: (index: number) => {
                          const line = lines[index]
                          if (line) void removeCharge.mutateAsync(line.id)
                        },
                      }
                    : {})}
                />

                {canUpdate &&
                rental.status !== 'completed' &&
                rental.status !== 'cancelled' &&
                showAddCharge ? (
                  <AddChargeForm
                    currency={rental.currency}
                    locale={locale}
                    maxDiscountMinor={Math.max(
                      quote.subtotalMinor + quote.extrasMinor - quote.discountMinor,
                      0,
                    )}
                    isPending={addCharge.isPending}
                    onAdd={(line) =>
                      void addCharge
                        .mutateAsync({
                          kind: line.kind,
                          description: line.description,
                          quantity: line.quantity,
                          unitAmountMinor: line.unitAmountMinor,
                          amountMinor: line.amountMinor,
                          isTaxable: line.isTaxable,
                          sortOrder: lines.length,
                        })
                        .then(() => setShowAddCharge(false))
                    }
                  />
                ) : null}
              </CardBody>
            </Card>

            <PaymentsPanel
              rentalId={rentalId}
              currency={rental.currency}
              locale={locale}
              timeZone={timeZone}
              canRecord={canRecordPayment && rental.status !== 'cancelled'}
              canTakeDeposit={rental.status !== 'completed' && rental.status !== 'cancelled'}
              canVoid={canVoidPayment}
              onRecordCharge={() => setPayment('charge')}
              onTakeDeposit={() => setPayment('deposit')}
              onRefundDeposit={() => setPayment('refund-deposit')}
              onRetainDeposit={() => setPayment('retain-deposit')}
              onRefundCharge={() => setPayment('refund-charge')}
              depositHeldMinor={rental.deposit_held_minor}
              depositAgreedMinor={rental.deposit_minor}
              balanceDueMinor={rental.balance_due_minor}
            />

            {/* Below payments, because what the customer owes is settled before
                what the hire cost the agency is even relevant. */}
            {canViewExpenses && hasExpenses ? (
              <RentalCostPanel
                rentalId={rentalId}
                locale={locale}
                canRecord={canRecordExpense && rental.status !== 'cancelled'}
              />
            ) : null}

            {(hasInvoices && canViewInvoices) || (hasTolls && canViewTolls) ? (
              <Card>
                <CardHeader
                  title="Invoices & pass-through tolls"
                  description="Tax invoices, credit notes, and road tolls."
                  actions={
                    <div className="flex flex-wrap items-center gap-2">
                      {hasAr && canViewPayments && (board?.balance_due_minor ?? 0) > 0 ? (
                        <ButtonLink variant="secondary" size="sm" to={paths.receivables}>
                          AR ledger
                        </ButtonLink>
                      ) : null}
                      {hasInvoices && canCreateInvoices ? (
                        <ButtonLink
                          variant="secondary"
                          size="sm"
                          to={`${paths.invoiceNew}?rentalId=${rentalId}`}
                        >
                          Create invoice
                        </ButtonLink>
                      ) : null}
                      {hasTolls && canCreateTolls && rental.status !== 'cancelled' ? (
                        <ButtonLink
                          variant="secondary"
                          size="sm"
                          to={`${paths.tollsFinesNew}?rentalId=${rentalId}&vehicleId=${rental.vehicle_id}`}
                        >
                          Log toll / fine
                        </ButtonLink>
                      ) : null}
                    </div>
                  }
                />
                <CardBody className="space-y-4">
                  {hasInvoices && canViewInvoices ? (
                    <div className="space-y-2">
                      <p className="text-ink-subtle text-xs font-medium uppercase">Invoices</p>
                      {(() => {
                        const rentalInvoices = (invoicesQuery.data ?? []).filter(
                          (i) => i.rental_id === rentalId,
                        )
                        if (rentalInvoices.length === 0) {
                          return (
                            <p className="text-ink-subtle text-xs">
                              No tax invoices or credit notes issued for this rental yet.
                            </p>
                          )
                        }
                        return (
                          <ul className="divide-line divide-y rounded-md border">
                            {rentalInvoices.map((inv) => (
                              <li
                                key={inv.id}
                                className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                              >
                                <Link
                                  to={paths.invoices}
                                  className="text-ink min-h-11 inline-flex items-center font-medium hover:underline sm:min-h-0"
                                >
                                  {inv.invoice_number}
                                </Link>
                                <div className="flex items-center gap-2">
                                  <span className="numeric text-ink-muted">
                                    {formatMoney(inv.total_minor, inv.currency, { locale })}
                                  </span>
                                  <Badge tone={INVOICE_STATUS_TONES[inv.status]}>
                                    {INVOICE_STATUS_LABELS[inv.status]}
                                  </Badge>
                                </div>
                              </li>
                            ))}
                          </ul>
                        )
                      })()}
                    </div>
                  ) : null}

                  {hasTolls && canViewTolls ? (
                    <div className="space-y-2">
                      <p className="text-ink-subtle text-xs font-medium uppercase">
                        Tolls &amp; fines
                      </p>
                      {(() => {
                        const rentalTolls = (tollsQuery.data ?? []).filter(
                          (t) => t.rental_id === rentalId,
                        )
                        if (rentalTolls.length === 0) {
                          return (
                            <p className="text-ink-subtle text-xs">
                              No tolls or traffic fines linked to this rental.
                            </p>
                          )
                        }
                        return (
                          <ul className="divide-line divide-y rounded-md border">
                            {rentalTolls.map((item) => (
                              <li
                                key={item.id}
                                className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                              >
                                <Link
                                  to={paths.tollsFines}
                                  className="text-ink inline-flex min-h-11 items-center truncate font-medium hover:underline sm:min-h-0"
                                >
                                  {item.description}
                                </Link>
                                <div className="flex shrink-0 items-center gap-2">
                                  <span className="numeric text-ink-muted">
                                    {formatMoney(item.amount_minor, item.currency, { locale })}
                                  </span>
                                  <Badge tone={TOLL_STATUS_TONES[item.status]}>
                                    {TOLL_STATUS_LABELS[item.status]}
                                  </Badge>
                                </div>
                              </li>
                            ))}
                          </ul>
                        )
                      })()}
                    </div>
                  ) : null}
                </CardBody>
              </Card>
            ) : null}
          </div>

          <div className={cn('lg:block', mobileTab !== 'photos' && 'hidden')}>
            <ConditionPhotos
              rentalId={rentalId}
              canUpload={canManagePhotos}
              canDelete={canRemovePhotos}
              locale={locale}
              timeZone={timeZone}
            />
          </div>
        </div>

        <aside className="space-y-6">
          <div className={cn('lg:block', mobileTab !== 'overview' && 'hidden')}>
            <Card>
              <CardHeader title="Hand-over" />
              <CardBody>
                <dl className="space-y-3">
                  <Detail label="Collected">
                    {rental.picked_up_at ? when(rental.picked_up_at) : 'Not yet'}
                  </Detail>
                  <Detail label="Odometer out">
                    {rental.pickup_odometer === null
                      ? '—'
                      : `${rental.pickup_odometer.toLocaleString(locale)} ${distanceUnit}`}
                  </Detail>
                  <Detail label="Fuel out">
                    {rental.pickup_fuel_percent === null ? '—' : `${rental.pickup_fuel_percent}%`}
                  </Detail>
                  {rental.pickup_condition_notes ? (
                    <Detail label="Condition out">{rental.pickup_condition_notes}</Detail>
                  ) : null}

                  <Detail label="Returned">
                    {rental.returned_at ? when(rental.returned_at) : 'Not yet'}
                  </Detail>
                  <Detail label="Odometer in">
                    {rental.return_odometer === null
                      ? '—'
                      : `${rental.return_odometer.toLocaleString(locale)} ${distanceUnit}`}
                  </Detail>
                  <Detail label="Fuel in">
                    {rental.return_fuel_percent === null ? '—' : `${rental.return_fuel_percent}%`}
                  </Detail>
                  {rental.return_condition_notes ? (
                    <Detail label="Condition in">{rental.return_condition_notes}</Detail>
                  ) : null}

                  {rental.pickup_odometer !== null && rental.return_odometer !== null ? (
                    <Detail label="Distance covered">
                      {(rental.return_odometer - rental.pickup_odometer).toLocaleString(locale)}{' '}
                      {distanceUnit}
                    </Detail>
                  ) : null}
                </dl>

                {canUpdate && (state('check-out').available || state('check-in').available) ? (
                  <Button
                    variant="secondary"
                    className="mt-4 w-full"
                    onClick={() => setHandover(state('check-out').available ? 'pickup' : 'return')}
                  >
                    {state('check-out').available ? 'Check out' : 'Record return'}
                  </Button>
                ) : null}
              </CardBody>
            </Card>
          </div>

          <div className={cn('lg:block', mobileTab !== 'documents' && 'hidden')}>
            <ContractPanel
              rentalId={rentalId}
              organizationId={organization.id}
              canIssue={canUpdate && state('issue-contract').available}
              canIssueReason={state('issue-contract').reason}
              locale={locale}
              timeZone={timeZone}
            />
          </div>
        </aside>
      </div>

      {handover ? (
        <HandoverDialog
          open
          onOpenChange={(open) => (open ? undefined : setHandover(null))}
          rentalId={rentalId}
          phase={handover}
          timeZone={timeZone}
          distanceUnit={distanceUnit}
          currentOdometer={
            handover === 'pickup' ? (board?.vehicle_odometer ?? null) : rental.pickup_odometer
          }
          endsAt={rental.ends_at}
          dailyRateMinor={rental.daily_rate_minor}
          currency={rental.currency}
          locale={locale}
          pickupFuelPercent={rental.pickup_fuel_percent}
          onAddReturnLines={async (extraLines) => {
            for (const [offset, line] of extraLines.entries()) {
              await addCharge.mutateAsync({
                kind: line.kind,
                description: line.description,
                quantity: line.quantity,
                unitAmountMinor: line.unitAmountMinor,
                amountMinor: line.amountMinor,
                isTaxable: line.isTaxable,
                sortOrder: lines.length + offset,
              })
            }
          }}
        />
      ) : null}

      {payment ? (
        <PaymentDialog
          open
          onOpenChange={(open) => (open ? undefined : setPayment(null))}
          rentalId={rentalId}
          currency={rental.currency}
          locale={locale}
          timeZone={timeZone}
          balanceDueMinor={rental.balance_due_minor}
          depositHeldMinor={rental.deposit_held_minor}
          depositAgreedMinor={rental.deposit_minor}
          intent={payment}
        />
      ) : null}

      {isExtending ? (
        <ExtendDialog
          open
          onOpenChange={setIsExtending}
          rentalId={rentalId}
          vehicleId={rental.vehicle_id}
          currentEndsAt={rental.ends_at}
          startsAt={rental.starts_at}
          dailyRateMinor={rental.daily_rate_minor}
          currency={rental.currency}
          locale={locale}
          timeZone={timeZone}
        />
      ) : null}

      {isSubstituting ? (
        <SubstituteVehicleDialog
          open
          onOpenChange={setIsSubstituting}
          rentalId={rentalId}
          currentVehicleLabel={vehicleLabel}
          startsAt={rental.starts_at}
          endsAt={rental.ends_at}
          locale={locale}
        />
      ) : null}

      <ConfirmDialog
        open={isCancelling}
        onOpenChange={(open) => {
          setIsCancelling(open)
          if (!open) setCancelReason('')
        }}
        title="Cancel this reservation"
        description="The vehicle is released for these dates. The contract, its charges and any money already taken stay on the record."
        confirmLabel="Cancel reservation"
        isPending={cancelRental.isPending}
        onConfirm={() => void confirmCancel()}
      >
        <Field label="Why" hint="Kept with the contract so the history explains itself.">
          <Input
            value={cancelReason}
            onChange={(event) => setCancelReason(event.target.value)}
            maxLength={500}
            placeholder="Customer's flight was cancelled"
          />
        </Field>
      </ConfirmDialog>

      <ConfirmDialog
        open={isDeleting}
        onOpenChange={setIsDeleting}
        title="Delete this draft"
        description="Nothing has been issued or paid against it, so there is no history to keep. This cannot be undone."
        confirmLabel="Delete draft"
        isPending={deleteRental.isPending}
        onConfirm={() => void confirmDelete()}
      />

      <ConfirmDialog
        open={isCompletingConfirm}
        onOpenChange={setIsCompletingConfirm}
        title="Complete rental with unsettled items?"
        description="The vehicle will be marked returned and closed even though balances remain open below."
        confirmLabel="Complete anyway"
        isPending={completeRental.isPending}
        onConfirm={() => void executeComplete()}
      >
        <ul className="text-ink-muted list-disc space-y-1 ps-4 text-[0.8125rem]">
          {rental.balance_due_minor > 0 ? (
            <li>
              Still owed: {formatMoney(rental.balance_due_minor, rental.currency, { locale })}
            </li>
          ) : null}
          {hasMissingAgreedDeposit ? (
            <li>
              Agreed deposit of {formatMoney(rental.deposit_minor, rental.currency, { locale })} was
              not collected or retained.
            </li>
          ) : null}
        </ul>
      </ConfirmDialog>

      {showStickyMobileBar ? (
        <div className="border-line bg-surface/95 sticky bottom-0 z-30 -mx-4 flex items-center justify-between gap-2 border-t px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md sm:-mx-6 sm:px-6 lg:hidden">
          <div className="min-w-0 flex-1">
            {canLifecyclePrimary && next ? (
              <Button
                variant="primary"
                className="w-full"
                leadingIcon={<Check />}
                onClick={() => void runPrimary()}
                isLoading={confirmRental.isPending || completeRental.isPending}
              >
                {ACTION_LABELS[next]}
              </Button>
            ) : canPayPrimary ? (
              <Button
                variant="primary"
                className="w-full"
                leadingIcon={<Wallet />}
                onClick={() => setPayment('charge')}
              >
                Record payment
              </Button>
            ) : canRefundDepositPrimary ? (
              <Button
                variant="primary"
                className="w-full"
                leadingIcon={<RotateCcw />}
                onClick={() => setPayment('refund-deposit')}
              >
                Refund deposit
              </Button>
            ) : (
              <span className="text-ink-subtle text-xs">
                {rental.balance_due_minor > 0
                  ? `${formatMoney(rental.balance_due_minor, rental.currency, { locale })} owed`
                  : statusDescription}
              </span>
            )}
          </div>

          {renderMoreMenu('top')}
        </div>
      ) : null}
    </div>
  )
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-ink-subtle text-[0.75rem]">{label}</dt>
      <dd className="text-ink mt-0.5 text-[0.8125rem]">{children}</dd>
    </div>
  )
}

function Person({
  name,
  role,
  to,
  detail,
}: {
  name: string
  role: string
  to: string
  detail?: string | null
}) {
  return (
    <div className="border-line flex items-center gap-3 rounded-md border px-3 py-2.5">
      <UserRound className="text-ink-subtle size-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <Link
          to={to}
          className="text-ink block truncate text-[0.8125rem] font-medium hover:underline"
        >
          {name}
        </Link>
        <p className="text-ink-subtle truncate text-[0.75rem]">
          {role}
          {detail ? ` · ${detail}` : ''}
        </p>
      </div>
    </div>
  )
}
