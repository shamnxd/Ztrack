import { ArrowRight, CalendarClock, ExternalLink, Move, TriangleAlert } from 'lucide-react'

import { rentalDetailPath } from '@/app/routes/paths'
import { Alert, Badge, Button, ButtonLink, Dialog, DialogContent } from '@/components/ui'
import {
  OverdueBadge,
  PaymentStatusBadge,
  RentalStatusBadge,
} from '@/features/rentals/components/RentalBadges'
import {
  ACTION_LABELS,
  actionState,
  primaryAction,
  type RentalAction,
} from '@/features/rentals/lifecycle'
import { formatDateTime } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import type { RentalScheduleEntry } from '@/types/database'

import { formatGap, turnaroundPressure } from '../schedule'

export interface RentalQuickViewProps {
  rental: RentalScheduleEntry
  open: boolean
  onOpenChange: (open: boolean) => void
  locale: string
  timeZone: string
  canReschedule: boolean
  onReschedule: (rental: RentalScheduleEntry) => void
}

/**
 * A booking, read at the counter without leaving the board.
 *
 * Deliberately not a second Rental detail page: it answers the questions asked
 * while looking at a schedule — who, which car, when, what is owed, what
 * happens next — and hands over to the real page for everything else.
 *
 * No identity document numbers appear here. A schedule is looked at across an
 * open counter, and a passport number does not belong on a screen the queue can
 * see.
 */
