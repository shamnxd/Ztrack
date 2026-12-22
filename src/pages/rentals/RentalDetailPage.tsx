import {
  ArrowLeft,
  CalendarClock,
  Check,
  MoreHorizontal,
  Pencil,
  Plus,
  ReceiptText,
  Repeat,
  RotateCcw,
  Trash2,
  UserRound,
  Wallet,
  XCircle,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import {
  customerDetailPath,
  driverEditPath,
  paths,
  rentalDetailPath,
  vehicleDetailPath,
  vehicleMovementEditPath,
} from '@/app/routes/paths'
import { useOpenVehicleMovement } from '@/features/movements/queries'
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  useToast,
} from '@/components/ui'
import { RentalCostPanel } from '@/features/expenses/components/RentalCostPanel'
import { INVOICE_STATUS_LABELS, INVOICE_STATUS_TONES } from '@/features/finance/invoices'
import { useInvoices } from '@/features/finance/queries'
import { AddChargeForm } from '@/features/rentals/components/AddChargeForm'
import { AgreementMetaFields } from '@/features/rentals/components/AgreementMetaFields'
import { CommissionFields } from '@/features/rentals/components/CommissionFields'
import {
  type AgreementMetaDraft,
  type CommissionDraftState,
  computeCommissionBreakdown,
} from '@/features/rentals/commission'
import { ConditionPhotos } from '@/features/rentals/components/ConditionPhotos'
import { ContractPanel } from '@/features/rentals/components/ContractPanel'
import { EditAgreementDialog } from '@/features/rentals/components/EditAgreementDialog'
import { ExtendDialog } from '@/features/rentals/components/ExtendDialog'
import { GracePeriodField } from '@/features/rentals/components/GracePeriodField'
import { HandoverDialog } from '@/features/rentals/components/HandoverDialog'
import { PassCreditNoteDialog } from '@/features/rentals/components/PassCreditNoteDialog'
import { PaymentDialog } from '@/features/rentals/components/PaymentDialog'
import { PaymentsPanel } from '@/features/rentals/components/PaymentsPanel'
import { QuoteSummary } from '@/features/rentals/components/QuoteSummary'
import {
  OverdueBadge,
  PaymentStatusBadge,
  RentalStatusBadge,
} from '@/features/rentals/components/RentalBadges'
import { ReplaceVehicleDialog } from '@/features/rentals/components/ReplaceVehicleDialog'
import { SubstituteVehicleDialog } from '@/features/rentals/components/SubstituteVehicleDialog'
import {
  MobileRentalDetailView,
  type MobileRentalTabId,
} from '@/features/rentals/components/MobileRentalDetailView'
import { isBilingualContractTemplateActive } from '@/features/rentals/contract-templates'
import { VehicleCheckReportEditor } from '@/features/rentals/components/VehicleCheckReportEditor'
import {
  hasVehicleCheckReportData,
  normalizeVehicleCheckReport,
  type VehicleCheckReport,
} from '@/features/rentals/vehicle-check-report'
import {
  ACTION_LABELS,
  RENTAL_STATUS_DESCRIPTIONS,
  actionState,
  primaryAction,
  type RentalAction,
} from '@/features/rentals/lifecycle'
import {
  calculateExcessMileage,
  formatGracePeriod,
  quoteFromRows,
  RENTAL_RATE_PLAN_OPTIONS,
  resolveMileageDefaults,
} from '@/features/rentals/pricing'
import { useCustomer } from '@/features/customers/queries'
import { useVehicleThumbnails } from '@/features/vehicles/queries'
import {
  useAddCharge,
  useCancelRental,
  useCompleteRental,
  useConfirmRental,
  useDeleteRental,
  useRemoveCharge,
  useRental,
  useRentalBoardEntry,
  useRentalDeleteImpact,
  useRentalDrivers,
  useRentalLineItems,
  useRentalVehicleAssignments,
  useReopenRental,
  useSetRentalCommission,
  useUpdateRentalAgreementMeta,
  useUpdateVehicleCheckReport,
} from '@/features/rentals/queries'
import { TOLL_STATUS_LABELS, TOLL_STATUS_TONES } from '@/features/tolls/domain'
import { useTollsAndFines } from '@/features/tolls/queries'
import {
  useDistanceUnit,
  useOrganizationSettings,
} from '@/features/workspace/useOrganizationSettings'
import {
  useOrganization,
  usePermission,
  usePlanFeature,
} from '@/features/workspace/workspace-context'
import { formatDateTime } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import {
  formatCurrencyZeroPlaceholder,
  formatMoney,
  getCurrencySymbol,
  minorToDecimalString,
  parseMoneyToMinor,
} from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import { cn } from '@/lib/utils/cn'
import { useIsMobileV2 } from '@/lib/utils/use-is-desktop'
import type { RentalRatePlan } from '@/types/database'

type RentalDetailTab = 'overview' | 'money' | 'photos' | 'documents'

