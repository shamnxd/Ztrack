import { Badge, type BadgeTone } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'
import type { ContractStatus, RentalPaymentStatus, RentalStatus } from '@/types/database'

/**
 * The badges that say where a rental stands.
 *
 * Three separate questions — where it is in its life, whether it has been paid
 * for, and whether it is late — get three separate badges rather than one
 * combined status. A rental that is out and overdue and unpaid is three facts,
 * and collapsing them loses whichever the desk needed.
 */

const STATUS_TONES: Record<RentalStatus, BadgeTone> = {
  draft: 'neutral',
  reserved: 'info',
  active: 'brand',
  completed: 'positive',
  cancelled: 'neutral',
}

export function RentalStatusBadge({
  status,
  returnedAt,
}: {
  status: RentalStatus
  returnedAt?: string | null
}) {
  const { t } = useAppTranslation()

  if (status === 'active' && returnedAt) {
    return (
      <Badge tone="info" withDot>
        {t('workspace.extra.rentalsUi.badgeReturned')}
      </Badge>
    )
  }

  const label =
    status === 'draft'
      ? t('workspace.ui.statusDraft')
      : status === 'reserved'
        ? t('workspace.ui.statusReserved')
        : status === 'active'
          ? t('workspace.ui.statusActive')
          : status === 'completed'
            ? t('workspace.ui.statusCompleted')
            : t('workspace.ui.statusCancelled')

  return (
    <Badge tone={STATUS_TONES[status]} withDot>
      {label}
    </Badge>
  )
}

const PAYMENT_TONES: Record<RentalPaymentStatus, BadgeTone> = {
  unpaid: 'caution',
  partially_paid: 'caution',
  paid: 'positive',
  overpaid: 'info',
}

export function PaymentStatusBadge({
  status,
  hideWhenPaid = false,
}: {
  status: RentalPaymentStatus
  hideWhenPaid?: boolean
}) {
  const { t } = useAppTranslation()
  if (hideWhenPaid && status === 'paid') return null

  const label =
    status === 'unpaid'
      ? t('workspace.ui.statusUnpaid')
      : status === 'partially_paid'
        ? t('workspace.extra.rentalsUi.badgePartPaid')
        : status === 'paid'
          ? t('workspace.ui.statusPaid')
          : t('workspace.extra.rentalsUi.badgeOverpaid')

  return <Badge tone={PAYMENT_TONES[status]}>{label}</Badge>
}

export function OverdueBadge({ isOverdue }: { isOverdue: boolean }) {
  const { t } = useAppTranslation()
  if (!isOverdue) return null
  return <Badge tone="critical">{t('workspace.extra.rentalsUi.badgeOverdue')}</Badge>
}

const CONTRACT_TONES: Record<ContractStatus, BadgeTone> = {
  issued: 'info',
  signed: 'positive',
  superseded: 'neutral',
  voided: 'neutral',
}

export function ContractStatusBadge({ status }: { status: ContractStatus }) {
  const { t } = useAppTranslation()
  const label =
    status === 'issued'
      ? t('workspace.ui.statusIssued')
      : status === 'signed'
        ? t('workspace.ui.statusSigned')
        : status === 'superseded'
          ? t('workspace.ui.statusSuperseded')
          : t('workspace.ui.statusVoided')

  return <Badge tone={CONTRACT_TONES[status]}>{label}</Badge>
}
