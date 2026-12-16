import {
  Ban,
  Download,
  Eye,
  MoreHorizontal,
  Plus,
  Receipt,
  Share2,
  ShieldCheck,
  Undo2,
} from 'lucide-react'
import { useState } from 'react'
import { useInRouterContext } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import {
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
  EmptyState,
  Field,
  Input,
  PdfShareDialog,
  type PdfShareTarget,
  useToast,
} from '@/components/ui'
import { ReceiptPreviewDialog } from '@/features/finance/components/ReceiptPreviewDialog'
import {
  buildPaymentReceiptPdfData,
  downloadPaymentReceiptPdf,
  sharePaymentReceiptPdf,
} from '@/features/finance/receipt-pdf'
import { useOrganizationBrandingMedia } from '@/features/workspace/useOrganizationLogo'
import { useOrganizationSettings } from '@/features/workspace/useOrganizationSettings'
import { useOrganization, usePlanFeature } from '@/features/workspace/workspace-context'
import { formatDateTime } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import { cn } from '@/lib/utils/cn'
import type { Payment, PaymentMethod } from '@/types/database'

import { useRentalPayments, useVoidPayment } from '../queries'

export interface PaymentsPanelProps {
  rentalId: string
  customerId?: string
  currency: string
  locale: string
  timeZone: string
  canRecord: boolean
  canVoid: boolean
  onRecordCharge: () => void
  onTakeDeposit: () => void
  onRefundDeposit: () => void
  onRetainDeposit?: () => void
  onRefundCharge?: () => void
  canTakeDeposit?: boolean
  depositHeldMinor: number
  depositAgreedMinor: number
  balanceDueMinor: number
  rentalReference?: string
  customerName?: string
  customerNameAr?: string | null
}

const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Cash',
  card: 'Card',
  bank_transfer: 'Bank transfer',
  cheque: 'Cheque',
  online: 'Online',
  other: 'Other',
}

/**
 * Money on this contract.
 *
 * Deposits are listed alongside payments but are never mixed into what the
 * customer has paid — a deposit reduces nothing they owe. Nothing is deleted
 * either: a mistaken entry is voided, stays visible with its reason, and stops
 * counting everywhere at once.
 */
