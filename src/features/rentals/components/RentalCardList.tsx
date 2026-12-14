import { ArrowRight, CheckCircle2, RotateCcw, UserRound, Wallet } from 'lucide-react'
import { Link } from 'react-router-dom'

import { rentalDetailPath } from '@/app/routes/paths'
import { Skeleton } from '@/components/ui'
import { formatDateTime } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import { cn } from '@/lib/utils/cn'
import type { RentalBoardEntry } from '@/types/database'

import { OverdueBadge, PaymentStatusBadge, RentalStatusBadge } from './RentalBadges'

export interface RentalCardListProps {
  rentals: readonly RentalBoardEntry[]
  locale: string
  timeZone: string
  isLoading?: boolean
}

/** The same board on a phone, where a seven-column table cannot go. */
export function RentalCardList({
  rentals,
  locale,
  timeZone,
  isLoading = false,
}: RentalCardListProps) {
  const { t } = useAppTranslation()
  const when = (iso: string) => formatDateTime(new Date(iso), { locale, timeZone })

  if (isLoading) {
    return (
      <ul className="divide-line divide-y lg:hidden">
        {Array.from({ length: 4 }).map((_, index) => (
          <li key={index} className="space-y-2 px-4 py-3.5">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-3.5 w-40" />
            <Skeleton className="h-3.5 w-52" />
          </li>
        ))}
      </ul>
    )
  }

  return (
    <ul className="divide-line divide-y lg:hidden">
      {rentals.map((rental) => {
        const needsReturn = rental.status === 'active' && !rental.returned_at
        const needsCheckout = rental.status === 'reserved'
        const hasBalance = rental.balance_due_minor > 0 && rental.status !== 'cancelled'

        return (
          <li key={rental.id} className={cn(rental.status === 'cancelled' && 'opacity-60')}>
            <Link
              to={rentalDetailPath(rental.id)}
              className="hover:bg-surface-muted focus-visible:outline-brand-500 block px-4 py-3.5 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="identifier text-ink whitespace-nowrap">{rental.reference}</p>
                  <p className="text-ink mt-1 truncate text-[0.875rem] font-medium">
                    {rental.customer_name}
                  </p>
                  {rental.customer_name_ar && rental.customer_name_ar !== rental.customer_name ? (
                    <p dir="rtl" className="text-ink-subtle truncate text-[0.75rem]">
                      {rental.customer_name_ar}
                    </p>
                  ) : null}
                  <p className="text-ink-subtle mt-0.5 truncate text-xs">
                    <span className="identifier">{rental.vehicle_plate}</span> ·{' '}
                    {rental.vehicle_make} {rental.vehicle_model}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <RentalStatusBadge status={rental.status} />
                  <OverdueBadge isOverdue={rental.is_overdue} />
                </div>
              </div>

              {rental.renter_is_not_driver ? (
                <p className="text-ink-subtle mt-2 flex items-center gap-1 text-xs">
                  <UserRound className="size-3" aria-hidden="true" />
                  {rental.primary_driver_name} {t('workspace.extra.rentalsUi.drivingSuffix')}
                </p>
              ) : null}

              <div className="text-ink-muted mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <span>{when(rental.starts_at)}</span>
                <ArrowRight className="size-3 shrink-0" aria-hidden="true" />
                <span>{when(rental.ends_at)}</span>
              </div>

              <div className="mt-2.5 flex items-center justify-between gap-3">
                <span data-numeric="" className="text-ink text-[0.8125rem] font-medium">
                  {formatMoney(rental.total_minor, rental.currency, { locale })}
                </span>
                {rental.balance_due_minor > 0 ? (
                  <span data-numeric="" className="text-ink-muted text-xs">
                    {formatMoney(rental.balance_due_minor, rental.currency, { locale })}{' '}
                    {t('workspace.extra.financeUi.owed').toLowerCase()}
                  </span>
                ) : (
                  <PaymentStatusBadge status={rental.payment_status} />
                )}
              </div>
            </Link>

            {needsReturn || needsCheckout || hasBalance ? (
              <div className="border-line/60 flex flex-wrap items-center gap-2 border-t px-4 py-2">
                {needsCheckout ? (
                  <Link
                    to={rentalDetailPath(rental.id)}
                    className="border-line bg-surface text-ink hover:bg-surface-muted inline-flex min-h-11 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors"
                  >
                    <CheckCircle2 className="size-3.5" aria-hidden="true" />
                    {t('workspace.extra.rentalsUi.checkOut')}
                  </Link>
                ) : null}
                {needsReturn ? (
                  <Link
                    to={rentalDetailPath(rental.id)}
                    className="border-line bg-surface text-ink hover:bg-surface-muted inline-flex min-h-11 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors"
                  >
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                    {t('workspace.extra.rentalsUi.recordReturn')}
                  </Link>
                ) : null}
                {hasBalance ? (
                  <Link
                    to={rentalDetailPath(rental.id)}
                    className="border-line bg-surface text-brand-700 hover:bg-surface-muted inline-flex min-h-11 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors"
                  >
                    <Wallet className="size-3.5" aria-hidden="true" />
                    {t('workspace.extra.financeUi.collectPayment')}
                  </Link>
                ) : null}
              </div>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}
