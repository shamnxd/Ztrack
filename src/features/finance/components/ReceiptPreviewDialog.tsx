import { Download, Printer, Share2 } from 'lucide-react'
import { useState } from 'react'

import { Button, Dialog, DialogContent, useToast } from '@/components/ui'
import { formatDateTime, normalizeDateFormat, normalizeTimeFormat } from '@/lib/datetime/format'
import { isRtlLocale } from '@/lib/i18n/regions'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { PaymentMethod, PaymentPurpose } from '@/types/database'

import type { PaymentReceiptPdfData } from '../receipt-document'
import { downloadPaymentReceiptPdf, openPaymentReceiptPdfForPrint } from '../receipt-pdf'

export interface ReceiptPreviewDialogProps {
  readonly data: PaymentReceiptPdfData | null
  readonly onClose: () => void
  readonly onShare?: () => void
  readonly isSharing?: boolean
}

const METHOD_EN: Record<PaymentMethod, string> = {
  cash: 'Cash',
  card: 'Card',
  bank_transfer: 'Bank transfer',
  cheque: 'Cheque',
  online: 'Online / UPI',
  other: 'Other',
}

const METHOD_AR: Record<PaymentMethod, string> = {
  cash: 'نقداً',
  card: 'بطاقة',
  bank_transfer: 'تحويل بنكي',
  cheque: 'شيك',
  online: 'دفع إلكتروني',
  other: 'أخرى',
}

const PURPOSE_EN: Record<PaymentPurpose, string> = {
  rental_charge: 'Rental charge payment',
  deposit: 'Refundable security deposit',
}

const PURPOSE_AR: Record<PaymentPurpose, string> = {
  rental_charge: 'دفعة إيجار مركبة',
  deposit: 'تأمين مسترد',
}

