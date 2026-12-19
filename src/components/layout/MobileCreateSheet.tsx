import * as Dialog from '@radix-ui/react-dialog'
import {
  ArrowRightLeft,
  Banknote,
  CarFront,
  ChevronRight,
  CreditCard,
  FileText,
  IdCard,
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
import { isPlanFeatureEnabled } from '@/features/subscription/features'
import { useWorkspace } from '@/features/workspace/workspace-context'
import { can } from '@/lib/authz/permissions'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { cn } from '@/lib/utils/cn'

export interface MobileCreateSheetProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
}

interface ActionItem {
  readonly label: string
  readonly to: string
  readonly icon: ComponentType<{ className?: string }>
  readonly primary?: boolean
  readonly visible: boolean
}

/**
 * Mobile global "+" quick-create bottom sheet.
 * Houses ONLY creation / logging actions, gated cleanly by RBAC and plan features.
 */
export function MobileCreateSheet({ open, onOpenChange }: MobileCreateSheetProps) {
  const { t } = useAppTranslation()
  const { role, membership, planLimits, isSubscriptionExpired } = useWorkspace()
  const overrides = membership?.permission_overrides

  const close = () => onOpenChange(false)
  const canReceipts = isPlanFeatureEnabled(planLimits, 'finance_receipts')

  const quickActions: readonly ActionItem[] = [
    {
      label: t('workspace.overview.newRental'),
      to: paths.rentalNew,
      icon: KeyRound,
      primary: true,
      visible: !isSubscriptionExpired && can(role, 'rentals.create', overrides),
    },
    {
      label: t('workspace.extra.rentalsUi.recordPayment'),
      to: canReceipts ? paths.receiptNew : paths.receivables,
      icon: CreditCard,
      visible:
        !isSubscriptionExpired &&
        can(role, 'payments.create', overrides) &&
        (canReceipts || isPlanFeatureEnabled(planLimits, 'accounts_receivable')),
    },
    {
      label: 'Record expense',
      to: paths.expenseNew,
      icon: Banknote,
      visible:
        !isSubscriptionExpired &&
        can(role, 'expenses.create', overrides) &&
        isPlanFeatureEnabled(planLimits, 'expenses'),
    },
    {
      label: t('workspace.extra.peopleAndSettingsUi.addCustomer'),
      to: paths.customerNew,
      icon: UserPlus,
      visible: !isSubscriptionExpired && can(role, 'customers.create', overrides),
    },
    {
      label: t('workspace.extra.fleetOpsUi.addVehicle'),
      to: paths.vehicleNew,
      icon: CarFront,
      visible: !isSubscriptionExpired && can(role, 'vehicles.create', overrides),
    },
  ].filter((item) => item.visible)

  const moreActions: readonly ActionItem[] = [
    {
      label: 'Create quotation',
      to: paths.quotationNew,
      icon: FileText,
      visible:
        !isSubscriptionExpired &&
        can(role, 'rentals.create', overrides) &&
        isPlanFeatureEnabled(planLimits, 'quotations'),
    },
    {
      label: 'Create invoice',
      to: paths.invoiceNew,
      icon: Receipt,
      visible:
        !isSubscriptionExpired &&
        can(role, 'invoices.create', overrides) &&
        isPlanFeatureEnabled(planLimits, 'invoices'),
    },
    {
      label: 'Log toll or fine',
      to: paths.tollsFinesNew,
      icon: ReceiptText,
      visible:
        !isSubscriptionExpired &&
        can(role, 'tolls.create', overrides) &&
        isPlanFeatureEnabled(planLimits, 'tolls_and_fines'),
    },
    {
      label: 'Log maintenance',
      to: paths.maintenanceNew,
      icon: Wrench,
      visible:
        !isSubscriptionExpired &&
        can(role, 'maintenance.create', overrides) &&
        isPlanFeatureEnabled(planLimits, 'maintenance'),
    },
    {
      label: 'Log vehicle movement',
      to: paths.vehicleMovementNew,
      icon: ArrowRightLeft,
      visible:
        !isSubscriptionExpired &&
        can(role, 'movements.create', overrides) &&
        isPlanFeatureEnabled(planLimits, 'non_revenue_movements'),
    },
    {
      label: 'Add driver',
      to: paths.driverNew,
      icon: IdCard,
      visible: !isSubscriptionExpired && can(role, 'drivers.create', overrides),
    },
  ].filter((item) => item.visible)

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px] lg:hidden" />
        <Dialog.Content
          aria-describedby={undefined}
          className="mobile-v2-sheet fixed inset-x-0 bottom-0 z-50 max-h-[88dvh] overflow-y-auto px-4 pt-2 pb-[calc(1rem+env(safe-area-inset-bottom))] outline-none lg:hidden"
        >
          <div className="mx-auto mb-2 h-[5px] w-[38px] rounded-full bg-black/15 dark:bg-white/20" />

          <div className="flex items-center justify-between px-1 pb-2.5">
            <Dialog.Title className="text-ink text-[20px] font-bold tracking-[-0.02em]">
              {t('common.create')}
            </Dialog.Title>
            <Dialog.Close
              aria-label={t('common.closeMenu')}
              className="bg-surface-inset text-ink-muted hover:text-ink flex size-8 items-center justify-center rounded-full"
            >
              <X className="size-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          <div className="space-y-3.5">
            {quickActions.length > 0 ? (
              <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[16px]">
                {quickActions.map((item) => {
                  const Icon = item.icon
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      onClick={close}
                      className="active:bg-surface-muted flex min-h-[46px] items-center gap-3 px-3.5 py-2 transition-colors"
                    >
                      <div
                        className={cn(
                          'flex size-8 shrink-0 items-center justify-center rounded-[9px]',
                          item.primary
                            ? 'bg-brand-600 text-ink-on-brand'
                            : 'bg-brand-50 text-brand-800',
                        )}
                      >
                        <Icon className="size-4" aria-hidden="true" />
                      </div>
                      <span className="text-ink min-w-0 flex-1 truncate text-[13.5px] font-semibold">
                        {item.label}
                      </span>
                      <ChevronRight
                        className="text-ink-subtle size-4 shrink-0 rtl:rotate-180"
                        aria-hidden="true"
                      />
                    </Link>
                  )
                })}
              </div>
            ) : null}

            {moreActions.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-ink-subtle px-1 text-[11px] font-semibold tracking-[0.5px] uppercase">
                  More actions
                </p>
                <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[16px]">
                  {moreActions.map((row) => {
                    const Icon = row.icon
                    return (
                      <Link
                        key={row.to}
                        to={row.to}
                        onClick={close}
                        className="active:bg-surface-muted flex min-h-[44px] items-center gap-3 px-3.5 py-2 transition-colors"
                      >
                        <div className="bg-surface-inset text-ink-muted flex size-8 shrink-0 items-center justify-center rounded-[9px]">
                          <Icon className="size-4" aria-hidden="true" />
                        </div>
                        <span className="text-ink min-w-0 flex-1 truncate text-[13.5px] font-medium">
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
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
