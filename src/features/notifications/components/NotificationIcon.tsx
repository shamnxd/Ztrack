import {
  AlertTriangle,
  CalendarClock,
  CarFront,
  CircleDollarSign,
  CreditCard,
  Landmark,
  MapPinOff,
  ReceiptText,
  UserPlus,
  Users,
  Wrench,
} from 'lucide-react'

import { CurrencyIcon } from '@/lib/money/CurrencyIcon'
import { cn } from '@/lib/utils/cn'
import type { NotificationKind, NotificationSeverity } from '@/types/database'

/**
 * The badge in front of a notification row.
 *
 * The glyph is chosen by returning an element rather than by picking a
 * component into a variable: the two read the same on screen, and only one of
 * them is a component being conjured up during a render.
 *
 * The tint follows severity and is never the only thing carrying it — the row
 * states the severity in words beside this, so the list is the same list to
 * somebody who cannot separate the two colours.
 */

const SEVERITY_TONE: Record<NotificationSeverity, string> = {
  urgent: 'text-critical-600 bg-critical-50',
  attention: 'text-caution-700 bg-caution-50',
  info: 'text-ink-subtle bg-surface-inset',
}

function Glyph({
  kind,
  currency,
  locale,
}: {
  kind: NotificationKind
  currency?: string | null
  locale?: string
}) {
  const className = 'size-4'

  switch (kind) {
    case 'rental_pickup_due':
    case 'rental_return_due':
      return <CalendarClock className={className} />
    case 'rental_return_overdue':
      return <AlertTriangle className={className} />
    case 'rental_balance_outstanding':
      return currency ? (
        <CurrencyIcon currency={currency} locale={locale} className={className} />
      ) : (
        <CircleDollarSign className={className} />
      )
    case 'vehicle_compliance_due':
    case 'vehicle_compliance_expired':
      return <CarFront className={className} />
    case 'vehicle_service_due':
    case 'vehicle_service_overdue':
      return <Wrench className={className} />
    case 'financing_due':
    case 'financing_overdue':
      return <Landmark className={className} />
    case 'gps_connection_unhealthy':
    case 'gps_position_stale':
      return <MapPinOff className={className} />
    case 'team_invitation_accepted':
      return <UserPlus className={className} />
    case 'team_ownership_transferred':
    case 'team_role_changed':
    case 'team_member_removed':
      return <Users className={className} />
    case 'billing_payment_failed':
    case 'billing_attention_required':
      return <AlertTriangle className={className} />
    case 'billing_plan_changed':
      return <ReceiptText className={className} />
    case 'billing_subscription_activated':
    case 'billing_payment_recovered':
    case 'billing_cancellation_scheduled':
    case 'billing_subscription_ended':
      return <CreditCard className={className} />
  }
}

export function NotificationIcon({
  kind,
  severity,
  currency,
  locale,
}: {
  kind: NotificationKind
  severity: NotificationSeverity
  currency?: string | null
  locale?: string
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md',
        SEVERITY_TONE[severity],
      )}
    >
      <Glyph kind={kind} currency={currency} locale={locale} />
    </span>
  )
}