export function ReceiptPreviewDialog({
  data,
  onClose,
  onShare,
  isSharing = false,
}: ReceiptPreviewDialogProps) {
  const { t } = useAppTranslation()
  const toast = useToast()
  const [busyAction, setBusyAction] = useState<'download' | 'print' | null>(null)

  if (!data) return null

  const { agency } = data
  const locale = agency.locale || 'en'
  const showArabic = Boolean(agency.bilingualArabicEnabled) || isRtlLocale(locale)
  const primaryAgencyName = agency.legalName || agency.name
  const distinctAgencyNameAr =
    agency.nameAr?.trim() && agency.nameAr.trim() !== primaryAgencyName.trim()
      ? agency.nameAr.trim()
      : null
  const distinctAgencyAddressAr =
    agency.addressAr?.trim() && agency.addressAr.trim() !== (agency.addressLine ?? '').trim()
      ? agency.addressAr.trim()
      : null

  const paidFormatted = formatDateTime(new Date(data.paidAt), {
    locale,
    timeZone: agency.timeZone || 'UTC',
    dateFormat: agency.dateFormat ? normalizeDateFormat(agency.dateFormat) : undefined,
    timeFormat: agency.timeFormat ? normalizeTimeFormat(agency.timeFormat) : undefined,
  })
  const amountText = formatMoney(data.amountMinor, data.currency, { locale })

  const customerEn = data.customerName.trim()
  const customerAr =
    showArabic && data.customerNameAr?.trim() && data.customerNameAr.trim() !== customerEn
      ? data.customerNameAr.trim()
      : null

  const handleAction = async (action: 'download' | 'print') => {
    setBusyAction(action)
    try {
      if (action === 'download') {
        await downloadPaymentReceiptPdf(data)
      } else {
        await openPaymentReceiptPdfForPrint(data)
      }
    } catch (error) {
      toast.error(t('workspace.extra.receipts.pdfFailedToast'), toErrorMessage(error))
    } finally {
      setBusyAction(null)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent
        title={`Receipt ${data.receiptNumber}`}
        description={data.customerName}
        size="lg"
        footer={
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={onClose}
              disabled={busyAction !== null || isSharing}
            >
              {t('common.close')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              leadingIcon={<Printer />}
              isLoading={busyAction === 'print'}
              disabled={busyAction === 'download' || isSharing}
              onClick={() => void handleAction('print')}
            >
              {t('common.print')}
            </Button>
            {onShare ? (
              <Button
                type="button"
                variant="secondary"
                leadingIcon={<Share2 />}
                isLoading={isSharing}
                disabled={busyAction !== null}
                onClick={onShare}
              >
                {t('common.share')}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="primary"
              leadingIcon={<Download />}
              isLoading={busyAction === 'download'}
              disabled={busyAction === 'print' || isSharing}
              onClick={() => void handleAction('download')}
            >
              {t('common.downloadPdf')}
            </Button>
          </div>
        }
      >
        <div className="border-line rounded-lg border bg-white p-5 text-xs text-slate-900 shadow-xs sm:p-7">
          {/* Header */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-900 pb-4">
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-bold text-slate-900">{primaryAgencyName}</p>
              {agency.commercialRegistrationNo ? (
                <p className="text-slate-600">C.R. No.: {agency.commercialRegistrationNo}</p>
              ) : null}
              {agency.addressLine ? <p className="text-slate-600">{agency.addressLine}</p> : null}
              {agency.phone || agency.email ? (
                <p className="text-slate-600">
                  {[agency.phone, agency.email].filter(Boolean).join(' · ')}
                </p>
              ) : null}
            </div>

            {agency.logoUrl ? (
              <img
                src={agency.logoUrl}
                alt={`${agency.name} logo`}
                className="max-h-14 max-w-36 object-contain"
              />
            ) : null}

            {showArabic && (distinctAgencyNameAr || distinctAgencyAddressAr) ? (
              <div dir="rtl" className="min-w-0 space-y-0.5 text-end">
                {distinctAgencyNameAr ? (
                  <p className="text-sm font-bold text-slate-900">{distinctAgencyNameAr}</p>
                ) : null}
                {agency.commercialRegistrationNo ? (
                  <p className="text-slate-600">س.ت: {agency.commercialRegistrationNo}</p>
                ) : null}
                {distinctAgencyAddressAr ? (
                  <p className="text-slate-600">{distinctAgencyAddressAr}</p>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Title & Receipt Number */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold tracking-wide text-slate-900 uppercase">
                Payment Receipt
              </h3>
              {showArabic ? (
                <p dir="rtl" className="text-sm font-semibold text-slate-700">
                  سند قبض
                </p>
              ) : null}
            </div>
            <div className="text-end">
              <p className="identifier text-sm font-bold text-slate-900">{data.receiptNumber}</p>
              <p className="text-slate-500">{paidFormatted}</p>
            </div>
          </div>

          {/* Amount Banner */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-4 py-3">
            <div>
              <p className="text-[0.6875rem] font-medium tracking-wider text-slate-500 uppercase">
                Amount Received
              </p>
              {showArabic ? (
                <p dir="rtl" className="text-xs text-slate-600">
                  المبلغ المستلم
                </p>
              ) : null}
            </div>
            <p className="numeric text-lg font-bold text-slate-900">{amountText}</p>
          </div>

          {/* Details Table */}
          <dl className="mt-4 divide-y divide-slate-200 rounded-md border border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
              <dt className="text-slate-500">Received from {showArabic ? '· استلمنا من' : ''}</dt>
              <dd className="text-end font-semibold text-slate-900">
                <span>{customerEn}</span>
                {customerAr ? (
                  <span dir="rtl" className="ms-2 text-slate-700">
                    ({customerAr})
                  </span>
                ) : null}
              </dd>
            </div>

            {data.rentalReference ? (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                <dt className="text-slate-500">
                  Rental / Contract {showArabic ? '· رقم العقد' : ''}
                </dt>
                <dd className="identifier font-semibold text-slate-900">{data.rentalReference}</dd>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
              <dt className="text-slate-500">Purpose {showArabic ? '· الغرض' : ''}</dt>
              <dd className="text-end font-semibold text-slate-900">
                {PURPOSE_EN[data.purpose]}
                {showArabic ? (
                  <span dir="rtl" className="ms-2 text-slate-700">
                    · {PURPOSE_AR[data.purpose]}
                  </span>
                ) : null}
              </dd>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
              <dt className="text-slate-500">Payment method {showArabic ? '· طريقة الدفع' : ''}</dt>
              <dd className="text-end font-semibold text-slate-900">
                {METHOD_EN[data.method]}
                {showArabic ? (
                  <span dir="rtl" className="ms-2 text-slate-700">
                    · {METHOD_AR[data.method]}
                  </span>
                ) : null}
              </dd>
            </div>

            {data.reference ? (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                <dt className="text-slate-500">Reference {showArabic ? '· المرجع' : ''}</dt>
                <dd className="font-semibold text-slate-900">{data.reference}</dd>
              </div>
            ) : null}
          </dl>

          {data.notes ? (
            <div className="mt-4 rounded-md border border-slate-200 px-3.5 py-2.5">
              <p className="text-[0.6875rem] font-medium text-slate-500 uppercase">
                Notes {showArabic ? '· ملاحظات' : ''}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-slate-800">{data.notes}</p>
            </div>
          ) : null}

          {agency.signatureUrl || agency.sealUrl ? (
            <div className="mt-5 flex flex-wrap items-end justify-between gap-4 border-t border-slate-200 pt-4">
              <div className="flex items-center gap-3">
                {agency.signatureUrl ? (
                  <img
                    src={agency.signatureUrl}
                    alt="Agency signature"
                    className="max-h-14 max-w-36 object-contain"
                  />
                ) : null}
                {agency.sealUrl ? (
                  <img src={agency.sealUrl} alt="Agency seal" className="size-16 object-contain" />
                ) : null}
              </div>
              <p className="text-[0.6875rem] text-slate-500">
                Authorised signature {showArabic ? '· التوقيع المعتمد' : ''}
              </p>
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}