export function PaymentsPanel({
  rentalId,
  customerId,
  currency,
  locale,
  timeZone,
  canRecord,
  canVoid,
  onRecordCharge,
  onTakeDeposit,
  onRefundDeposit,
  onRetainDeposit,
  onRefundCharge,
  canTakeDeposit = true,
  depositHeldMinor,
  depositAgreedMinor,
  balanceDueMinor,
  rentalReference,
  customerName,
  customerNameAr,
}: PaymentsPanelProps) {
  const organization = useOrganization()
  const { data: organizationSettings } = useOrganizationSettings()
  const hasBilingualAgreement = usePlanFeature('bilingual_arabic_agreement')
  const { logoUrl, signatureUrl, sealUrl } = useOrganizationBrandingMedia(organization)
  const { t } = useAppTranslation()
  const toast = useToast()
  const inRouter = useInRouterContext()
  const paymentsQuery = useRentalPayments(rentalId)
  const voidPayment = useVoidPayment()
  const [voiding, setVoiding] = useState<Payment | null>(null)
  const [reason, setReason] = useState('')
  const [downloadingId, setDownloadingId] = useState<string | null>(null)
  const [sharingId, setSharingId] = useState<string | null>(null)
  const [previewingPayment, setPreviewingPayment] = useState<Payment | null>(null)
  const [shareTarget, setShareTarget] = useState<PdfShareTarget | null>(null)

  const buildReceiptData = (payment: Payment) =>
    buildPaymentReceiptPdfData({
      id: payment.id,
      receiptNumber: payment.receipt_number,
      reference: payment.reference,
      paidAt: payment.paid_at,
      amountMinor: payment.amount_minor,
      currency: payment.currency,
      method: payment.method,
      purpose: payment.purpose,
      notes: payment.notes,
      rentalReference: rentalReference ?? null,
      customerName: customerName ?? 'Customer',
      customerNameAr: customerNameAr ?? null,
      organization,
      settings: organizationSettings,
      bilingualArabicEnabled: hasBilingualAgreement,
      logoUrl,
      signatureUrl,
      sealUrl,
    })

  const handleDownloadReceipt = async (payment: Payment) => {
    setDownloadingId(payment.id)
    try {
      await downloadPaymentReceiptPdf(buildReceiptData(payment))
    } catch (error) {
      toast.error('Could not produce receipt PDF', toErrorMessage(error))
    } finally {
      setDownloadingId(null)
    }
  }

  const handleShareReceipt = async (payment: Payment) => {
    setSharingId(payment.id)
    try {
      const fallbackTarget = await sharePaymentReceiptPdf(buildReceiptData(payment), {
        amountLabel: formatMoney(payment.amount_minor, payment.currency, { locale }),
        onView: () => setPreviewingPayment(payment),
      })
      if (fallbackTarget) {
        setShareTarget(fallbackTarget)
      }
    } catch (error) {
      toast.error('Could not produce receipt PDF', toErrorMessage(error))
    } finally {
      setSharingId(null)
    }
  }

  const payments = paymentsQuery.data ?? []

  const confirmVoid = async () => {
    if (!voiding) return
    try {
      await voidPayment.mutateAsync({ paymentId: voiding.id, reason: reason.trim() || null })
      toast.success('Payment voided', 'It stays on the record and counts nowhere.')
      setVoiding(null)
      setReason('')
    } catch (error) {
      toast.error('Could not void this payment', toErrorMessage(error))
    }
  }

  const receiptsHref = `${paths.receipts}?rentalId=${encodeURIComponent(rentalId)}`
  const newReceiptHref = `${paths.receiptNew}?rentalId=${encodeURIComponent(rentalId)}${
    customerId ? `&customerId=${encodeURIComponent(customerId)}` : ''
  }`

  return (
    <Card>
      <CardHeader
        title={t('workspace.extra.rentalsUi.moneyTitle')}
        description={t('workspace.extra.rentalsUi.moneyDesc')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {inRouter && payments.some((p) => p.direction === 'inbound') ? (
              <ButtonLink variant="ghost" size="sm" leadingIcon={<Receipt />} to={receiptsHref}>
                {t('workspace.extra.rentalsUi.receiptsBtn')}
              </ButtonLink>
            ) : null}
            {canRecord ? (
              <>
                {depositHeldMinor > 0 ? (
                  <>
                    {onRetainDeposit ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        leadingIcon={<ShieldCheck />}
                        onClick={onRetainDeposit}
                      >
                        {t('workspace.extra.financeUi.applyToBalance')}
                      </Button>
                    ) : null}
                    <Button
                      variant="secondary"
                      size="sm"
                      leadingIcon={<Undo2 />}
                      onClick={onRefundDeposit}
                    >
                      {t('workspace.extra.rentalsUi.returnDeposit')}
                    </Button>
                  </>
                ) : canTakeDeposit && depositAgreedMinor > 0 ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    leadingIcon={<ShieldCheck />}
                    onClick={onTakeDeposit}
                  >
                    {t('workspace.extra.rentalsUi.takeDeposit')}
                  </Button>
                ) : null}
                {balanceDueMinor < 0 && onRefundCharge ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    leadingIcon={<Undo2 />}
                    onClick={onRefundCharge}
                  >
                    {t('workspace.extra.rentalsUi.refundOverpayment')}
                  </Button>
                ) : null}
                {inRouter ? (
                  <ButtonLink
                    variant="secondary"
                    size="sm"
                    leadingIcon={<Receipt />}
                    to={newReceiptHref}
                  >
                    {t('workspace.extra.rentalsUi.newReceiptBtn')}
                  </ButtonLink>
                ) : null}
                <Button variant="primary" size="sm" leadingIcon={<Plus />} onClick={onRecordCharge}>
                  {t('workspace.extra.rentalsUi.recordPayment')}
                </Button>
              </>
            ) : null}
          </div>
        }
      />

      <CardBody className="space-y-4">
        <dl className="grid gap-3 sm:grid-cols-3">
          <Figure
            label={
              balanceDueMinor < 0
                ? t('workspace.extra.rentalsUi.customerCredit')
                : t('workspace.extra.rentalsUi.stillOwed')
            }
            value={formatMoney(Math.abs(balanceDueMinor), currency, { locale })}
            tone={
              balanceDueMinor > 0
                ? 'text-ink'
                : balanceDueMinor < 0
                  ? 'text-caution-700'
                  : 'text-positive-700'
            }
          />
          <Figure
            label={t('workspace.extra.rentalsUi.depositHeld')}
            value={formatMoney(depositHeldMinor, currency, { locale })}
            tone="text-ink"
          />
          <Figure
            label={t('workspace.extra.rentalsUi.depositAgreed')}
            value={formatMoney(depositAgreedMinor, currency, { locale })}
            tone="text-ink-muted"
          />
        </dl>

        {payments.length === 0 ? (
          <EmptyState
            icon={ShieldCheck}
            title={t('workspace.extra.rentalsUi.nothingRecordedTitle')}
            description={t('workspace.extra.rentalsUi.nothingRecordedDesc')}
          />
        ) : (
          <ul className="divide-line divide-y">
            {payments.map((payment) => {
              const isVoided = payment.voided_at !== null
              const isOut = payment.direction === 'outbound'
              const isAdvance =
                payment.purpose === 'rental_charge' &&
                !isOut &&
                (/\badvance\b/i.test(payment.notes ?? '') ||
                  /\badvance\b/i.test(payment.reference ?? ''))

              return (
                <li
                  key={payment.id}
                  className={cn(
                    'flex flex-wrap items-center gap-3 py-2.5',
                    isVoided && 'opacity-60',
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-ink flex flex-wrap items-center gap-1.5 text-[0.8125rem]">
                      <span data-numeric="" className={cn(isVoided && 'line-through')}>
                        {isOut ? '−' : ''}
                        {formatMoney(payment.amount_minor, payment.currency, { locale })}
                      </span>
                      {payment.purpose === 'deposit' ? (
                        <Badge tone="info">{t('workspace.extra.receipts.depositBadge')}</Badge>
                      ) : isAdvance ? (
                        <Badge tone="brand">{t('workspace.extra.rentalsUi.advanceBadge')}</Badge>
                      ) : (
                        <Badge tone="neutral">{t('workspace.extra.receipts.rentalBadge')}</Badge>
                      )}
                      {isVoided ? (
                        <Badge tone="critical">{t('workspace.extra.receipts.voidedBadge')}</Badge>
                      ) : null}
                    </p>
                    <p className="text-ink-subtle mt-0.5 text-[0.75rem]">
                      {payment.receipt_number ? (
                        <span className="identifier text-ink me-1 font-medium">
                          {payment.receipt_number} ·
                        </span>
                      ) : null}
                      {t(
                        `workspace.extra.rentalOps.${payment.method === 'cash' ? 'methodCash' : payment.method === 'card' ? 'methodCard' : payment.method === 'bank_transfer' ? 'methodBankTransfer' : payment.method === 'cheque' ? 'methodCheque' : payment.method === 'online' ? 'methodOnline' : 'methodOther'}`,
                        { defaultValue: METHOD_LABELS[payment.method] },
                      )}{' '}
                      · {formatDateTime(new Date(payment.paid_at), { locale, timeZone })}
                      {payment.reference ? ` · ${payment.reference}` : ''}
                    </p>
                    {isVoided && payment.void_reason ? (
                      <p className="text-ink-subtle mt-0.5 text-[0.75rem] italic">
                        {payment.void_reason}
                      </p>
                    ) : null}
                  </div>

                  {!isOut && !isVoided ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t('workspace.extra.receipts.downloadPdf')}
                      isLoading={downloadingId === payment.id}
                      onClick={() => void handleDownloadReceipt(payment)}
                      title={t('workspace.extra.receipts.downloadPdf')}
                    >
                      <Download className="size-3.5" aria-hidden="true" />
                    </Button>
                  ) : null}

                  {!isVoided && (!isOut || canVoid) ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="size-11 px-0 sm:size-8"
                          aria-label={t('common.moreActions')}
                        >
                          <MoreHorizontal className="size-4" aria-hidden="true" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {!isOut ? (
                          <>
                            <DropdownMenuItem
                              disabled={sharingId === payment.id}
                              onSelect={() => void handleShareReceipt(payment)}
                            >
                              <Share2 aria-hidden="true" />
                              {t('common.share')}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => setPreviewingPayment(payment)}>
                              <Eye aria-hidden="true" />
                              {t('common.view')}
                            </DropdownMenuItem>
                          </>
                        ) : null}
                        {!isOut && canVoid ? <DropdownMenuSeparator /> : null}
                        {canVoid ? (
                          <DropdownMenuItem tone="critical" onSelect={() => setVoiding(payment)}>
                            <Ban aria-hidden="true" />
                            {t('workspace.extra.rentalsUi.voidPayment')}
                          </DropdownMenuItem>
                        ) : null}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </CardBody>

      <ConfirmDialog
        open={voiding !== null}
        onOpenChange={(open) => {
          if (!open) {
            setVoiding(null)
            setReason('')
          }
        }}
        title={t('workspace.extra.rentalsUi.voidPaymentTitle')}
        description={t('workspace.extra.rentalsUi.voidPaymentDesc')}
        confirmLabel={t('workspace.extra.rentalsUi.voidPayment')}
        isPending={voidPayment.isPending}
        onConfirm={() => void confirmVoid()}
      >
        <Field label={t('workspace.extra.rentalsUi.voidReasonLabel')}>
          <Input
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={500}
            placeholder="Entered twice"
          />
        </Field>
      </ConfirmDialog>

      <ReceiptPreviewDialog
        data={previewingPayment ? buildReceiptData(previewingPayment) : null}
        onClose={() => setPreviewingPayment(null)}
        onShare={previewingPayment ? () => void handleShareReceipt(previewingPayment) : undefined}
        isSharing={previewingPayment ? sharingId === previewingPayment.id : false}
      />

      <PdfShareDialog target={shareTarget} onClose={() => setShareTarget(null)} />
    </Card>
  )
}

function Figure({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className="border-line rounded-md border px-3 py-2">
      <dt className="text-ink-subtle text-[0.75rem]">{label}</dt>
      <dd data-numeric="" className={cn('mt-0.5 text-[0.9375rem] font-semibold', tone)}>
        {value}
      </dd>
    </div>
  )
}
