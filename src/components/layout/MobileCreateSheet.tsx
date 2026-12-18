import * as Dialog from '@radix-ui/react-dialog'
import {
  ArrowRightLeft,
  Banknote,
  CarFront,
  ChevronRight,
  CreditCard,
  FileSignature,
  FileSpreadsheet,
  FileText,
  KeyRound,
  Receipt,
  ReceiptText,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react'
import type { ComponentType } from 'react'
import { Link } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { prefetchRoute } from '@/app/routes/prefetch'
import { isPlanFeatureEnabled } from '@/features/subscription/features'
import { useWorkspace } from '@/features/workspace/workspace-context'
import { can } from '@/lib/authz/permissions'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { cn } from '@/lib/utils/cn'

export interface MobileCreateSheetProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
}

interface QuickTile {
  readonly label: string
  readonly subtitle: string
  readonly to: string
  readonly icon: ComponentType<{ className?: string }>
  readonly hero?: boolean
  readonly visible: boolean
}

interface SecondaryRow {
  readonly label: string
  readonly to: string
  readonly icon: ComponentType<{ className?: string }>
  readonly visible: boolean
}

/**
 * Mobile global "+" quick-create bottom sheet (`02 · Create sheet`).
 * Surfaces primary 2×2 actions above secondary dispatch/finance creation rows,
 * gating every shortcut by role permissions and active plan features.
 */