export function RentalDetailPage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const { rentalId } = useParams<{ rentalId: string }>()
  const rentalDetailTabs: ReadonlyArray<{ id: RentalDetailTab; label: string }> = [
    { id: 'overview', label: t('workspace.pages.rentalTabOverview') },
    { id: 'money', label: t('workspace.pages.rentalTabPayments') },
    { id: 'photos', label: t('common.more') },
    { id: 'documents', label: t('workspace.pages.rentalTabContract') },
  ]
  const organization = useOrganization()
  const distanceUnit = useDistanceUnit()
  const { data: organizationSettings } = useOrganizationSettings()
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
  const canViewMovements = usePermission('movements.view')
  const canUpdateMovements = usePermission('movements.update')

  const hasExpenses = usePlanFeature('expenses')
  const hasInvoices = usePlanFeature('invoices')
  const hasTolls = usePlanFeature('tolls_and_fines')
  const hasAr = usePlanFeature('accounts_receivable')
  const hasPayables = usePlanFeature('accounts_payable')
  const hasCommissionPricing = usePlanFeature('commission_pricing')
  const hasNonRevenueMovements = usePlanFeature('non_revenue_movements')
  const hasBilingualFeature = usePlanFeature('bilingual_arabic_agreement')
  const hasBilingualAgreement = isBilingualContractTemplateActive(
    organizationSettings?.agreement_template,
    hasBilingualFeature,
  )

  const invoicesQuery = useInvoices(hasInvoices && canViewInvoices)
  const tollsQuery = useTollsAndFines()

  const isMobileV2 = useIsMobileV2()
  const rentalQuery = useRental(rentalId)
  const boardQuery = useRentalBoardEntry(rentalId)
  const customerQuery = useCustomer(isMobileV2 ? rentalQuery.data?.customer_id : undefined)
  const rentalVehicleId = rentalQuery.data?.vehicle_id
  const thumbnails = useVehicleThumbnails(
    useMemo(
      () => (isMobileV2 && rentalVehicleId ? [rentalVehicleId] : []),
      [isMobileV2, rentalVehicleId],
    ),
  )
  const linesQuery = useRentalLineItems(rentalId)
  const driversQuery = useRentalDrivers(rentalId)
  const assignmentsQuery = useRentalVehicleAssignments(rentalId)
  const openMovementQuery = useOpenVehicleMovement(
    rentalQuery.data?.vehicle_id,
    Boolean(
      rentalQuery.data &&
      rentalQuery.data.status === 'reserved' &&
      hasNonRevenueMovements &&
      canViewMovements,
    ),
  )
  const [isDeleting, setIsDeleting] = useState(false)
  const deleteImpactQuery = useRentalDeleteImpact(rentalId, isDeleting)

  const confirmRental = useConfirmRental(rentalId ?? '')
  const completeRental = useCompleteRental(rentalId ?? '')
  const reopenRental = useReopenRental(rentalId ?? '')
  const cancelRental = useCancelRental(rentalId ?? '')
  const addCharge = useAddCharge(rentalId ?? '')
  const removeCharge = useRemoveCharge()
  const deleteRental = useDeleteRental()
  const saveCommission = useSetRentalCommission(rentalId ?? '')
  const saveAgreementMeta = useUpdateRentalAgreementMeta(rentalId ?? '')
  const saveVehicleCheckReport = useUpdateVehicleCheckReport(rentalId ?? '')

  const [handover, setHandover] = useState<'pickup' | 'return' | null>(null)
  const [payment, setPayment] = useState<
    'charge' | 'deposit' | 'refund-deposit' | 'refund-charge' | 'retain-deposit' | null
  >(null)
  const [isExtending, setIsExtending] = useState(false)
  const [isEditingAgreement, setIsEditingAgreement] = useState(false)
  const [isPassingCreditNote, setIsPassingCreditNote] = useState(false)
  const [isSubstituting, setIsSubstituting] = useState(false)
  const [isSwapping, setIsSwapping] = useState(false)
  const [isCancelling, setIsCancelling] = useState(false)
  const [isReopening, setIsReopening] = useState(false)
  const [isCompletingConfirm, setIsCompletingConfirm] = useState(false)
  const [cancelReason, setCancelReason] = useState('')
  const [mobileTab, setMobileTab] = useState<RentalDetailTab>('overview')
  const [mobileActionsOpen, setMobileActionsOpen] = useState(false)
  const [showAddCharge, setShowAddCharge] = useState(false)
  const [editingCommission, setEditingCommission] = useState(false)
  const [commissionDraft, setCommissionDraft] = useState<CommissionDraftState | null>(null)
  const [editingAgreementMeta, setEditingAgreementMeta] = useState(false)
  const [agreementMetaDraft, setAgreementMetaDraft] = useState<AgreementMetaDraft | null>(null)
  const [editingCheckReport, setEditingCheckReport] = useState(false)
  const [checkReportDraft, setCheckReportDraft] = useState<VehicleCheckReport | null>(null)
  const [expandedLegReportId, setExpandedLegReportId] = useState<string | null>(null)
  const [ratePlanDraft, setRatePlanDraft] = useState<RentalRatePlan>('daily')
  const [graceMinutesDraft, setGraceMinutesDraft] = useState<number>(0)

  const rental = rentalQuery.data
  const board = boardQuery.data
  const lines = useMemo(() => linesQuery.data ?? [], [linesQuery.data])
  const drivers = driversQuery.data ?? []
  const assignments = useMemo(() => assignmentsQuery.data ?? [], [assignmentsQuery.data])

  const locale = activeLocale || organization.locale
  const timeZone = organization.time_zone
  const when = (iso: string) => formatDateTime(new Date(iso), { locale, timeZone })
  const activeGraceMinutes =
    rental?.return_grace_minutes ?? organizationSettings?.return_grace_minutes ?? 0
  const mileageDefaults = resolveMileageDefaults(organizationSettings)
  const monthlyDays = mileageDefaults.monthlyDays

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
  const openNonRevenueMovement =
    rental.status === 'reserved' ? (openMovementQuery.data ?? null) : null
  const checkOutBlockedByMovement = next === 'check-out' && Boolean(openNonRevenueMovement)
  const movementCloseHref =
    openNonRevenueMovement && canUpdateMovements
      ? `${vehicleMovementEditPath(openNonRevenueMovement.id)}?action=return&vehicleId=${encodeURIComponent(rental.vehicle_id)}&returnTo=${encodeURIComponent(rentalDetailPath(rentalId))}`
      : null

  const hasMissingAgreedDeposit = rental.deposit_minor > 0 && rental.deposit_held_minor === 0

  const actionLabel = (action: RentalAction) =>
    action === 'confirm'
      ? t('workspace.extra.rentalsUi.confirmReservation')
      : action === 'check-out'
        ? t('workspace.extra.rentalsUi.checkOut')
        : action === 'check-in'
          ? t('workspace.extra.rentalsUi.recordReturn')
          : action === 'complete'
            ? t('workspace.extra.rentalsUi.completeRental')
            : action === 'extend'
              ? t('workspace.extra.rentalsUi.extendAction')
              : action === 'swap-vehicle'
                ? t('workspace.extra.rentalsUi.replaceVehicleAction')
                : action === 'substitute-vehicle'
                  ? t('workspace.extra.rentalsUi.changeVehicleAction')
                  : action === 'cancel'
                    ? t('workspace.extra.rentalOps.cancelReservationBtn')
                    : ACTION_LABELS[action]

  const ratePlanLabel = (plan: RentalRatePlan) =>
    plan === 'monthly'
      ? t('workspace.extra.rentalOps.rateMonthly')
      : plan === 'weekly'
        ? t('workspace.extra.rentalOps.rateWeekly')
        : t('workspace.extra.rentalOps.rateDaily')

  const ratePlanOptions = RENTAL_RATE_PLAN_OPTIONS.map((option) => ({
    value: option.value,
    label: ratePlanLabel(option.value),
  }))

  const executeComplete = async () => {
    try {
      await completeRental.mutateAsync()
      setIsCompletingConfirm(false)
      toast.success(
        t('workspace.extra.rentalOps.rentalCompletedToast'),
        t('workspace.extra.rentalOps.rentalCompletedDesc'),
      )
    } catch (error) {
      toast.error(t('workspace.extra.rentalOps.couldNotDoThat'), toErrorMessage(error))
    }
  }

  const runPrimary = async () => {
    try {
      if (next === 'confirm') {
        await confirmRental.mutateAsync()
        toast.success(
          t('workspace.extra.rentalOps.reservationConfirmedToast'),
          t('workspace.extra.rentalOps.reservationHeldDesc'),
        )
      } else if (next === 'check-out') {
        if (openNonRevenueMovement) {
          toast.error(
            t('workspace.extra.rentalOps.openMovementBlockingTitle'),
            t('workspace.extra.rentalOps.openMovementBlockingDesc', {
              operator: openNonRevenueMovement.operator_name,
            }),
          )
          return
        }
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
      toast.error(t('workspace.extra.rentalOps.couldNotDoThat'), toErrorMessage(error))
    }
  }

  const confirmCancel = async () => {
    try {
      await cancelRental.mutateAsync(cancelReason.trim() || null)
      toast.success(
        t('workspace.extra.rentalOps.cancelSuccessTitle'),
        t('workspace.extra.rentalOps.cancelSuccessDesc'),
      )
      setIsCancelling(false)
      setCancelReason('')
    } catch (error) {
      toast.error(t('workspace.extra.rentalOps.couldNotCancelThis'), toErrorMessage(error))
    }
  }

  const confirmReopen = async () => {
    try {
      await reopenRental.mutateAsync()
      toast.success(
        t('workspace.extra.rentalOps.reopenSuccessTitle'),
        t('workspace.extra.rentalOps.reopenSuccessDesc'),
      )
      setIsReopening(false)
    } catch (error) {
      toast.error(t('workspace.extra.rentalOps.couldNotReopenThis'), toErrorMessage(error))
    }
  }

  const confirmDelete = async () => {
    try {
      await deleteRental.mutateAsync(rentalId)
      toast.success(
        t('workspace.extra.rentalOps.deleteSuccessTitle'),
        t('workspace.extra.rentalOps.deleteSuccessDesc', { reference: rental.reference }),
      )
      void navigate(paths.rentals)
    } catch (error) {
      toast.error(t('workspace.extra.rentalOps.couldNotDeleteRental'), toErrorMessage(error))
    }
  }

  const vehicleLabel = board
    ? `${board.vehicle_make} ${board.vehicle_model} · ${board.vehicle_plate}`
    : t('workspace.extra.rentalOps.vehicleFallback')

  const menuActions: RentalAction[] =
    rental.status === 'active'
      ? ['extend', 'swap-vehicle', 'cancel']
      : ['extend', 'substitute-vehicle', 'cancel']

  const closedSegmentsKm = assignments
    .filter((leg) => leg.ended_at !== null && leg.odometer_in !== null)
    .reduce(
      (sum, leg) => sum + Math.max(0, (leg.odometer_in ?? leg.odometer_out) - leg.odometer_out),
      0,
    )
  const openAssignment = assignments.find((leg) => leg.ended_at === null) ?? null
  const latestAssignment =
    openAssignment ?? (assignments.length > 0 ? assignments[assignments.length - 1] : null)
  const displayOdometerOut = latestAssignment?.odometer_out ?? rental.pickup_odometer
  const displayFuelOut = latestAssignment?.fuel_out ?? rental.pickup_fuel_percent
  const currentLegOdometerOut =
    openAssignment?.odometer_out ?? rental.pickup_odometer ?? board?.vehicle_odometer ?? 0
  const priorSegmentsKm = openAssignment ? closedSegmentsKm : 0
  const totalDrivenKm: number | null =
    rental.returned_at !== null
      ? assignments.length > 0
        ? closedSegmentsKm
        : rental.pickup_odometer !== null && rental.return_odometer !== null
          ? Math.max(0, rental.return_odometer - rental.pickup_odometer)
          : (board?.total_driven_km ?? null)
      : assignments.length > 1
        ? closedSegmentsKm
        : null
  const excessSummary = calculateExcessMileage(
    rental.returned_at !== null ? totalDrivenKm : null,
    rental.kms_allowed,
    rental.excess_km_rate_minor ?? 0,
  )

  const statusDescription =
    rental.status === 'active' && rental.returned_at !== null
      ? t('workspace.extra.rentalOps.returnedSettleDesc')
      : RENTAL_STATUS_DESCRIPTIONS[rental.status]

  const canLifecyclePrimary = Boolean(canUpdate && next && state(next).available)
  const canReopen = Boolean(canUpdate && state('reopen').available)
  const isOpenAgreement =
    rental.status === 'draft' || rental.status === 'reserved' || rental.status === 'active'
  const canEditAgreement = Boolean(canUpdate && isOpenAgreement)
  const canPassCreditNote =
    rental.status !== 'cancelled' &&
    rental.total_minor > 0 &&
    ((hasInvoices && canCreateInvoices) || canUpdate)
  const preTaxNetMinor = Math.max(
    rental.subtotal_minor + rental.extras_minor - rental.discount_minor,
    0,
  )
  const nonBaseDiscountMinor = lines
    .filter((line) => line.amount_minor < 0)
    .reduce((sum, line) => sum - line.amount_minor, 0)
  const taxableExtrasNetMinor = lines
    .filter((line) => line.kind !== 'base_rental' && line.is_taxable)
    .reduce((sum, line) => sum + line.amount_minor, 0)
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
    canLifecyclePrimary ||
    canReopen ||
    canPayPrimary ||
    canRefundDepositPrimary ||
    canUpdate ||
    canRecordPayment ||
    canDelete

  const renderMoreMenu = (side: 'top' | 'bottom' = 'bottom') =>
    canUpdate || canRecordPayment || canDelete ? (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="secondary" aria-label={t('workspace.extra.rentalsUi.moreActions')}>
            <MoreHorizontal className="size-4" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" side={side}>
          {canRecordPayment && state('record-payment').available ? (
            <DropdownMenuItem onSelect={() => setPayment('charge')}>
              <Wallet aria-hidden="true" />
              {t('workspace.extra.rentalsUi.recordPayment')}
            </DropdownMenuItem>
          ) : null}
          {canRecordPayment && state('refund-deposit').available ? (
            <DropdownMenuItem onSelect={() => setPayment('refund-deposit')}>
              <RotateCcw aria-hidden="true" />
              {t('workspace.extra.rentalsUi.refundDeposit')}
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
                      if (action === 'swap-vehicle') setIsSwapping(true)
                      if (action === 'cancel') setIsCancelling(true)
                    }}
                  >
                    {action === 'extend' ? <CalendarClock className="size-4" /> : null}
                    {action === 'substitute-vehicle' || action === 'swap-vehicle' ? (
                      <Repeat className="size-4" />
                    ) : null}
                    {action === 'cancel' ? <XCircle className="size-4" /> : null}
                    {actionLabel(action)}
                  </DropdownMenuItem>
                )
              })
            : null}

          {canEditAgreement ? (
            <DropdownMenuItem onSelect={() => setIsEditingAgreement(true)}>
              <Pencil className="size-4" />
              {t('workspace.extra.rentalOps.editAgreementMenu')}
            </DropdownMenuItem>
          ) : null}

          {canPassCreditNote ? (
            <DropdownMenuItem onSelect={() => setIsPassingCreditNote(true)}>
              <ReceiptText className="size-4" />
              {t('workspace.extra.rentalOps.passCreditNoteBtn')}
            </DropdownMenuItem>
          ) : null}

          {canReopen ? (
            <DropdownMenuItem onSelect={() => setIsReopening(true)}>
              <RotateCcw className="size-4" />
              {t('workspace.extra.rentalOps.reopenAgreementBtn')}
            </DropdownMenuItem>
          ) : null}

          {canDelete ? (
            <>
              {canUpdate || canRecordPayment ? <DropdownMenuSeparator /> : null}
              <DropdownMenuItem tone="critical" onSelect={() => setIsDeleting(true)}>
                <Trash2 className="size-4" />
                {t('workspace.extra.rentalOps.deleteRentalMenu')}
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    ) : null

  return (
    <div className="space-y-6">
      {isMobileV2 ? (
        /* Mobile v2 Rental Detail Overview (08 · Rental detail & 09 · Actions sheet) */
        mobileTab === 'overview' ? (
          <MobileRentalDetailView
            rental={rental}
            board={board}
            customer={customerQuery.data}
            thumbUrl={thumbnails.get(rental.vehicle_id)}
            locale={locale}
            timeZone={timeZone}
            nextAction={next}
            nextActionAvailable={next ? state(next).available : false}
            nextActionReason={next ? state(next).reason : null}
            nextActionLabel={next ? actionLabel(next) : ''}
            checkOutBlockedByMovement={checkOutBlockedByMovement}
            openMovementOperator={openNonRevenueMovement?.operator_name ?? null}
            movementCloseHref={movementCloseHref}
            canUpdate={canUpdate}
            canRecordPayment={canRecordPayment}
            canDelete={canDelete}
            canEditAgreement={canEditAgreement}
            canPassCreditNote={canPassCreditNote}
            canReopen={canReopen}
            canCreateInvoice={hasInvoices && canCreateInvoices}
            canCreateToll={hasTolls && canCreateTolls}
            canLifecyclePrimary={canLifecyclePrimary}
            canPayPrimary={canPayPrimary}
            canRefundDepositPrimary={canRefundDepositPrimary}
            isPendingPrimary={confirmRental.isPending || completeRental.isPending}
            menuActions={menuActions}
            actionState={state}
            actionLabel={actionLabel}
            lineCount={lines.length}
            isActionsOpen={mobileActionsOpen}
            onOpenActions={setMobileActionsOpen}
            onSelectTab={(tab: MobileRentalTabId) => {
              if (tab === 'charges') {
                setMobileTab('money')
                setShowAddCharge(false)
              } else {
                setMobileTab(tab)
              }
            }}
            onAddCharge={() => {
              setMobileTab('money')
              setShowAddCharge(true)
            }}
            onRunPrimary={() => void runPrimary()}
            onOpenPayment={(intent) => setPayment(intent)}
            onExtend={() => setIsExtending(true)}
            onSubstitute={() => setIsSubstituting(true)}
            onSwap={() => setIsSwapping(true)}
            onEditAgreement={() => setIsEditingAgreement(true)}
            onPassCreditNote={() => setIsPassingCreditNote(true)}
            onReopen={() => setIsReopening(true)}
            onCancelRental={() => setIsCancelling(true)}
            onDeleteRental={() => setIsDeleting(true)}
          />
        ) : (
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => setMobileTab('overview')}
              className="text-brand-800 inline-flex items-center gap-1.5 text-[16px] font-medium"
            >
              <ArrowLeft className="size-[18px] rtl:rotate-180" aria-hidden="true" />
              <span>{rental.reference}</span>
            </button>
            <div className="flex items-center gap-1.5">
              {rentalDetailTabs
                .filter((tab) => tab.id !== 'overview')
                .map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setMobileTab(tab.id)}
                    className={cn(
                      'rounded-full px-3 py-1 text-[13px] font-medium',
                      mobileTab === tab.id
                        ? 'bg-brand-600 text-ink-on-brand'
                        : 'bg-surface-inset text-ink-muted',
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
            </div>
          </div>
        )
      ) : (
        <>
          <div>
            <Link
              to={paths.rentals}
              className="text-ink-subtle hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem] transition-colors"
            >
              <ArrowLeft className="size-3.5 rtl:rotate-180" aria-hidden="true" />
              {t('workspace.pages.allRentalsBack')}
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
                    disabled={checkOutBlockedByMovement}
                    onClick={() => void runPrimary()}
                    isLoading={confirmRental.isPending || completeRental.isPending}
                  >
                    {actionLabel(next)}
                  </Button>
                ) : null}

                {canReopen ? (
                  <Button
                    variant="secondary"
                    leadingIcon={<RotateCcw />}
                    onClick={() => setIsReopening(true)}
                    isLoading={reopenRental.isPending}
                  >
                    {t('workspace.extra.rentalOps.reopenAgreementBtn')}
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
                {t('workspace.extra.rentalOps.extendedTimes', {
                  count: rental.extension_count,
                  timeUnit:
                    rental.extension_count === 1
                      ? t('workspace.extra.rentalOps.timeSingle')
                      : t('workspace.extra.rentalOps.timePlural'),
                })}
              </span>
            ) : null}
          </div>

          <div
            role="tablist"
            aria-label={t('workspace.pages.rentalSectionsLabel')}
            className="border-line bg-surface-inset grid grid-cols-4 gap-1 rounded-lg border p-1 lg:hidden"
          >
            {rentalDetailTabs.map((tab) => {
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
                    isActive
                      ? 'bg-surface text-ink shadow-raised'
                      : 'text-ink-muted hover:text-ink',
                  )}
                >
                  {tab.label}
                </button>
              )
            })}
          </div>
        </>
      )}

      {next && !state(next).available ? (
        <Alert
          tone="caution"
          className={isMobileV2 ? 'hidden' : undefined}
          title={t('workspace.extra.rentalOps.cannotActionYet', {
            action: actionLabel(next).toLowerCase(),
          })}
        >
          {state(next).reason}
        </Alert>
      ) : null}

      {rental.status === 'cancelled' && rental.cancellation_reason ? (
        <Alert tone="info" title={t('workspace.ui.statusCancelled')}>
          {rental.cancellation_reason}
        </Alert>
      ) : null}

      <div
        className={cn(
          'grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]',
          isMobileV2 && mobileTab === 'overview' && 'hidden',
        )}
      >
        <div className="min-w-0 space-y-6">
          <div className={cn('space-y-6 lg:block', mobileTab !== 'overview' && 'hidden')}>
            <Card>
              <CardHeader
                title={t('workspace.extra.rentalsUi.theHire')}
                actions={
                  canEditAgreement ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      leadingIcon={<Pencil />}
                      onClick={() => setIsEditingAgreement(true)}
                    >
                      {t('workspace.extra.rentalOps.editBtn')}
                    </Button>
                  ) : null
                }
              />
              <CardBody>
                <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                  <Detail label={t('workspace.extra.rentalsUi.collection')}>
                    {when(rental.starts_at)}
                  </Detail>
                  <Detail label={t('workspace.extra.rentalsUi.returnLabel')}>
                    {when(rental.ends_at)}
                    {rental.original_ends_at && rental.original_ends_at !== rental.ends_at ? (
                      <span className="text-ink-subtle block text-[0.75rem]">
                        {t('workspace.extra.calendarOverview.originally', {
                          when: when(rental.original_ends_at),
                        })}
                      </span>
                    ) : null}
                  </Detail>
                  <Detail label={t('workspace.extra.rentalsUi.collectedFrom')}>
                    {rental.pickup_location ?? '—'}
                  </Detail>
                  <Detail label={t('workspace.extra.rentalsUi.returnedTo')}>
                    {rental.return_location ?? '—'}
                  </Detail>
                  <Detail label={t('workspace.extra.rentalsUi.daysCharged')}>
                    {rental.billable_days ?? '—'} ({ratePlanLabel(rental.rate_plan ?? 'daily')})
                  </Detail>
                  <Detail
                    label={
                      rental.rate_plan === 'monthly'
                        ? t('workspace.extra.rentalOps.monthlyRateLabel')
                        : t('workspace.extra.rentalOps.dailyRateLabel')
                    }
                  >
                    {rental.rate_plan === 'monthly' &&
                    rental.monthly_rate_minor !== null &&
                    rental.monthly_rate_minor !== undefined
                      ? `${formatMoney(rental.monthly_rate_minor, rental.currency, { locale })} / ${t('workspace.extra.rentalOps.rateMonthly').toLowerCase()}`
                      : `${formatMoney(rental.daily_rate_minor, rental.currency, { locale })} / ${t('workspace.extra.rentalOps.daySingle')}`}
                  </Detail>
                  <Detail label={t('workspace.extra.rentalOps.gracePeriodLabel')}>
                    {activeGraceMinutes > 0
                      ? formatGracePeriod(activeGraceMinutes)
                      : t('workspace.extra.rentalOps.graceNoneOption')}
                  </Detail>
                  <Detail label={t('workspace.ui.vehicle')}>
                    {board ? (
                      <Link to={vehicleDetailPath(board.vehicle_id)} className="hover:underline">
                        {vehicleLabel}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </Detail>
                  <Detail label={t('workspace.extra.rentalsUi.allowedDistance')}>
                    {rental.kms_allowed !== null && rental.kms_allowed !== undefined
                      ? `${rental.kms_allowed.toLocaleString(locale)} ${distanceUnit}${
                          (rental.excess_km_rate_minor ?? 0) > 0
                            ? t('workspace.extra.rentalOps.excessRatePerUnit', {
                                amount: formatMoney(
                                  rental.excess_km_rate_minor ?? 0,
                                  rental.currency,
                                  { locale },
                                ),
                                unit: distanceUnit,
                              })
                            : ''
                        }`
                      : t('workspace.extra.rentalsUi.unlimitedNotSet')}
                  </Detail>
                </dl>

                {assignments.length > 1 ? (
                  <div className="border-line mt-4 border-t pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-ink-subtle text-[0.75rem] font-medium">
                        {t('workspace.extra.rentalOps.vehicleHistoryCount', {
                          count: assignments.length,
                        })}
                      </p>
                      {rental.returned_at !== null && totalDrivenKm !== null ? (
                        <span className="numeric text-ink text-[0.75rem] font-semibold">
                          {t('workspace.extra.rentalOps.combinedPrefix', {
                            distance: totalDrivenKm.toLocaleString(locale),
                            unit: distanceUnit,
                          })}
                        </span>
                      ) : null}
                    </div>
                    <ul className="mt-2 space-y-2">
                      {assignments.map((leg) => {
                        const legDriven =
                          leg.odometer_in !== null
                            ? Math.max(0, leg.odometer_in - leg.odometer_out)
                            : null
                        const legVehicleName = leg.vehicle
                          ? `${leg.vehicle.make} ${leg.vehicle.model} · ${leg.vehicle.registration_plate}`
                          : t('workspace.ui.vehicle')
                        const legReport = normalizeVehicleCheckReport(leg.vehicle_check_report)
                        const hasLegReport =
                          hasBilingualAgreement && hasVehicleCheckReportData(legReport)
                        const legMarksCount = legReport.out_marks.length + legReport.in_marks.length
                        const isLegReportExpanded = expandedLegReportId === leg.id
                        return (
                          <li
                            key={leg.id}
                            className="border-line bg-surface-muted space-y-2 rounded-md border px-3 py-2 text-[0.75rem]"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-ink font-medium">
                                  #{leg.sequence_no} · {legVehicleName}
                                  {leg.ended_at === null
                                    ? t('workspace.extra.rentalOps.currentSuffix')
                                    : ''}
                                </p>
                                <p className="text-ink-subtle">
                                  {when(leg.started_at)}
                                  {leg.ended_at
                                    ? ` → ${when(leg.ended_at)}`
                                    : t('workspace.extra.rentalOps.activeArrow')}
                                  {leg.swap_reason !== 'initial'
                                    ? t('workspace.extra.rentalOps.reasonPrefix', {
                                        reason: leg.swap_reason,
                                      })
                                    : ''}
                                </p>
                              </div>
                              <div className="numeric flex items-center gap-3 text-end">
                                {hasLegReport ? (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={() =>
                                      setExpandedLegReportId(isLegReportExpanded ? null : leg.id)
                                    }
                                  >
                                    {t('workspace.extra.rentalOps.vehicleCheckReportTitle')}
                                    {legMarksCount > 0 ? ` (${legMarksCount})` : ''}
                                  </Button>
                                ) : null}
                                <div>
                                  <p className="text-ink">
                                    {leg.odometer_out.toLocaleString(locale)} →{' '}
                                    {leg.odometer_in !== null
                                      ? `${leg.odometer_in.toLocaleString(locale)} ${distanceUnit}`
                                      : t('workspace.extra.rentalOps.outLabel')}
                                  </p>
                                  {legDriven !== null ? (
                                    <p className="text-ink-muted">
                                      {legDriven.toLocaleString(locale)} {distanceUnit}
                                    </p>
                                  ) : null}
                                </div>
                              </div>
                            </div>
                            {isLegReportExpanded && hasLegReport ? (
                              <div className="border-line bg-surface rounded-md border p-2">
                                <VehicleCheckReportEditor value={legReport} mode="readonly" />
                              </div>
                            ) : null}
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                ) : null}

                {rental.notes ? (
                  <div className="border-line mt-4 border-t pt-3">
                    <p className="text-ink-subtle text-[0.75rem]">{t('workspace.ui.notes')}</p>
                    <p className="text-ink mt-1 text-[0.8125rem] whitespace-pre-wrap">
                      {rental.notes}
                    </p>
                  </div>
                ) : null}
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title={t('workspace.extra.rentalsUi.peopleTitle')}
                description={t('workspace.extra.rentalsUi.peopleDesc')}
              />
              <CardBody className="space-y-3">
                {board ? (
                  <Person
                    name={board.customer_name}
                    nameAr={board.customer_name_ar}
                    role={t('workspace.extra.rentalsUi.customerRole')}
                    to={customerDetailPath(board.customer_id)}
                  />
                ) : null}

                {board?.assigned_driver_id && board.assigned_driver_name ? (
                  <Person
                    name={board.assigned_driver_name}
                    nameAr={board.assigned_driver_name_ar}
                    role={t('workspace.extra.rentalsUi.assignedDriverRole')}
                    to={driverEditPath(board.assigned_driver_id)}
                    detail={
                      (board.assigned_driver_daily_minor ?? 0) > 0
                        ? `${formatMoney(board.assigned_driver_daily_minor ?? 0, rental.currency, { locale })} ${t('workspace.extra.rentalOps.perDayUnit')}`
                        : null
                    }
                  />
                ) : null}

                {drivers
                  .filter((driver) => !board || driver.customer_id !== board.customer_id)
                  .map((driver) => (
                    <Person
                      key={driver.id}
                      name={
                        driver.customer?.display_name ??
                        t('workspace.extra.rentalOps.unknownDriver')
                      }
                      role={t('workspace.extra.rentalsUi.authorisedDriverRole')}
                      to={customerDetailPath(driver.customer_id)}
                      detail={
                        driver.license_number
                          ? t('workspace.extra.rentalOps.licenceSummary', {
                              number: driver.license_number,
                              expiresSuffix: driver.license_expires_on
                                ? t('workspace.extra.rentalOps.expiresSuffix', {
                                    date: driver.license_expires_on,
                                  })
                                : '',
                            })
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
                title={t('workspace.extra.rentalOps.chargesTitle')}
                description={t('workspace.extra.rentalOps.chargesDesc')}
                actions={
                  canPassCreditNote || (canUpdate && isOpenAgreement) ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {canPassCreditNote ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          leadingIcon={<ReceiptText />}
                          onClick={() => setIsPassingCreditNote(true)}
                        >
                          {t('workspace.extra.rentalOps.passCreditNoteBtn')}
                        </Button>
                      ) : null}
                      {canUpdate && isOpenAgreement ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          leadingIcon={<Plus />}
                          aria-expanded={showAddCharge}
                          onClick={() => setShowAddCharge((open) => !open)}
                        >
                          {showAddCharge
                            ? t('workspace.extra.rentalOps.hideChargeForm')
                            : t('workspace.extra.rentalOps.addCharge')}
                        </Button>
                      ) : null}
                    </div>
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

            {hasCommissionPricing ? (
              <Card>
                <CardHeader
                  title={t('workspace.extra.rentalOps.agentCommissionSplit')}
                  description={t('workspace.extra.rentalOps.agentCommissionSplitDesc')}
                  actions={
                    canUpdate && rental.status !== 'cancelled' ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          if (!editingCommission) {
                            const amountMinor =
                              rental.commission_mode === 'per_day' ||
                              rental.commission_mode === 'per_month'
                                ? (rental.commission_rate_minor ?? 0)
                                : (rental.commission_amount_minor ?? 0)
                            setCommissionDraft({
                              mode:
                                rental.commission_mode ??
                                (rental.rate_plan === 'monthly' ? 'per_month' : 'per_day'),
                              amountInput:
                                amountMinor > 0
                                  ? minorToDecimalString(amountMinor, rental.currency)
                                  : '',
                              payeeMode: rental.commission_vendor_id
                                ? 'vendor'
                                : rental.commission_driver_id
                                  ? 'driver'
                                  : 'custom',
                              vendorId: rental.commission_vendor_id ?? '',
                              driverId: rental.commission_driver_id ?? '',
                              payeeName: rental.commission_payee_name ?? '',
                            })
                          }
                          setEditingCommission((prev) => !prev)
                        }}
                      >
                        {editingCommission
                          ? t('common.cancel')
                          : t('workspace.extra.rentalsUi.editCommission')}
                      </Button>
                    ) : undefined
                  }
                />
                <CardBody className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <p className="text-ink-subtle text-xs">
                        {t('workspace.extra.rentalsUi.customerRateTotal')}
                      </p>
                      <p className="text-ink numeric text-sm font-semibold">
                        {formatMoney(rental.total_minor, rental.currency, { locale })}
                      </p>
                    </div>
                    <div>
                      <p className="text-ink-subtle text-xs">
                        {t('workspace.extra.rentalsUi.agencyNetAfterCommission')}
                      </p>
                      <p className="text-ink numeric text-sm font-semibold">
                        {formatMoney(
                          Math.max(0, rental.total_minor - (rental.commission_amount_minor ?? 0)),
                          rental.currency,
                          { locale },
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="text-ink-subtle text-xs">
                        {t('workspace.extra.rentalsUi.agentCommission')}
                        {rental.commission_payee_name ? ` (${rental.commission_payee_name})` : ''}
                        {rental.commission_mode === 'per_day' &&
                        (rental.commission_rate_minor ?? 0) > 0
                          ? ` · ${rental.billable_days ?? 1} × ${formatMoney(
                              rental.commission_rate_minor ?? 0,
                              rental.currency,
                              { locale },
                            )}`
                          : rental.commission_mode === 'per_month' &&
                              (rental.commission_rate_minor ?? 0) > 0
                            ? ` · ${formatMoney(
                                rental.commission_rate_minor ?? 0,
                                rental.currency,
                                { locale },
                              )}/${t('workspace.extra.rentalOps.monthUnitShort')}`
                            : ''}
                      </p>
                      <p className="text-brand-700 numeric text-sm font-semibold">
                        {formatMoney(rental.commission_amount_minor ?? 0, rental.currency, {
                          locale,
                        })}
                      </p>
                    </div>
                  </div>

                  {hasPayables && (rental.commission_amount_minor ?? 0) > 0 ? (
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-ink-subtle">
                        {t('workspace.extra.rentalOps.syncedToPayablesHint')}
                      </span>
                      <ButtonLink variant="ghost" size="sm" to={paths.payables}>
                        {t('workspace.extra.rentalsUi.viewPayables')}
                      </ButtonLink>
                    </div>
                  ) : null}

                  {editingCommission && commissionDraft ? (
                    <div className="space-y-3 pt-2">
                      <CommissionFields
                        value={commissionDraft}
                        onChange={setCommissionDraft}
                        days={rental.billable_days ?? 1}
                        currency={rental.currency}
                        locale={locale}
                        customerTotalMinor={rental.total_minor}
                        monthlyDays={monthlyDays}
                      />
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="primary"
                          size="sm"
                          isLoading={saveCommission.isPending}
                          onClick={async () => {
                            const breakdown = computeCommissionBreakdown(
                              commissionDraft,
                              rental.billable_days ?? 1,
                              rental.currency,
                              rental.total_minor,
                              monthlyDays,
                            )
                            if (!breakdown.isValid) {
                              toast.error(t('workspace.extra.rentalOps.invalidCommissionError'))
                              return
                            }
                            try {
                              await saveCommission.mutateAsync({
                                mode: commissionDraft.mode,
                                rateMinor: breakdown.rateMinor,
                                amountMinor: breakdown.totalCommissionMinor,
                                payeeName: commissionDraft.payeeName.trim() || null,
                                vendorId: commissionDraft.vendorId || null,
                                driverId: commissionDraft.driverId || null,
                              })
                              setEditingCommission(false)
                              toast.success(t('workspace.extra.rentalOps.commissionUpdated'))
                            } catch (err) {
                              toast.error(
                                t('workspace.extra.rentalOps.couldNotUpdateCommission'),
                                toErrorMessage(err),
                              )
                            }
                          }}
                        >
                          {t('workspace.extra.rentalOps.saveCommission')}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </CardBody>
              </Card>
            ) : null}

            <PaymentsPanel
              rentalId={rentalId}
              customerId={rental.customer_id}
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
              rentalReference={rental.reference}
              customerName={board?.customer_name}
              customerNameAr={board?.customer_name_ar}
            />

            {/* Below payments, because what the customer owes is settled before
                what the hire cost the agency is even relevant. */}
            {canViewExpenses && hasExpenses ? (
              <RentalCostPanel
                rentalId={rentalId}
                locale={locale}
                canRecord={canRecordExpense && rental.status !== 'cancelled'}
                currency={rental.currency}
                commissionAmountMinor={rental.commission_amount_minor ?? 0}
                commissionPayeeName={rental.commission_payee_name}
                hasPayables={hasPayables}
              />
            ) : null}

            {(hasInvoices && canViewInvoices) || (hasTolls && canViewTolls) ? (
              <Card>
                <CardHeader
                  title={t('workspace.extra.rentalOps.invoicesAndTolls')}
                  description={t('workspace.extra.rentalOps.invoicesAndTollsDesc')}
                  actions={
                    <div className="flex flex-wrap items-center gap-2">
                      {hasAr && canViewPayments && (board?.balance_due_minor ?? 0) > 0 ? (
                        <ButtonLink variant="secondary" size="sm" to={paths.receivables}>
                          {t('workspace.extra.rentalOps.arLedger')}
                        </ButtonLink>
                      ) : null}
                      {hasInvoices && canCreateInvoices ? (
                        <ButtonLink
                          variant="secondary"
                          size="sm"
                          to={`${paths.invoiceNew}?rentalId=${rentalId}`}
                        >
                          {t('workspace.extra.rentalOps.createInvoice')}
                        </ButtonLink>
                      ) : null}
                      {hasInvoices &&
                      canCreateInvoices &&
                      rental.status !== 'cancelled' &&
                      rental.total_minor > 0 ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setIsPassingCreditNote(true)}
                        >
                          {t('workspace.extra.rentalOps.passCreditNoteBtn')}
                        </Button>
                      ) : null}
                      {hasTolls && canCreateTolls && rental.status !== 'cancelled' ? (
                        <ButtonLink
                          variant="secondary"
                          size="sm"
                          to={`${paths.tollsFinesNew}?rentalId=${rentalId}&vehicleId=${rental.vehicle_id}`}
                        >
                          {t('workspace.extra.rentalOps.logTollFine')}
                        </ButtonLink>
                      ) : null}
                    </div>
                  }
                />
                <CardBody className="space-y-4">
                  {hasInvoices && canViewInvoices ? (
                    <div className="space-y-2">
                      <p className="text-ink-subtle text-xs font-medium uppercase">
                        {t('workspace.extra.rentalOps.invoicesHeading')}
                      </p>
                      {(() => {
                        const rentalInvoices = (invoicesQuery.data ?? []).filter(
                          (i) => i.rental_id === rentalId,
                        )
                        if (rentalInvoices.length === 0) {
                          return (
                            <p className="text-ink-subtle text-xs">
                              {t('workspace.extra.rentalOps.noRentalInvoices')}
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
                        {t('workspace.extra.rentalOps.tollsFinesHeading')}
                      </p>
                      {(() => {
                        const rentalTolls = (tollsQuery.data ?? []).filter(
                          (t) => t.rental_id === rentalId,
                        )
                        if (rentalTolls.length === 0) {
                          return (
                            <p className="text-ink-subtle text-xs">
                              {t('workspace.extra.rentalOps.noRentalTolls')}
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
              <CardHeader title={t('workspace.extra.rentalOps.handOverCard')} />
              <CardBody>
                <dl className="space-y-3">
                  <Detail label={t('workspace.extra.rentalOps.collectedLabel')}>
                    {rental.picked_up_at
                      ? when(rental.picked_up_at)
                      : t('workspace.extra.rentalOps.notYet')}
                  </Detail>
                  <Detail label={t('workspace.extra.rentalOps.odometerOut')}>
                    {displayOdometerOut === null
                      ? '—'
                      : `${displayOdometerOut.toLocaleString(locale)} ${distanceUnit}`}
                  </Detail>
                  <Detail label={t('workspace.extra.rentalOps.fuelOut')}>
                    {displayFuelOut === null ? '—' : `${displayFuelOut}%`}
                  </Detail>
                  {rental.pickup_condition_notes ? (
                    <Detail label={t('workspace.extra.rentalOps.conditionOut')}>
                      {rental.pickup_condition_notes}
                    </Detail>
                  ) : null}

                  <Detail label={t('workspace.extra.rentalOps.returnedLabel')}>
                    {rental.returned_at
                      ? when(rental.returned_at)
                      : t('workspace.extra.rentalOps.notYet')}
                  </Detail>
                  <Detail label={t('workspace.extra.rentalOps.odometerIn')}>
                    {rental.return_odometer === null
                      ? '—'
                      : `${rental.return_odometer.toLocaleString(locale)} ${distanceUnit}`}
                  </Detail>
                  <Detail label={t('workspace.extra.rentalOps.fuelIn')}>
                    {rental.return_fuel_percent === null ? '—' : `${rental.return_fuel_percent}%`}
                  </Detail>
                  {rental.return_condition_notes ? (
                    <Detail label={t('workspace.extra.rentalOps.conditionIn')}>
                      {rental.return_condition_notes}
                    </Detail>
                  ) : null}

                  {totalDrivenKm !== null ? (
                    <Detail label={t('workspace.extra.rentalOps.totalDistanceCovered')}>
                      {totalDrivenKm.toLocaleString(locale)} {distanceUnit}
                      {assignments.length > 1
                        ? ` ${t('workspace.extra.rentalOps.combinedSuffix')}`
                        : ''}
                    </Detail>
                  ) : null}
                  {excessSummary && excessSummary.excessKm > 0 ? (
                    <Detail label={t('workspace.extra.rentalOps.excessDistance')}>
                      <span className="text-caution-700 font-medium">
                        {excessSummary.excessKm.toLocaleString(locale)} {distanceUnit}
                        {excessSummary.chargeMinor > 0
                          ? ` (${formatMoney(excessSummary.chargeMinor, rental.currency, { locale })})`
                          : ''}
                      </span>
                    </Detail>
                  ) : null}
                </dl>

                {openNonRevenueMovement ? (
                  <Alert
                    tone="caution"
                    className="mt-4"
                    title={t('workspace.extra.rentalOps.openMovementBlockingTitle')}
                  >
                    <div className="space-y-2">
                      <p>
                        {t('workspace.extra.rentalOps.openMovementBlockingDesc', {
                          operator: openNonRevenueMovement.operator_name,
                        })}
                      </p>
                      {movementCloseHref ? (
                        <div>
                          <ButtonLink to={movementCloseHref} size="sm" variant="secondary">
                            {t('workspace.extra.rentalOps.closeMovementBtn')}
                          </ButtonLink>
                        </div>
                      ) : null}
                    </div>
                  </Alert>
                ) : null}

                {canUpdate && (state('check-out').available || state('check-in').available) ? (
                  <div className="mt-4 space-y-2">
                    <Button
                      variant="secondary"
                      className="w-full"
                      disabled={state('check-out').available && Boolean(openNonRevenueMovement)}
                      onClick={() =>
                        setHandover(state('check-out').available ? 'pickup' : 'return')
                      }
                    >
                      {state('check-out').available
                        ? t('workspace.extra.rentalOps.checkOutBtn')
                        : t('workspace.extra.rentalOps.recordReturnBtn')}
                    </Button>
                    {state('swap-vehicle').available ? (
                      <Button
                        variant="ghost"
                        className="w-full"
                        leadingIcon={<Repeat className="size-4" />}
                        onClick={() => setIsSwapping(true)}
                      >
                        {t('workspace.extra.rentalOps.assignReplacementTitle')}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </CardBody>
            </Card>
          </div>

          <div className={cn('space-y-6 lg:block', mobileTab !== 'documents' && 'hidden')}>
            {canUpdate && rental.status !== 'completed' && rental.status !== 'cancelled' ? (
              <Card>
                <CardHeader
                  title={
                    hasBilingualAgreement
                      ? t('workspace.extra.rentalOps.mileageAgreementOptions')
                      : t('workspace.extra.rentalOps.rentalTypeMileageLimit')
                  }
                  description={
                    hasBilingualAgreement
                      ? t('workspace.extra.rentalOps.mileageAgreementOptionsDesc')
                      : t('workspace.extra.rentalOps.rentalTypeMileageDesc')
                  }
                  actions={
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        if (!editingAgreementMeta) {
                          setRatePlanDraft(rental.rate_plan ?? 'daily')
                          setGraceMinutesDraft(activeGraceMinutes)
                          setAgreementMetaDraft({
                            kmsAllowed:
                              rental.kms_allowed !== null && rental.kms_allowed !== undefined
                                ? String(rental.kms_allowed)
                                : '',
                            excessKmRate:
                              (rental.excess_km_rate_minor ?? 0) > 0
                                ? minorToDecimalString(
                                    rental.excess_km_rate_minor ?? 0,
                                    rental.currency,
                                  )
                                : '',
                            cdwChoice:
                              rental.cdw_accepted === true
                                ? 'agreed'
                                : rental.cdw_accepted === false
                                  ? 'declined'
                                  : 'unset',
                            paiChoice:
                              rental.pai_accepted === true
                                ? 'agreed'
                                : rental.pai_accepted === false
                                  ? 'declined'
                                  : 'unset',
                            documentsDeposited: rental.documents_deposited ?? '',
                            documentsDepositedExpiry: rental.documents_deposited_expiry ?? '',
                            deliveredBy: rental.delivered_by ?? '',
                            collectedBy: rental.collected_by ?? '',
                          })
                        }
                        setEditingAgreementMeta((prev) => !prev)
                      }}
                    >
                      {editingAgreementMeta
                        ? t('workspace.extra.rentalOps.closeBtn')
                        : t('workspace.extra.rentalOps.editBtn')}
                    </Button>
                  }
                />
                {editingAgreementMeta && agreementMetaDraft ? (
                  <CardBody className="space-y-3">
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <Field label={t('workspace.extra.rentalOps.rentalType')}>
                        <Select
                          value={ratePlanDraft}
                          onChange={(e) => setRatePlanDraft(e.target.value as RentalRatePlan)}
                          options={ratePlanOptions}
                        />
                      </Field>
                      <GracePeriodField
                        label={t('workspace.extra.rentalOps.gracePeriodLabel')}
                        value={graceMinutesDraft}
                        onChange={setGraceMinutesDraft}
                      />
                      <Field label={t('workspace.extra.rentalOps.allowedKm')}>
                        <Input
                          type="number"
                          min={0}
                          value={agreementMetaDraft.kmsAllowed}
                          placeholder={t('workspace.extra.rentalOps.unlimitedPlaceholder')}
                          onChange={(e) =>
                            setAgreementMetaDraft({
                              ...agreementMetaDraft,
                              kmsAllowed: e.target.value,
                            })
                          }
                        />
                      </Field>
                      <Field
                        label={t('workspace.extra.rentalOps.excessKmRateShort', {
                          currency: rental.currency,
                        })}
                      >
                        <Input
                          inputMode="decimal"
                          prefix={getCurrencySymbol(rental.currency, locale)}
                          value={agreementMetaDraft.excessKmRate}
                          placeholder={formatCurrencyZeroPlaceholder(rental.currency)}
                          onChange={(e) =>
                            setAgreementMetaDraft({
                              ...agreementMetaDraft,
                              excessKmRate: e.target.value,
                            })
                          }
                        />
                      </Field>
                    </div>
                    {hasBilingualAgreement ? (
                      <AgreementMetaFields
                        value={agreementMetaDraft}
                        onChange={setAgreementMetaDraft}
                        currency={rental.currency}
                        hideMileageFields
                      />
                    ) : null}
                    <div className="flex justify-end gap-2">
                      <Button
                        variant="primary"
                        size="sm"
                        isLoading={saveAgreementMeta.isPending}
                        onClick={async () => {
                          const trimmedKms = agreementMetaDraft.kmsAllowed.trim()
                          const kmsVal = trimmedKms ? Number(trimmedKms) : null
                          if (kmsVal !== null && (!Number.isInteger(kmsVal) || kmsVal < 0)) {
                            toast.error(t('workspace.extra.rentalOps.kmsAllowedWholeErrorShort'))
                            return
                          }
                          const trimmedRate = agreementMetaDraft.excessKmRate.trim()
                          const excessVal = trimmedRate
                            ? parseMoneyToMinor(trimmedRate, rental.currency)
                            : 0
                          if (excessVal === null || excessVal < 0) {
                            toast.error(t('workspace.extra.rentalOps.enterValidExcessRate'))
                            return
                          }
                          try {
                            await saveAgreementMeta.mutateAsync({
                              ratePlan: ratePlanDraft,
                              kmsAllowed: kmsVal,
                              excessKmRateMinor: excessVal,
                              returnGraceMinutes: graceMinutesDraft,
                              cdwAccepted:
                                agreementMetaDraft.cdwChoice === 'unset'
                                  ? null
                                  : agreementMetaDraft.cdwChoice === 'agreed',
                              paiAccepted:
                                agreementMetaDraft.paiChoice === 'unset'
                                  ? null
                                  : agreementMetaDraft.paiChoice === 'agreed',
                              documentsDeposited:
                                agreementMetaDraft.documentsDeposited.trim() || null,
                              documentsDepositedExpiry:
                                agreementMetaDraft.documentsDepositedExpiry.trim() || null,
                              deliveredBy: agreementMetaDraft.deliveredBy.trim() || null,
                              collectedBy: agreementMetaDraft.collectedBy.trim() || null,
                            })
                            setEditingAgreementMeta(false)
                            toast.success(
                              t('workspace.extra.rentalOps.detailsSavedToast'),
                              t('workspace.extra.rentalOps.reissueUpdatesHint'),
                            )
                          } catch (err) {
                            toast.error(
                              t('workspace.extra.rentalOps.couldNotSaveDetails'),
                              toErrorMessage(err),
                            )
                          }
                        }}
                      >
                        {t('workspace.extra.rentalOps.saveDetails')}
                      </Button>
                    </div>
                  </CardBody>
                ) : null}
              </Card>
            ) : null}

            {hasBilingualAgreement ? (
              <Card>
                <CardHeader
                  title={t('workspace.extra.rentalOps.vehicleCheckReportTitle')}
                  description={t('workspace.extra.rentalOps.vehicleCheckReportDesc')}
                  actions={
                    canUpdate && rental.status !== 'cancelled' ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          if (!editingCheckReport) {
                            setCheckReportDraft(
                              normalizeVehicleCheckReport(rental.vehicle_check_report),
                            )
                          }
                          setEditingCheckReport((prev) => !prev)
                        }}
                      >
                        {editingCheckReport
                          ? t('workspace.extra.rentalOps.closeBtn')
                          : t('workspace.extra.rentalOps.editBtn')}
                      </Button>
                    ) : null
                  }
                />
                <CardBody className="space-y-3">
                  <VehicleCheckReportEditor
                    value={
                      editingCheckReport && checkReportDraft
                        ? checkReportDraft
                        : normalizeVehicleCheckReport(rental.vehicle_check_report)
                    }
                    onChange={editingCheckReport ? setCheckReportDraft : undefined}
                    mode={editingCheckReport ? 'full' : 'readonly'}
                  />
                  {editingCheckReport && checkReportDraft ? (
                    <div className="flex justify-end gap-2">
                      <Button
                        variant="primary"
                        size="sm"
                        isLoading={saveVehicleCheckReport.isPending}
                        onClick={async () => {
                          try {
                            await saveVehicleCheckReport.mutateAsync(
                              hasVehicleCheckReportData(checkReportDraft) ? checkReportDraft : null,
                            )
                            setEditingCheckReport(false)
                            toast.success(t('workspace.extra.rentalOps.checkReportSavedToast'))
                          } catch (err) {
                            toast.error(
                              t('workspace.extra.rentalOps.couldNotSaveCheckReport'),
                              toErrorMessage(err),
                            )
                          }
                        }}
                      >
                        {t('workspace.extra.rentalOps.saveCheckReportBtn')}
                      </Button>
                    </div>
                  ) : null}
                </CardBody>
              </Card>
            ) : null}

            <ContractPanel
              rentalId={rentalId}
              organizationId={organization.id}
              canIssue={canUpdate && state('issue-contract').available}
              canIssueReason={state('issue-contract').reason}
              locale={locale}
              timeZone={timeZone}
              rentalStatus={rental.status}
              onReopen={canReopen ? () => setIsReopening(true) : undefined}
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
            handover === 'pickup' ? (board?.vehicle_odometer ?? null) : currentLegOdometerOut
          }
          currentFuelPercent={
            handover === 'pickup'
              ? (board?.vehicle_fuel_percent ?? null)
              : (openAssignment?.fuel_out ??
                rental.pickup_fuel_percent ??
                board?.vehicle_fuel_percent ??
                null)
          }
          endsAt={rental.ends_at}
          dailyRateMinor={rental.daily_rate_minor}
          currency={rental.currency}
          locale={locale}
          pickupFuelPercent={openAssignment?.fuel_out ?? rental.pickup_fuel_percent}
          kmsAllowed={rental.kms_allowed ?? null}
          excessKmRateMinor={rental.excess_km_rate_minor ?? 0}
          priorSegmentsKm={priorSegmentsKm}
          returnGraceMinutes={activeGraceMinutes}
          showVehicleCheckReport={hasBilingualAgreement}
          initialVehicleCheckReport={rental.vehicle_check_report ?? null}
          openMovement={handover === 'pickup' ? openNonRevenueMovement : null}
          movementCloseHref={handover === 'pickup' ? movementCloseHref : null}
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

      {isEditingAgreement ? (
        <EditAgreementDialog
          open
          onOpenChange={setIsEditingAgreement}
          rentalId={rentalId}
          vehicleId={rental.vehicle_id}
          customerId={rental.customer_id}
          startsAt={rental.starts_at}
          endsAt={rental.ends_at}
          ratePlan={rental.rate_plan ?? 'daily'}
          dailyRateMinor={rental.daily_rate_minor}
          monthlyRateMinor={rental.monthly_rate_minor ?? null}
          extrasMinor={rental.extras_minor}
          nonBaseDiscountMinor={nonBaseDiscountMinor}
          taxRateBps={rental.tax_rate_bps}
          taxableExtrasNetMinor={taxableExtrasNetMinor}
          amountPaidMinor={rental.amount_paid_minor}
          currency={rental.currency}
          locale={locale}
          timeZone={timeZone}
          returnGraceMinutes={activeGraceMinutes}
          monthlyDays={monthlyDays}
          commissionMode={rental.commission_mode}
          commissionRateMinor={rental.commission_rate_minor ?? 0}
          commissionAmountMinor={rental.commission_amount_minor ?? 0}
        />
      ) : null}

      {isPassingCreditNote ? (
        <PassCreditNoteDialog
          open
          onOpenChange={setIsPassingCreditNote}
          rentalId={rentalId}
          rentalReference={rental.reference}
          customerId={rental.customer_id}
          vehiclePlate={board?.vehicle_plate}
          customerName={board?.customer_name}
          currency={rental.currency}
          locale={locale}
          timeZone={timeZone}
          totalMinor={rental.total_minor}
          amountPaidMinor={rental.amount_paid_minor}
          preTaxNetMinor={preTaxNetMinor}
          taxRateBps={rental.tax_rate_bps}
          taxLabel={rental.tax_label}
          lineCount={lines.length}
          createFormalCreditNote={hasInvoices && canCreateInvoices}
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
          returnGraceMinutes={activeGraceMinutes}
          currentBillableDays={rental.billable_days ?? 1}
          monthlyDays={monthlyDays}
          commissionMode={rental.commission_mode}
          commissionRateMinor={rental.commission_rate_minor ?? 0}
          commissionAmountMinor={rental.commission_amount_minor ?? 0}
          kmsAllowed={rental.kms_allowed}
          ratePlan={rental.rate_plan ?? 'daily'}
          distanceUnit={distanceUnit}
          mileageDefaults={mileageDefaults}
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

      {isSwapping ? (
        <ReplaceVehicleDialog
          open
          onOpenChange={setIsSwapping}
          rentalId={rentalId}
          currentVehicleLabel={vehicleLabel}
          currentLegOdometerOut={currentLegOdometerOut}
          endsAt={rental.ends_at}
          timeZone={timeZone}
          distanceUnit={distanceUnit}
          locale={locale}
          showVehicleCheckReport={hasBilingualAgreement}
          initialVehicleCheckReport={rental.vehicle_check_report ?? null}
        />
      ) : null}

      <ConfirmDialog
        open={isCancelling}
        onOpenChange={(open) => {
          setIsCancelling(open)
          if (!open) setCancelReason('')
        }}
        title={t('workspace.extra.rentalOps.cancelReservationTitle')}
        description={t('workspace.extra.rentalOps.cancelReservationDesc')}
        confirmLabel={t('workspace.extra.rentalOps.cancelReservationBtn')}
        isPending={cancelRental.isPending}
        onConfirm={() => void confirmCancel()}
      >
        <Field
          label={t('workspace.extra.rentalOps.whyLabel')}
          hint={t('workspace.extra.rentalOps.whyCancelHint')}
        >
          <Input
            value={cancelReason}
            onChange={(event) => setCancelReason(event.target.value)}
            maxLength={500}
            placeholder={t('workspace.extra.rentalOps.cancelReasonPlaceholder')}
          />
        </Field>
      </ConfirmDialog>

      <ConfirmDialog
        open={isDeleting}
        onOpenChange={setIsDeleting}
        title={t('workspace.extra.rentalOps.deleteRentalTitle', { reference: rental.reference })}
        description={t('workspace.extra.rentalOps.deleteRentalDesc')}
        confirmLabel={t('workspace.extra.rentalOps.deleteRentalBtn')}
        tone="danger"
        isPending={deleteRental.isPending}
        onConfirm={() => void confirmDelete()}
      >
        <div className="space-y-2.5 text-[0.8125rem]">
          {rental.status === 'active' ? (
            <p className="text-ink font-medium">
              {t('workspace.extra.rentalOps.vehicleReleasedWarning')}
            </p>
          ) : null}
          {deleteImpactQuery.isLoading ? (
            <p className="text-ink-subtle">
              {t('workspace.extra.rentalOps.checkingLinkedRecords')}
            </p>
          ) : (
            (() => {
              const impact = deleteImpactQuery.data
              const relatedItems = impact
                ? [
                    {
                      label: t('workspace.extra.rentalOps.impactLineItems'),
                      count: impact.line_item_count,
                    },
                    {
                      label: t('workspace.extra.rentalOps.impactPayments'),
                      count: impact.payment_count,
                    },
                    {
                      label: t('workspace.extra.rentalOps.impactContracts'),
                      count: impact.contract_count,
                    },
                    {
                      label: t('workspace.extra.rentalOps.impactPhotos'),
                      count: impact.photo_count,
                    },
                    {
                      label: t('workspace.extra.rentalOps.impactDrivers'),
                      count: impact.driver_count,
                    },
                    {
                      label: t('workspace.extra.rentalOps.impactSwaps'),
                      count: impact.assignment_count,
                    },
                    {
                      label: t('workspace.extra.rentalOps.impactInvoices'),
                      count: impact.invoice_count,
                    },
                    {
                      label: t('workspace.extra.rentalOps.impactApBills'),
                      count: impact.ap_bill_count,
                    },
                    {
                      label: t('workspace.extra.rentalOps.impactTolls'),
                      count: impact.toll_fine_count,
                    },
                    {
                      label: t('workspace.extra.rentalOps.impactExpenses'),
                      count: impact.expense_count,
                    },
                  ].filter((item) => item.count > 0)
                : []

              return (
                <>
                  <p className="text-ink-muted">
                    {t('workspace.extra.rentalOps.allLinkedDeletedDesc')}
                  </p>
                  {relatedItems.length > 0 ? (
                    <ul className="text-ink-muted list-disc space-y-1 ps-4">
                      {relatedItems.map((item) => (
                        <li key={item.label}>
                          {item.label}: <span className="text-ink font-medium">{item.count}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-ink-subtle">
                      {t('workspace.extra.rentalOps.noLinkedRecords')}
                    </p>
                  )}
                </>
              )
            })()
          )}
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={isReopening}
        onOpenChange={setIsReopening}
        title={t('workspace.extra.rentalOps.reopenAgreementTitle')}
        description={t('workspace.extra.rentalOps.reopenAgreementDesc')}
        confirmLabel={t('workspace.extra.rentalOps.reopenAgreementBtn')}
        isPending={reopenRental.isPending}
        onConfirm={() => void confirmReopen()}
      />

      <ConfirmDialog
        open={isCompletingConfirm}
        onOpenChange={setIsCompletingConfirm}
        title={t('workspace.extra.rentalOps.completeWithUnsettledTitle')}
        description={t('workspace.extra.rentalOps.completeWithUnsettledDesc')}
        confirmLabel={t('workspace.extra.rentalOps.completeAnywayBtn')}
        isPending={completeRental.isPending}
        onConfirm={() => void executeComplete()}
      >
        <ul className="text-ink-muted list-disc space-y-1 ps-4 text-[0.8125rem]">
          {rental.balance_due_minor > 0 ? (
            <li>
              {t('workspace.extra.rentalOps.stillOwedLabel', {
                amount: formatMoney(rental.balance_due_minor, rental.currency, { locale }),
              })}
            </li>
          ) : null}
          {hasMissingAgreedDeposit ? (
            <li>
              {t('workspace.extra.rentalOps.agreedDepositMissing', {
                amount: formatMoney(rental.deposit_minor, rental.currency, { locale }),
              })}
            </li>
          ) : null}
        </ul>
      </ConfirmDialog>

      {showStickyMobileBar && (!isMobileV2 || mobileTab !== 'overview') ? (
        <div className="border-line bg-surface/95 sticky bottom-0 z-30 -mx-4 flex items-center justify-between gap-2 border-t px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md sm:-mx-6 sm:px-6 lg:hidden">
          <div className="min-w-0 flex-1">
            {canLifecyclePrimary && next ? (
              <Button
                variant="primary"
                className="w-full"
                leadingIcon={<Check />}
                disabled={checkOutBlockedByMovement}
                onClick={() => void runPrimary()}
                isLoading={confirmRental.isPending || completeRental.isPending}
              >
                {actionLabel(next)}
              </Button>
            ) : canPayPrimary ? (
              <Button
                variant="primary"
                className="w-full"
                leadingIcon={<Wallet />}
                onClick={() => setPayment('charge')}
              >
                {t('workspace.extra.rentalsUi.recordPayment')}
              </Button>
            ) : canRefundDepositPrimary ? (
              <Button
                variant="primary"
                className="w-full"
                leadingIcon={<RotateCcw />}
                onClick={() => setPayment('refund-deposit')}
              >
                {t('workspace.extra.rentalsUi.refundDeposit')}
              </Button>
            ) : canReopen ? (
              <Button
                variant="secondary"
                className="w-full"
                leadingIcon={<RotateCcw />}
                onClick={() => setIsReopening(true)}
                isLoading={reopenRental.isPending}
              >
                {t('workspace.extra.rentalOps.reopenAgreementBtn')}
              </Button>
            ) : (
              <span className="text-ink-subtle text-xs">
                {rental.balance_due_minor > 0
                  ? `${formatMoney(rental.balance_due_minor, rental.currency, { locale })} ${t('workspace.extra.financeUi.owed').toLowerCase()}`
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
  nameAr,
  role,
  to,
  detail,
}: {
  name: string
  nameAr?: string | null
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
        {nameAr && nameAr !== name ? (
          <p dir="rtl" className="text-ink-subtle truncate text-[0.75rem]">
            {nameAr}
          </p>
        ) : null}
        <p className="text-ink-subtle truncate text-[0.75rem]">
          {role}
          {detail ? ` · ${detail}` : ''}
        </p>
      </div>
    </div>
  )
}
