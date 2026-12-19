import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  Camera,
  Check,
  ChevronRight,
  FileSignature,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Phone,
  Plus,
  ReceiptText,
  Repeat,
  RotateCcw,
  Shield,
  Trash2,
  Wallet,
  X,
  XCircle,
} from 'lucide-react'
import { Link } from 'react-router-dom'

import { customerDetailPath, paths, vehicleDetailPath } from '@/app/routes/paths'
import { OverdueBadge, RentalStatusBadge } from '@/features/rentals/components/RentalBadges'
import type { RentalAction } from '@/features/rentals/lifecycle'
import { formatDateTime } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import { cn } from '@/lib/utils/cn'
import type { RentalBoardEntry } from '@/types/database'

export type MobileRentalTabId = 'overview' | 'charges' | 'money' | 'photos' | 'documents'

export interface MobileRentalDetailViewProps {
  rental: {
    id: string
    reference: string
    status: RentalBoardEntry['status']
    starts_at: string
    ends_at: string
    pickup_location: string | null
    return_location: string | null
    currency: string
    total_minor: number
    amount_paid_minor: number
    balance_due_minor: number
    deposit_held_minor: number
    deposit_minor: number
    billable_days: number | null
    tax_rate_bps: number
    returned_at: string | null
    vehicle_id: string
    customer_id: string
    contract_status?: string | null
    contract_signed_at?: string | null
  }
  board?: RentalBoardEntry
  customer?: {
    display_name?: string
    phone?: string | null
  } | null
  thumbUrl?: string
  locale: string
  timeZone: string
  nextAction: RentalAction | null
  nextActionAvailable: boolean
  nextActionReason?: string | null
  nextActionLabel: string
  checkOutBlockedByMovement: boolean
  openMovementOperator?: string | null
  movementCloseHref?: string | null
  canUpdate: boolean
  canRecordPayment: boolean
  canDelete: boolean
  canEditAgreement: boolean
  canPassCreditNote: boolean
  canReopen: boolean
  canLifecyclePrimary: boolean
  canPayPrimary: boolean
  canRefundDepositPrimary: boolean
  isPendingPrimary: boolean
  menuActions: RentalAction[]
  actionState: (action: RentalAction) => { available: boolean; reason?: string | null }
  actionLabel: (action: RentalAction) => string
  lineCount: number
  isActionsOpen: boolean
  onOpenActions: (open: boolean) => void
  onSelectTab: (tab: MobileRentalTabId) => void
  onRunPrimary: () => void
  onOpenPayment: (intent: 'charge' | 'refund-deposit') => void
  canCreateInvoice: boolean
  canCreateToll: boolean
  onAddCharge: () => void
  onExtend: () => void
  onSubstitute: () => void
  onSwap: () => void
  onEditAgreement: () => void
  onPassCreditNote: () => void
  onReopen: () => void
  onCancelRental: () => void
  onDeleteRental: () => void
}