export function RentalQuickView({
  rental,
  open,
  onOpenChange,
  locale,
  timeZone,
  canReschedule,
  onReschedule,
}: RentalQuickViewProps) {
  const { t } = useAppTranslation()
  const when = (iso: string) => formatDateTime(new Date(iso), { locale, timeZone })
  const actionLabel = (action: RentalAction) =>
    action === 'confirm'
      ? t('workspace.extra.rentalsUi.confirmReservation')
      : action === 'check-out'
        ? t('workspace.extra.rentalsUi.checkOut')
        : action === 'check-in'
          ? t('workspace.extra.rentalsUi.recordReturn')
          : action === 'complete'
            ? t('workspace.extra.rentalsUi.completeRental')
            : ACTION_LABELS[action]

  // The lifecycle module decides what is possible; the Calendar only names it.
  // Anything it cannot safely start here is stated as the next step and left to
  // the rental page, which has the dialogs that do it properly.
  const snapshot = {
    status: rental.status,
    hasPrimaryDriver: rental.primary_driver_id !== null,
    returnedAt: rental.returned_at,
    depositHeldMinor: rental.deposit_held_minor,
    balanceDueMinor: rental.balance_due_minor,
  }
  const next = primaryAction(snapshot)
  const canMove =
    canReschedule &&
    actionState('edit', snapshot).available &&
    (rental.status === 'draft' || rental.status === 'reserved')

  const pressure = turnaroundPressure(rental.turnaround_minutes, rental.is_overdue)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={rental.reference}
        description={`${rental.vehicle_make} ${rental.vehicle_model} · ${rental.vehicle_plate}`}
        size="md"
        footer={
          <>
            {canMove ? (
              <Button
                variant="ghost"
                leadingIcon={<Move />}
                onClick={() => {
                  onOpenChange(false)
                  onReschedule(rental)
                }}
              >
                {t('workspace.extra.calendarOverview.moveBtn')}
              </Button>
            ) : null}
            <ButtonLink
              variant="primary"
              trailingIcon={<ExternalLink />}
              to={rentalDetailPath(rental.id)}
            >
              {next ? actionLabel(next) : t('workspace.extra.calendarOverview.openRentalBtn')}
            </ButtonLink>
          </>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <RentalStatusBadge status={rental.status} />
            <OverdueBadge isOverdue={rental.is_overdue} />
            <PaymentStatusBadge status={rental.payment_status} />
            {rental.has_live_contract ? (
              <Badge tone="neutral">
                {t('workspace.extra.calendarOverview.contractVersionBadge', {
                  version: rental.contract_version,
                })}
              </Badge>
            ) : null}
            {rental.extension_count > 0 ? (
              <Badge tone="neutral">
                {t('workspace.extra.calendarOverview.extendedBadge', {
                  count: rental.extension_count,
                })}
              </Badge>
            ) : null}
          </div>

          {rental.is_overdue ? (
            <Alert tone="critical" title={t('workspace.extra.calendarOverview.pastReturnTime')}>
              {t('workspace.extra.calendarOverview.dueBackNotReturned', {
                when: when(rental.ends_at),
              })}
            </Alert>
          ) : null}

          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            <Detail label={t('workspace.extra.calendarOverview.renter')}>
              {rental.customer_name}
            </Detail>
            <Detail label={t('workspace.extra.calendarOverview.primaryDriver')}>
              {rental.primary_driver_name ?? t('workspace.extra.calendarOverview.notNamed')}
              {rental.renter_is_not_driver ? (
                <span className="text-ink-subtle">
                  {t('workspace.extra.calendarOverview.notTheRenter')}
                </span>
              ) : null}
            </Detail>
            <Detail label={t('workspace.extra.calendarOverview.collection')}>
              {when(rental.starts_at)}
              {rental.picked_up_at ? (
                <span className="text-ink-subtle block text-[0.75rem]">
                  {t('workspace.extra.calendarOverview.handedOver', {
                    when: when(rental.picked_up_at),
                  })}
                </span>
              ) : null}
            </Detail>
            <Detail label={t('workspace.extra.calendarOverview.returnLabel')}>
              {when(rental.ends_at)}
              {rental.returned_at ? (
                <span className="text-ink-subtle block text-[0.75rem]">
                  {t('workspace.extra.calendarOverview.returned', {
                    when: when(rental.returned_at),
                  })}
                </span>
              ) : null}
              {rental.original_ends_at && rental.original_ends_at !== rental.ends_at ? (
                <span className="text-ink-subtle block text-[0.75rem]">
                  {t('workspace.extra.calendarOverview.originally', {
                    when: when(rental.original_ends_at),
                  })}
                </span>
              ) : null}
            </Detail>
            <Detail label={t('workspace.extra.calendarOverview.fromLabel')}>
              {rental.pickup_location ?? '—'}
            </Detail>
            <Detail label={t('workspace.extra.calendarOverview.toLabel')}>
              {rental.return_location ?? rental.pickup_location ?? '—'}
            </Detail>
            <Detail label={t('workspace.extra.calendarOverview.stillOwed')}>
              {formatMoney(Math.max(rental.balance_due_minor, 0), rental.currency, { locale })}
            </Detail>
            <Detail label={t('workspace.extra.calendarOverview.depositHeld')}>
              {formatMoney(rental.deposit_held_minor, rental.currency, { locale })}
            </Detail>
          </dl>

          {/* The single most useful thing a board can say: what is waiting for
              this car, and how much room there is before it. */}
          {rental.next_rental_id && rental.next_rental_starts_at ? (
            <div
              className={
                pressure === 'collision' || pressure === 'tight'
                  ? 'border-caution-200 bg-caution-50 flex items-start gap-2 rounded-md border p-3'
                  : 'border-line bg-surface-muted flex items-start gap-2 rounded-md border p-3'
              }
            >
              {pressure === 'collision' || pressure === 'tight' ? (
                <TriangleAlert
                  className="text-caution-600 mt-0.5 size-3.5 shrink-0"
                  aria-hidden="true"
                />
              ) : (
                <CalendarClock
                  className="text-ink-subtle mt-0.5 size-3.5 shrink-0"
                  aria-hidden="true"
                />
              )}
              <p className="text-[0.75rem] leading-5">
                <span className="text-ink font-medium">
                  {t('workspace.extra.calendarOverview.nextOnVehicle')}
                </span>
                <span className="text-ink-muted">
                  {t('workspace.extra.calendarOverview.nextReferenceFrom', {
                    reference: rental.next_rental_reference,
                    when: when(rental.next_rental_starts_at),
                  })}
                </span>
                {rental.turnaround_minutes !== null ? (
                  <span className="text-ink-muted">
                    {' '}
                    <ArrowRight className="inline size-3 align-[-1px]" aria-hidden="true" />{' '}
                    {pressure === 'collision'
                      ? t('workspace.extra.calendarOverview.nextHireStarted')
                      : t('workspace.extra.calendarOverview.turnaroundGap', {
                          gap: formatGap(rental.turnaround_minutes),
                        })}
                  </span>
                ) : null}
              </p>
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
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