export function MobileCreateSheet({ open, onOpenChange }: MobileCreateSheetProps) {
  const { t } = useAppTranslation()
  const { role, membership, planLimits, isSubscriptionExpired } = useWorkspace()
  const overrides = membership?.permission_overrides

  const close = () => onOpenChange(false)

  const primaryTiles: readonly QuickTile[] = [
    {
      label: t('workspace.overview.newRental'),
      subtitle: t('nav.mobile.bookVehicle', { defaultValue: 'Book a vehicle' }),
      to: paths.rentalNew,
      icon: KeyRound,
      hero: true,
      visible: !isSubscriptionExpired && can(role, 'rentals.create', overrides),
    },
    {
      label: t('workspace.extra.rentalOps.recordPayment', { defaultValue: 'Record payment' }),
      subtitle: t('nav.mobile.rentOrDeposit', { defaultValue: 'Rent or deposit' }),
      to: paths.receivables,
      icon: CreditCard,
      visible:
        !isSubscriptionExpired &&
        can(role, 'payments.create', overrides) &&
        isPlanFeatureEnabled(planLimits, 'accounts_receivable'),
    },
    {
      label: t('workspace.extra.customers.newBtn', { defaultValue: 'Add customer' }),
      subtitle: t('nav.mobile.withLicenceAndId', { defaultValue: 'With licence & ID' }),
      to: paths.customerNew,
      icon: UserPlus,
      visible: !isSubscriptionExpired && can(role, 'customers.create', overrides),
    },
    {
      label: t('workspace.extra.fleet.addVehicle', { defaultValue: 'Add vehicle' }),
      subtitle: t('nav.mobile.ratesAndDocuments', { defaultValue: 'Rates & documents' }),
      to: paths.vehicleNew,
      icon: CarFront,
      visible: !isSubscriptionExpired && can(role, 'vehicles.create', overrides),
    },
  ].filter((item) => item.visible)

  const secondaryRows: readonly SecondaryRow[] = [
    {
      label: t('nav.items.quotations'),
      to: paths.quotationNew,
      icon: FileSpreadsheet,
      visible:
        !isSubscriptionExpired &&
        can(role, 'rentals.create', overrides) &&
        isPlanFeatureEnabled(planLimits, 'quotations'),
    },
    {
      label: t('nav.items.agreements'),
      to: paths.agreements,
      icon: FileSignature,
      visible: !isSubscriptionExpired && can(role, 'rentals.view', overrides),
    },
    {
      label: t('nav.mobile.recordCost', { defaultValue: 'Record a cost' }),
      to: paths.expenseNew,
      icon: Banknote,
      visible:
        !isSubscriptionExpired &&
        can(role, 'expenses.create', overrides) &&
        isPlanFeatureEnabled(planLimits, 'expenses'),
    },
    {
      label: t('nav.mobile.logTollOrFine', { defaultValue: 'Log toll or fine' }),
      to: paths.tollsFinesNew,
      icon: ReceiptText,
      visible:
        !isSubscriptionExpired &&
        can(role, 'tolls.create', overrides) &&
        isPlanFeatureEnabled(planLimits, 'tolls_and_fines'),
    },
    {
      label: t('nav.items.vehicleMovements'),
      to: paths.vehicleMovementNew,
      icon: ArrowRightLeft,
      visible:
        !isSubscriptionExpired &&
        can(role, 'movements.create', overrides) &&
        isPlanFeatureEnabled(planLimits, 'non_revenue_movements'),
    },
    {
      label: t('nav.mobile.maintenanceJob', { defaultValue: 'Maintenance job' }),
      to: paths.maintenanceNew,
      icon: Wrench,
      visible:
        !isSubscriptionExpired &&
        can(role, 'maintenance.create', overrides) &&
        isPlanFeatureEnabled(planLimits, 'maintenance'),
    },
    {
      label: t('nav.mobile.invoice', { defaultValue: 'Invoice' }),
      to: paths.invoiceNew,
      icon: Receipt,
      visible:
        !isSubscriptionExpired &&
        can(role, 'invoices.create', overrides) &&
        isPlanFeatureEnabled(planLimits, 'invoices'),
    },
    {
      label: t('nav.items.receipts'),
      to: paths.receiptNew,
      icon: FileText,
      visible:
        !isSubscriptionExpired &&
        can(role, 'payments.create', overrides) &&
        isPlanFeatureEnabled(planLimits, 'finance_receipts'),
    },
  ].filter((item) => item.visible)

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px]" />
        <Dialog.Content
          aria-describedby={undefined}
          className={cn(
            'mobile-v2-sheet fixed inset-x-0 bottom-0 z-50 max-h-[88dvh] overflow-y-auto px-4 pt-2 outline-none lg:hidden',
            'pb-[calc(1.75rem+env(safe-area-inset-bottom))]',
          )}
        >
          <div className="bg-line mx-auto mb-2 h-[5px] w-10 rounded-full" aria-hidden="true" />

          <div className="flex items-center justify-between px-1 py-2">
            <Dialog.Title className="text-ink text-[20px] font-bold">
              {t('common.create', { defaultValue: 'Create' })}
            </Dialog.Title>
            <Dialog.Close
              aria-label={t('common.close')}
              className="bg-surface-inset text-ink-muted hover:text-ink flex size-8 items-center justify-center rounded-full transition-colors"
            >
              <X className="size-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          {primaryTiles.length > 0 ? (
            <div className="mt-2 grid grid-cols-2 gap-2.5">
              {primaryTiles.map((tile) => {
                const Icon = tile.icon
                return (
                  <Link
                    key={`${tile.to}-${tile.label}`}
                    to={tile.to}
                    onClick={close}
                    onTouchStart={() => prefetchRoute(tile.to)}
                    className={cn(
                      'flex min-h-[116px] flex-col justify-between rounded-[18px] p-3.5 transition-transform active:scale-[0.98]',
                      tile.hero
                        ? 'bg-brand-600 text-ink-on-brand'
                        : 'bg-surface-muted border-line text-ink border',
                    )}
                  >
                    <span
                      className={cn(
                        'flex size-9.5 items-center justify-center rounded-xl',
                        tile.hero ? 'bg-white/20 text-white' : 'bg-brand-50 text-brand-600',
                      )}
                    >
                      <Icon className="size-5" aria-hidden="true" />
                    </span>
                    <div className="mt-3 min-w-0">
                      <p className="truncate text-[15px] font-bold leading-tight">{tile.label}</p>
                      <p
                        className={cn(
                          'mt-0.5 truncate text-[12.5px]',
                          tile.hero ? 'text-white/85' : 'text-ink-subtle',
                        )}
                      >
                        {tile.subtitle}
                      </p>
                    </div>
                  </Link>
                )
              })}
            </div>
          ) : null}

          {secondaryRows.length > 0 ? (
            <div className="mt-4">
              <p className="text-ink-subtle px-1 pb-1.5 text-[12px] font-semibold tracking-wider uppercase">
                {t('common.more')}
              </p>
              <div className="bg-surface-muted border-line divide-line divide-y overflow-hidden rounded-[16px] border">
                {secondaryRows.map((row) => {
                  const Icon = row.icon
                  return (
                    <Link
                      key={row.to}
                      to={row.to}
                      onClick={close}
                      onTouchStart={() => prefetchRoute(row.to)}
                      className="hover:bg-surface-inset flex min-h-12 items-center gap-3 px-4 py-2.5 transition-colors"
                    >
                      <Icon className="text-brand-600 size-5 shrink-0" aria-hidden="true" />
                      <span className="text-ink min-w-0 flex-1 truncate text-[15px] font-semibold">
                        {row.label}
                      </span>
                      <ChevronRight
                        className="text-ink-subtle size-4 shrink-0 rtl:rotate-180"
                        aria-hidden="true"
                      />
                    </Link>
                  )
                })}
              </div>
            </div>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