function getWhatsAppUrl(phone: string, text: string) {
  const digits = phone.replace(/[^0-9]/g, '')
  if (!digits) return null
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'C'
  if (parts.length === 1) return (parts[0]?.slice(0, 2) ?? 'C').toUpperCase()
  return `${parts[0]?.[0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase()
}

export function MobileRentalDetailView({
  rental,
  board,
  customer,
  thumbUrl,
  locale,
  timeZone,
  nextAction,
  nextActionAvailable,
  nextActionReason,
  nextActionLabel,
  checkOutBlockedByMovement,
  openMovementOperator,
  movementCloseHref,
  canUpdate,
  canRecordPayment,
  canDelete,
  canEditAgreement,
  canPassCreditNote,
  canReopen,
  canLifecyclePrimary,
  canPayPrimary,
  canRefundDepositPrimary,
  isPendingPrimary,
  menuActions,
  actionState,
  actionLabel,
  lineCount,
  isActionsOpen,
  onOpenActions,
  onSelectTab,
  onAddCharge,
  onRunPrimary,
  onOpenPayment,
  onExtend,
  canCreateInvoice,
  canCreateToll,
  onSubstitute,
  onSwap,
  onEditAgreement,
  onPassCreditNote,
  onReopen,
  onCancelRental,
  onDeleteRental,
}: MobileRentalDetailViewProps) {
  const { t } = useAppTranslation()

  const customerName = board?.customer_name ?? customer?.display_name ?? 'Customer'
  const vehicleTitle = board
    ? `${board.vehicle_make} ${board.vehicle_model}`.trim()
    : t('workspace.extra.rentalOps.vehicleFallback')
  const vehiclePlate = board?.vehicle_plate ?? ''
  const phone = customer?.phone ?? null
  const waUrl = phone
    ? getWhatsAppUrl(
        phone,
        `Hello ${customerName}, regarding rental ${rental.reference} (${vehicleTitle}).`,
      )
    : null

  const money = (minor: number) => formatMoney(minor, rental.currency, { locale })
  const taxPct = rental.tax_rate_bps > 0 ? ` · GST ${rental.tax_rate_bps / 100}%` : ''
  const contractStatusLine =
    rental.contract_signed_at || board?.contract_signed_at
      ? 'Signed · PDF'
      : board?.contract_status === 'issued'
        ? 'Issued · awaiting signature'
        : 'View & issue agreement'

  const showPrimaryBar =
    canLifecyclePrimary ||
    canReopen ||
    canPayPrimary ||
    canRefundDepositPrimary ||
    canUpdate ||
    canRecordPayment ||
    canDelete

  return (
    <div className="space-y-3.5 pb-28">
      {/* Top nav row */}
      <div className="flex items-center justify-between pt-1">
        <Link
          to={paths.rentals}
          className="text-brand-800 inline-flex items-center gap-1.5 text-[16px] font-medium"
        >
          <ArrowLeft className="size-[18px] rtl:rotate-180" aria-hidden="true" />
          <span>{t('workspace.pages.rentalsTitle')}</span>
        </Link>

        <div className="flex items-center gap-2">
          {waUrl ? (
            <a
              href={waUrl}
              target="_blank"
              rel="noreferrer"
              aria-label="WhatsApp"
              className="bg-surface border-line/60 text-positive-700 flex size-10 items-center justify-center rounded-full border shadow-sm"
            >
              <MessageCircle className="size-[19px]" aria-hidden="true" />
            </a>
          ) : null}
          {canUpdate || canRecordPayment || canDelete ? (
            <button
              type="button"
              onClick={() => onOpenActions(true)}
              aria-label={t('workspace.extra.rentalsUi.moreActions')}
              className="bg-surface border-line/60 text-ink flex size-10 items-center justify-center rounded-full border shadow-sm"
            >
              <MoreHorizontal className="size-[19px]" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Block / warning alerts */}
      {checkOutBlockedByMovement && openMovementOperator ? (
        <div className="bg-caution-50 text-caution-700 flex items-start gap-2.5 rounded-[16px] p-3.5 text-[13.5px]">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">
              {t('workspace.extra.rentalOps.openMovementBlockingTitle')}
            </p>
            <p className="opacity-90">
              {t('workspace.extra.rentalOps.openMovementBlockingDesc', {
                operator: openMovementOperator,
              })}
            </p>
            {movementCloseHref ? (
              <Link to={movementCloseHref} className="inline-block font-semibold underline">
                Close NRM now
              </Link>
            ) : null}
          </div>
        </div>
      ) : nextAction && !nextActionAvailable && nextActionReason ? (
        <div className="bg-caution-50 text-caution-700 rounded-[16px] p-3.5 text-[13.5px]">
          <p className="font-semibold">
            {t('workspace.extra.rentalOps.cannotActionYet', {
              action: nextActionLabel.toLowerCase(),
            })}
          </p>
          <p className="mt-0.5 opacity-90">{nextActionReason}</p>
        </div>
      ) : null}

      {/* Hero Card */}
      <div className="mobile-v2-card rounded-[20px] p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <RentalStatusBadge status={rental.status} returnedAt={rental.returned_at} />
              <OverdueBadge isOverdue={board?.is_overdue ?? false} />
            </div>
            <p className="identifier text-ink-subtle mt-2 text-[13px] font-medium">
              {rental.reference}
            </p>
            <Link
              to={vehicleDetailPath(rental.vehicle_id)}
              className="text-ink mt-0.5 block truncate text-[21px] leading-tight font-bold tracking-[-0.02em]"
            >
              {vehicleTitle}
            </Link>
            {vehiclePlate ? (
              <p className="identifier text-ink-muted mt-0.5 text-[13.5px]">{vehiclePlate}</p>
            ) : null}
          </div>

          {thumbUrl ? (
            <img
              src={thumbUrl}
              alt={vehicleTitle}
              className="bg-surface-inset h-16 w-24 shrink-0 rounded-[12px] object-cover"
            />
          ) : null}
        </div>
      </div>

      {/* Customer card */}
      <div className="mobile-v2-card flex items-center gap-3 rounded-[18px] p-3.5">
        <div className="bg-brand-50 text-brand-800 flex size-11 shrink-0 items-center justify-center rounded-full text-[14px] font-bold">
          {getInitials(customerName)}
        </div>
        <Link to={customerDetailPath(rental.customer_id)} className="min-w-0 flex-1">
          <p className="text-ink truncate text-[16px] font-semibold">{customerName}</p>
          <p className="text-ink-muted truncate text-[13.5px]">
            {phone ?? t('workspace.ui.customer')}
          </p>
        </Link>
        {phone ? (
          <div className="flex shrink-0 items-center gap-2">
            <a
              href={`tel:${phone}`}
              aria-label={`Call ${customerName}`}
              className="bg-surface-inset text-ink flex size-9 items-center justify-center rounded-full"
            >
              <Phone className="size-4" aria-hidden="true" />
            </a>
            {waUrl ? (
              <a
                href={waUrl}
                target="_blank"
                rel="noreferrer"
                aria-label={`WhatsApp ${customerName}`}
                className="bg-positive-50 text-positive-700 flex size-9 items-center justify-center rounded-full"
              >
                <MessageCircle className="size-4" aria-hidden="true" />
              </a>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Pickup / Return split card */}
      <div className="mobile-v2-card divide-line grid grid-cols-2 divide-x overflow-hidden rounded-[18px]">
        <div className="p-3.5">
          <p className="text-ink-subtle text-[12px] font-semibold uppercase">
            {t('workspace.extra.rentalsUi.collection')}
          </p>
          <p className="text-ink mt-1 text-[14px] font-semibold">
            {formatDateTime(new Date(rental.starts_at), { locale, timeZone })}
          </p>
          {rental.pickup_location ? (
            <p className="text-ink-muted mt-0.5 truncate text-[12.5px]">{rental.pickup_location}</p>
          ) : null}
        </div>
        <div className="p-3.5">
          <p className="text-ink-subtle text-[12px] font-semibold uppercase">
            {t('workspace.extra.rentalsUi.returnLabel')}
          </p>
          <p className="text-ink mt-1 text-[14px] font-semibold">
            {formatDateTime(new Date(rental.ends_at), { locale, timeZone })}
          </p>
          {rental.return_location ? (
            <p className="text-ink-muted mt-0.5 truncate text-[12.5px]">{rental.return_location}</p>
          ) : null}
        </div>
      </div>

      {/* Financial summary card */}
      <div className="mobile-v2-card space-y-2.5 rounded-[18px] p-4">
        <div className="flex items-center justify-between text-[15px]">
          <span className="text-ink-muted">{t('workspace.ui.total')}</span>
          <span data-numeric="" className="text-ink font-medium">
            {money(rental.total_minor)}
          </span>
        </div>
        <div className="flex items-center justify-between text-[15px]">
          <span className="text-ink-muted">{t('workspace.ui.statusPaid')}</span>
          <span data-numeric="" className="text-positive-700 font-semibold">
            {money(rental.amount_paid_minor)}
          </span>
        </div>
        <div className="border-line flex items-center justify-between border-t pt-2.5">
          <span className="text-ink text-[15px] font-semibold">
            {t('workspace.extra.financeUi.balanceDueCol')}
          </span>
          <span
            data-numeric=""
            className={cn(
              'text-[18px] font-bold',
              rental.balance_due_minor > 0 ? 'text-critical-600' : 'text-positive-700',
            )}
          >
            {money(rental.balance_due_minor)}
          </span>
        </div>

        {rental.deposit_held_minor > 0 || (canRecordPayment && rental.balance_due_minor > 0) ? (
          <div className="flex items-center justify-between pt-1 text-[13.5px]">
            <span className="text-ink-subtle inline-flex items-center gap-1.5">
              <Shield className="size-3.5" aria-hidden="true" />
              {rental.deposit_held_minor > 0
                ? `Deposit held ${money(rental.deposit_held_minor)}`
                : rental.deposit_minor > 0
                  ? `Agreed deposit ${money(rental.deposit_minor)}`
                  : 'No deposit held'}
            </span>
            {canRecordPayment && rental.balance_due_minor > 0 && rental.status !== 'cancelled' ? (
              <button
                type="button"
                onClick={() => onOpenPayment('charge')}
                className="text-brand-800 text-[15px] font-semibold"
              >
                {t('workspace.extra.financeUi.collect', { defaultValue: 'Collect' })}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Navigation rows card */}
      <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[18px]">
        <button
          type="button"
          onClick={() => onSelectTab('charges')}
          className="active:bg-surface-muted flex min-h-[56px] w-full items-center gap-3 px-4 py-3 text-start transition-colors"
        >
          <div className="bg-surface-inset text-ink-muted flex size-9 shrink-0 items-center justify-center rounded-[10px]">
            <ReceiptText className="size-[19px]" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-ink text-[16px] font-semibold">Charges</p>
            <p className="text-ink-muted truncate text-[13.5px]">
              {rental.billable_days ?? 1} days · {lineCount} line{lineCount === 1 ? '' : 's'}
              {taxPct}
            </p>
          </div>
          <ChevronRight className="text-ink-subtle size-4 shrink-0 rtl:rotate-180" />
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('money')}
          className="active:bg-surface-muted flex min-h-[56px] w-full items-center gap-3 px-4 py-3 text-start transition-colors"
        >
          <div className="bg-surface-inset text-ink-muted flex size-9 shrink-0 items-center justify-center rounded-[10px]">
            <Wallet className="size-[19px]" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-ink text-[16px] font-semibold">
              {t('workspace.pages.rentalTabPayments')}
            </p>
            <p className="text-ink-muted truncate text-[13.5px]">
              Paid {money(rental.amount_paid_minor)} · Invoices & tolls
            </p>
          </div>
          <ChevronRight className="text-ink-subtle size-4 shrink-0 rtl:rotate-180" />
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('documents')}
          className="active:bg-surface-muted flex min-h-[56px] w-full items-center gap-3 px-4 py-3 text-start transition-colors"
        >
          <div className="bg-surface-inset text-ink-muted flex size-9 shrink-0 items-center justify-center rounded-[10px]">
            <FileSignature className="size-[19px]" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-ink text-[16px] font-semibold">Agreement &amp; documents</p>
            <p className="text-ink-muted truncate text-[13.5px]">{contractStatusLine}</p>
          </div>
          <ChevronRight className="text-ink-subtle size-4 shrink-0 rtl:rotate-180" />
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('photos')}
          className="active:bg-surface-muted flex min-h-[56px] w-full items-center gap-3 px-4 py-3 text-start transition-colors"
        >
          <div className="bg-surface-inset text-ink-muted flex size-9 shrink-0 items-center justify-center rounded-[10px]">
            <Camera className="size-[19px]" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-ink text-[16px] font-semibold">Photos, drivers &amp; handover</p>
            <p className="text-ink-muted truncate text-[13.5px]">
              Condition photos, odometer & drivers
            </p>
          </div>
          <ChevronRight className="text-ink-subtle size-4 shrink-0 rtl:rotate-180" />
        </button>
      </div>

      {/* Fixed Bottom Action Bar */}
      {showPrimaryBar ? (
        <div className="from-canvas via-canvas fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t to-transparent px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div className="flex items-center gap-2.5">
            {canLifecyclePrimary && nextAction ? (
              <button
                type="button"
                disabled={checkOutBlockedByMovement || isPendingPrimary}
                onClick={onRunPrimary}
                className="bg-brand-600 text-ink-on-brand flex h-[52px] flex-1 items-center justify-center gap-2 rounded-[15px] text-[17px] font-semibold shadow-sm disabled:opacity-50"
              >
                <Check className="size-5" aria-hidden="true" />
                <span>{nextActionLabel}</span>
              </button>
            ) : canPayPrimary ? (
              <button
                type="button"
                onClick={() => onOpenPayment('charge')}
                className="bg-brand-600 text-ink-on-brand flex h-[52px] flex-1 items-center justify-center gap-2 rounded-[15px] text-[17px] font-semibold shadow-sm"
              >
                <Wallet className="size-5" aria-hidden="true" />
                <span>{t('workspace.extra.rentalsUi.recordPayment')}</span>
              </button>
            ) : canRefundDepositPrimary ? (
              <button
                type="button"
                onClick={() => onOpenPayment('refund-deposit')}
                className="bg-brand-600 text-ink-on-brand flex h-[52px] flex-1 items-center justify-center gap-2 rounded-[15px] text-[17px] font-semibold shadow-sm"
              >
                <RotateCcw className="size-5" aria-hidden="true" />
                <span>{t('workspace.extra.rentalsUi.refundDeposit')}</span>
              </button>
            ) : canReopen ? (
              <button
                type="button"
                onClick={onReopen}
                className="bg-surface border-line text-ink flex h-[52px] flex-1 items-center justify-center gap-2 rounded-[15px] border text-[16px] font-semibold"
              >
                <RotateCcw className="size-5" aria-hidden="true" />
                <span>{t('workspace.extra.rentalOps.reopenAgreementBtn')}</span>
              </button>
            ) : (
              <div className="bg-surface border-line text-ink-muted flex h-[52px] flex-1 items-center justify-center rounded-[15px] border px-4 text-[14px] font-medium">
                {rental.balance_due_minor > 0
                  ? `${money(rental.balance_due_minor)} due`
                  : rental.reference}
              </div>
            )}

            {canUpdate || canRecordPayment || canDelete ? (
              <button
                type="button"
                onClick={() => onOpenActions(true)}
                aria-label={t('workspace.extra.rentalsUi.moreActions')}
                className="bg-brand-50 text-brand-800 flex size-[52px] shrink-0 items-center justify-center rounded-[15px]"
              >
                <MoreHorizontal className="size-[22px]" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Rental Actions Bottom Sheet (09 · Rental actions sheet) */}
      {isActionsOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-black/45"
            aria-hidden="true"
            onClick={() => onOpenActions(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={rental.reference}
            className="mobile-v2-sheet fixed inset-x-0 bottom-0 flex max-h-[85vh] flex-col rounded-t-[28px] px-4 pt-2 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
          >
            <div className="mx-auto mb-2.5 h-[5px] w-[38px] rounded-full bg-black/15 dark:bg-white/20" />
            <div className="flex items-center justify-between px-1 pb-3">
              <h2 className="text-ink text-[20px] font-bold">{rental.reference}</h2>
              <button
                type="button"
                onClick={() => onOpenActions(false)}
                aria-label={t('common.close', { defaultValue: 'Close' })}
                className="bg-surface-inset text-ink-muted flex size-8 items-center justify-center rounded-full"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 space-y-2.5 overflow-y-auto">
              <div className="bg-surface-inset/70 divide-line divide-y overflow-hidden rounded-[16px]">
                {canRecordPayment && actionState('record-payment').available ? (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenActions(false)
                      onOpenPayment('charge')
                    }}
                    className="flex min-h-[58px] w-full items-center gap-3 px-4 py-3 text-start"
                  >
                    <Wallet className="text-brand-800 size-[21px] shrink-0" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="text-ink text-[16px] font-semibold">
                        {t('workspace.extra.rentalsUi.recordPayment')}
                      </p>
                      <p className="text-ink-muted text-[13.5px]">
                        {rental.balance_due_minor > 0
                          ? `${money(rental.balance_due_minor)} due`
                          : 'Record payment or deposit'}
                      </p>
                    </div>
                  </button>
                ) : null}

                {canUpdate && actionState('extend').available ? (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenActions(false)
                      onExtend()
                    }}
                    className="flex min-h-[58px] w-full items-center gap-3 px-4 py-3 text-start"
                  >
                    <CalendarClock
                      className="text-ink-muted size-[21px] shrink-0"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-ink text-[16px] font-semibold">{actionLabel('extend')}</p>
                      <p className="text-ink-muted text-[13.5px]">Change the return date</p>
                    </div>
                  </button>
                ) : null}

                {canUpdate ? (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenActions(false)
                      onAddCharge()
                    }}
                    className="flex min-h-[58px] w-full items-center gap-3 px-4 py-3 text-start"
                  >
                    <Plus className="text-ink-muted size-[21px] shrink-0" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="text-ink text-[16px] font-semibold">Add charge</p>
                      <p className="text-ink-muted text-[13.5px]">Fuel, damage, extra km, toll</p>
                    </div>
                  </button>
                ) : null}

                {canCreateInvoice ? (
                  <Link
                    to={`${paths.invoiceNew}?rentalId=${rental.id}`}
                    onClick={() => onOpenActions(false)}
                    className="flex min-h-[58px] w-full items-center gap-3 px-4 py-3 text-start"
                  >
                    <ReceiptText
                      className="text-ink-muted size-[21px] shrink-0"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-ink text-[16px] font-semibold">Create invoice</p>
                      <p className="text-ink-muted text-[13.5px]">Tax invoice from charges</p>
                    </div>
                  </Link>
                ) : null}

                {canCreateToll ? (
                  <Link
                    to={`${paths.tollsFinesNew}?rentalId=${rental.id}`}
                    onClick={() => onOpenActions(false)}
                    className="flex min-h-[58px] w-full items-center gap-3 px-4 py-3 text-start"
                  >
                    <AlertTriangle
                      className="text-ink-muted size-[21px] shrink-0"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-ink text-[16px] font-semibold">Log toll or fine</p>
                      <p className="text-ink-muted text-[13.5px]">Attach Salik or violation</p>
                    </div>
                  </Link>
                ) : null}

                {canRecordPayment && actionState('refund-deposit').available ? (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenActions(false)
                      onOpenPayment('refund-deposit')
                    }}
                    className="flex min-h-[58px] w-full items-center gap-3 px-4 py-3 text-start"
                  >
                    <RotateCcw className="text-ink-muted size-[21px] shrink-0" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="text-ink text-[16px] font-semibold">
                        {t('workspace.extra.rentalsUi.refundDeposit')}
                      </p>
                      <p className="text-ink-muted text-[13.5px]">
                        {money(rental.deposit_held_minor)} held
                      </p>
                    </div>
                  </button>
                ) : null}

                {canEditAgreement ? (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenActions(false)
                      onEditAgreement()
                    }}
                    className="flex min-h-[58px] w-full items-center gap-3 px-4 py-3 text-start"
                  >
                    <Pencil className="text-ink-muted size-[21px] shrink-0" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="text-ink text-[16px] font-semibold">
                        {t('workspace.extra.rentalOps.editAgreementMenu')}
                      </p>
                    </div>
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={() => {
                    onOpenActions(false)
                    onSelectTab('documents')
                  }}
                  className="flex min-h-[58px] w-full items-center gap-3 px-4 py-3 text-start"
                >
                  <FileSignature
                    className="text-ink-muted size-[21px] shrink-0"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-ink text-[16px] font-semibold">Share agreement</p>
                    <p className="text-ink-muted text-[13.5px]">PDF & signing link</p>
                  </div>
                </button>
              </div>

              <div className="bg-surface-inset/70 divide-line divide-y overflow-hidden rounded-[16px]">
                {canUpdate &&
                  menuActions
                    .filter((a) => a === 'swap-vehicle' || a === 'substitute-vehicle')
                    .map((action) => {
                      const st = actionState(action)
                      if (!st.available) return null
                      return (
                        <button
                          key={action}
                          type="button"
                          onClick={() => {
                            onOpenActions(false)
                            if (action === 'swap-vehicle') onSwap()
                            else onSubstitute()
                          }}
                          className="flex min-h-[50px] w-full items-center gap-3 px-4 py-3 text-start"
                        >
                          <Repeat
                            className="text-ink-muted size-[20px] shrink-0"
                            aria-hidden="true"
                          />
                          <span className="text-ink text-[16px] font-semibold">
                            {actionLabel(action)}
                          </span>
                        </button>
                      )
                    })}

                {canPassCreditNote ? (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenActions(false)
                      onPassCreditNote()
                    }}
                    className="flex min-h-[50px] w-full items-center gap-3 px-4 py-3 text-start"
                  >
                    <ReceiptText
                      className="text-ink-muted size-[20px] shrink-0"
                      aria-hidden="true"
                    />
                    <span className="text-ink text-[16px] font-semibold">
                      {t('workspace.extra.rentalOps.passCreditNoteBtn')}
                    </span>
                  </button>
                ) : null}

                {canReopen ? (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenActions(false)
                      onReopen()
                    }}
                    className="flex min-h-[50px] w-full items-center gap-3 px-4 py-3 text-start"
                  >
                    <RotateCcw className="text-ink-muted size-[20px] shrink-0" aria-hidden="true" />
                    <span className="text-ink text-[16px] font-semibold">
                      {t('workspace.extra.rentalOps.reopenAgreementBtn')}
                    </span>
                  </button>
                ) : null}

                {canUpdate && actionState('cancel').available ? (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenActions(false)
                      onCancelRental()
                    }}
                    className="text-critical-600 dark:text-critical-400 flex min-h-[50px] w-full items-center gap-3 px-4 py-3 text-start"
                  >
                    <XCircle className="size-[20px] shrink-0" aria-hidden="true" />
                    <span className="text-[16px] font-semibold">{actionLabel('cancel')}</span>
                  </button>
                ) : null}

                {canDelete ? (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenActions(false)
                      onDeleteRental()
                    }}
                    className="text-critical-600 dark:text-critical-400 flex min-h-[50px] w-full items-center gap-3 px-4 py-3 text-start"
                  >
                    <Trash2 className="size-[20px] shrink-0" aria-hidden="true" />
                    <span className="text-[16px] font-semibold">
                      {t('workspace.extra.rentalOps.deleteRentalMenu')}
                    </span>
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
