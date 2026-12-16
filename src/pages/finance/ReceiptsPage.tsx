import { Ban, Download, Eye, Plus, Printer, Receipt, Share2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { customerDetailPath, paths, rentalDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  CardBody,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  ListPagination,
  ListToolbar,
  PageHeader,
  PdfShareDialog,
  type PdfShareTarget,
  Select,
  SkeletonTable,
  useToast,
} from '@/components/ui'
import { ReceiptPreviewDialog } from '@/features/finance/components/ReceiptPreviewDialog'
import {
  buildPaymentReceiptPdfData,
  downloadPaymentReceiptPdf,
  openPaymentReceiptPdfForPrint,
  sharePaymentReceiptPdf,
} from '@/features/finance/receipt-pdf'
import { type ReceiptListRow, useReceiptsPage } from '@/features/finance/receipts'
import { RENTAL_STATUS_LABELS } from '@/features/rentals/lifecycle'
import { useVoidPayment } from '@/features/rentals/queries'
import { PAYMENT_METHOD_OPTIONS } from '@/features/rentals/schemas'
import { useOrganizationBrandingMedia } from '@/features/workspace/useOrganizationLogo'
import { useOrganizationSettings } from '@/features/workspace/useOrganizationSettings'
import {
  useOrganization,
  usePermission,
  usePlanFeature,
} from '@/features/workspace/workspace-context'
import { formatDateTime } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import { cn } from '@/lib/utils/cn'
import type { PaymentMethod, PaymentPurpose, RentalStatus } from '@/types/database'

export function ReceiptsPage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const { data: organizationSettings } = useOrganizationSettings()
  const hasBilingualAgreement = usePlanFeature('bilingual_arabic_agreement')
  const locale = activeLocale || organization.locale
  const { logoUrl, signatureUrl, sealUrl } = useOrganizationBrandingMedia(organization)
  const toast = useToast()

  const methodLabels = useMemo<Record<PaymentMethod, string>>(
    () => ({
      cash: t('workspace.extra.financePagesDeep.methodCash'),
      card: t('workspace.extra.financePagesDeep.methodCard'),
      bank_transfer: t('workspace.extra.financePagesDeep.methodBankTransfer'),
      cheque: t('workspace.extra.financePagesDeep.methodCheque'),
      online: t('workspace.extra.financePagesDeep.methodOnlineUpi'),
      other: t('workspace.extra.financePagesDeep.methodOther'),
    }),
    [t],
  )

  const canCreate = usePermission('payments.create')
  const canVoid = usePermission('payments.delete')

  const [searchParams, setSearchParams] = useSearchParams()
  const rentalIdFilter = searchParams.get('rentalId')?.trim() || ''

  const [search, setSearch] = useState(() => searchParams.get('search') ?? '')
  const [purpose, setPurpose] = useState<PaymentPurpose | 'all'>('all')
  const [method, setMethod] = useState<PaymentMethod | 'all'>('all')
  const [includeVoided, setIncludeVoided] = useState(false)
  const [page, setPage] = useState(1)
  const [voidTarget, setVoidTarget] = useState<ReceiptListRow | null>(null)
  const [voidReason, setVoidReason] = useState('')
  const [busyReceiptId, setBusyReceiptId] = useState<string | null>(null)
  const [sharingReceiptId, setSharingReceiptId] = useState<string | null>(null)
  const [previewingRow, setPreviewingRow] = useState<ReceiptListRow | null>(null)
  const [shareTarget, setShareTarget] = useState<PdfShareTarget | null>(null)

  const receiptsQuery = useReceiptsPage({
    search,
    purpose,
    method,
    rentalId: rentalIdFilter || null,
    includeVoided,
    page,
    pageSize: 25,
  })
  const voidPayment = useVoidPayment()
  const createHref = rentalIdFilter
    ? `${paths.receiptNew}?rentalId=${encodeURIComponent(rentalIdFilter)}`
    : paths.receiptNew

  const buildPdfData = (row: ReceiptListRow) =>
    buildPaymentReceiptPdfData({
      id: row.id,
      receiptNumber: row.receipt_number,
      reference: row.reference,
      paidAt: row.paid_at,
      amountMinor: row.amount_minor,
      currency: row.currency,
      method: row.method,
      purpose: row.purpose,
      notes: row.notes,
      rentalReference: row.rental_reference,
      customerName: row.customer_name,
      customerNameAr: row.customer_name_ar,
      organization,
      settings: organizationSettings,
      locale,
      bilingualArabicEnabled: hasBilingualAgreement,
      logoUrl,
      signatureUrl,
      sealUrl,
    })

  const handlePdf = async (row: ReceiptListRow, action: 'download' | 'print') => {
    setBusyReceiptId(row.id)
    try {
      const data = buildPdfData(row)
      if (action === 'download') {
        await downloadPaymentReceiptPdf(data)
      } else {
        await openPaymentReceiptPdfForPrint(data)
      }
    } catch (error) {
      toast.error(t('workspace.extra.receipts.pdfFailedToast'), toErrorMessage(error))
    } finally {
      setBusyReceiptId(null)
    }
  }

  const handleShareReceipt = async (row: ReceiptListRow) => {
    setSharingReceiptId(row.id)
    try {
      const fallbackTarget = await sharePaymentReceiptPdf(buildPdfData(row), {
        amountLabel: formatMoney(row.amount_minor, row.currency, { locale }),
        onView: () => setPreviewingRow(row),
      })
      if (fallbackTarget) {
        setShareTarget(fallbackTarget)
      }
    } catch (error) {
      toast.error(t('workspace.extra.receipts.pdfFailedToast'), toErrorMessage(error))
    } finally {
      setSharingReceiptId(null)
    }
  }

  const activeFilterCount =
    (purpose !== 'all' ? 1 : 0) +
    (method !== 'all' ? 1 : 0) +
    (includeVoided ? 1 : 0) +
    (rentalIdFilter ? 1 : 0)

  const clearAllFilters = () => {
    setPurpose('all')
    setMethod('all')
    setIncludeVoided(false)
    setSearch('')
    setPage(1)
    if (rentalIdFilter || searchParams.has('search')) {
      setSearchParams(new URLSearchParams(), { replace: true })
    }
  }

  const rentalStatusBadgeLabel = (status: string | null): string | null => {
    switch (status) {
      case 'draft':
        return t('workspace.ui.statusDraft')
      case 'reserved':
        return t('workspace.ui.statusReserved')
      case 'active':
        return t('workspace.ui.statusActive')
      case 'completed':
        return t('workspace.ui.statusCompleted')
      case 'cancelled':
        return t('workspace.ui.statusCancelled')
      case null:
        return null
      default:
        return status && status in RENTAL_STATUS_LABELS
          ? RENTAL_STATUS_LABELS[status as RentalStatus]
          : null
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('workspace.pages.receiptsTitle')}
        description={t('workspace.pages.receiptsDesc')}
        actions={
          canCreate ? (
            <ButtonLink variant="primary" leadingIcon={<Plus />} to={createHref}>
              {t('workspace.pages.createReceiptBtn')}
            </ButtonLink>
          ) : undefined
        }
      />

      {rentalIdFilter ? (
        <Alert tone="info">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {t('workspace.extra.receipts.filteringRentalPrefix')}{' '}
              <Link
                to={rentalDetailPath(rentalIdFilter)}
                className="font-semibold underline hover:no-underline"
              >
                {receiptsQuery.data?.rows[0]?.rental_reference ||
                  t('workspace.extra.receipts.selectedRentalFallback')}
              </Link>
              .
            </span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setPage(1)
                setSearchParams(new URLSearchParams(), { replace: true })
              }}
            >
              {t('workspace.extra.receipts.showAllReceipts')}
            </Button>
          </div>
        </Alert>
      ) : null}

      <ListToolbar
        search={search}
        onSearchChange={(value) => {
          setSearch(value)
          setPage(1)
        }}
        searchPlaceholder={t('workspace.ui.searchReceipts')}
        searchAriaLabel={t('workspace.ui.searchReceipts')}
        activeFilterCount={activeFilterCount}
        onClearAll={clearAllFilters}
        filterGridClassName="sm:grid-cols-3 lg:grid-cols-3"
      >
        <Field label={t('workspace.ui.purpose')}>
          <Select
            aria-label={t('workspace.ui.purpose')}
            value={purpose}
            onChange={(e) => {
              setPurpose(e.target.value as PaymentPurpose | 'all')
              setPage(1)
            }}
            options={[
              { value: 'all', label: t('workspace.ui.allPurposes') },
              { value: 'rental_charge', label: t('workspace.ui.rentalCharges') },
              { value: 'deposit', label: t('workspace.ui.securityDeposits') },
            ]}
          />
        </Field>
        <Field label={t('workspace.ui.method')}>
          <Select
            aria-label={t('workspace.ui.method')}
            value={method}
            onChange={(e) => {
              setMethod(e.target.value as PaymentMethod | 'all')
              setPage(1)
            }}
            options={[
              { value: 'all', label: t('workspace.ui.allMethods') },
              ...PAYMENT_METHOD_OPTIONS,
            ]}
          />
        </Field>
        <Field label={t('workspace.extra.receipts.voidedEntriesLabel')}>
          <Select
            aria-label={t('workspace.extra.receipts.voidedEntriesLabel')}
            value={includeVoided ? 'include' : 'active'}
            onChange={(e) => {
              setIncludeVoided(e.target.value === 'include')
              setPage(1)
            }}
            options={[
              { value: 'active', label: t('workspace.extra.receipts.activeReceiptsOnly') },
              { value: 'include', label: t('workspace.extra.receipts.includeVoidedReceipts') },
            ]}
          />
        </Field>
      </ListToolbar>

      {receiptsQuery.isError ? (
        <ErrorState error={receiptsQuery.error} onRetry={() => void receiptsQuery.refetch()} />
      ) : receiptsQuery.isLoading ? (
        <Card>
          <CardBody>
            <SkeletonTable rows={5} columns={6} />
          </CardBody>
        </Card>
      ) : (receiptsQuery.data?.rows ?? []).length === 0 ? (
        <EmptyState
          icon={Receipt}
          title={t('workspace.ui.noReceiptsTitle')}
          description={t('workspace.ui.noReceiptsDesc')}
          action={
            activeFilterCount > 0 || search.trim() !== '' ? (
              <Button variant="secondary" onClick={clearAllFilters}>
                {t('workspace.ui.clearFilters')}
              </Button>
            ) : canCreate ? (
              <ButtonLink variant="primary" leadingIcon={<Plus />} to={createHref}>
                {t('workspace.ui.createFirstReceipt')}
              </ButtonLink>
            ) : undefined
          }
        />
      ) : (
        <Card>
          <ul className="divide-line divide-y md:hidden">
            {(receiptsQuery.data?.rows ?? []).map((row) => {
              const isVoided = row.voided_at !== null
              const rentalStatusLabel = rentalStatusBadgeLabel(row.rental_status)
              return (
                <li key={row.id} className={cn('space-y-2 p-4', isVoided && 'opacity-65')}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-1.5 font-medium">
                        <span className="identifier text-ink">
                          {row.receipt_number || `RCP-${row.id.slice(0, 6).toUpperCase()}`}
                        </span>
                        <Badge tone={row.purpose === 'deposit' ? 'info' : 'neutral'}>
                          {row.purpose === 'deposit'
                            ? t('workspace.extra.receipts.depositBadge')
                            : t('workspace.extra.receipts.rentalBadge')}
                        </Badge>
                        {isVoided ? (
                          <Badge tone="critical">{t('workspace.extra.receipts.voidedBadge')}</Badge>
                        ) : null}
                      </p>
                      <p className="text-ink-subtle mt-0.5 text-xs">
                        {formatDateTime(new Date(row.paid_at), {
                          locale,
                          timeZone: organization.time_zone,
                        })}{' '}
                        · {methodLabels[row.method]}
                      </p>
                    </div>
                    <span
                      className={cn(
                        'numeric text-ink font-semibold whitespace-nowrap',
                        isVoided && 'line-through',
                      )}
                    >
                      {formatMoney(row.amount_minor, row.currency, { locale })}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    {row.customer_id ? (
                      <Link
                        to={customerDetailPath(row.customer_id)}
                        className="text-ink font-medium hover:underline"
                      >
                        {row.customer_name}
                      </Link>
                    ) : (
                      <span className="text-ink font-medium">{row.customer_name}</span>
                    )}
                    {row.rental_id && row.rental_reference ? (
                      <span className="inline-flex items-center gap-1">
                        <Link
                          to={rentalDetailPath(row.rental_id)}
                          className="text-brand-700 font-medium hover:underline"
                        >
                          {row.rental_reference}
                        </Link>
                        {rentalStatusLabel ? (
                          <span className="text-ink-subtle">({rentalStatusLabel})</span>
                        ) : null}
                      </span>
                    ) : (
                      <span className="text-ink-subtle">{t('workspace.ui.standalone')}</span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Button size="sm" variant="secondary" onClick={() => setPreviewingRow(row)}>
                      <Eye className="size-3.5" aria-hidden="true" />
                      {t('common.view')}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      isLoading={sharingReceiptId === row.id}
                      onClick={() => void handleShareReceipt(row)}
                    >
                      <Share2 className="size-3.5" aria-hidden="true" />
                      {t('common.share')}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      isLoading={busyReceiptId === row.id}
                      onClick={() => void handlePdf(row, 'download')}
                    >
                      <Download className="size-3.5" aria-hidden="true" />
                      {t('workspace.extra.financePagesDeep.pdfBtnLabel')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void handlePdf(row, 'print')}>
                      <Printer className="size-3.5" aria-hidden="true" />
                      {t('common.print')}
                    </Button>
                    {canVoid && !isVoided ? (
                      <Button size="sm" variant="ghost" onClick={() => setVoidTarget(row)}>
                        <Ban className="size-3.5" aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                </li>
              )
            })}
          </ul>

          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[48rem] text-start text-[0.8125rem]">
              <thead className="bg-surface-inset text-ink-subtle border-line border-b text-[0.75rem]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">
                    {t('workspace.extra.receipts.receiptNumberCol')}
                  </th>
                  <th className="px-4 py-2.5 font-medium">{t('workspace.ui.date')}</th>
                  <th className="px-4 py-2.5 font-medium">{t('workspace.ui.customer')}</th>
                  <th className="px-4 py-2.5 font-medium">
                    {t('workspace.extra.receipts.rentalCol')}
                  </th>
                  <th className="px-4 py-2.5 font-medium">
                    {t('workspace.extra.receipts.methodAndPurpose')}
                  </th>
                  <th className="px-4 py-2.5 text-end font-medium">{t('workspace.ui.amount')}</th>
                  <th className="px-4 py-2.5 text-end font-medium">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-line divide-y">
                {(receiptsQuery.data?.rows ?? []).map((row) => {
                  const isVoided = row.voided_at !== null
                  const rentalStatusLabel = rentalStatusBadgeLabel(row.rental_status)
                  return (
                    <tr
                      key={row.id}
                      className={cn('hover:bg-surface-muted/40', isVoided && 'opacity-65')}
                    >
                      <td className="px-4 py-3 font-medium">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="identifier text-ink">
                            {row.receipt_number || `RCP-${row.id.slice(0, 6).toUpperCase()}`}
                          </span>
                          {isVoided ? (
                            <Badge tone="critical">
                              {t('workspace.extra.receipts.voidedBadge')}
                            </Badge>
                          ) : null}
                        </div>
                        {row.reference ? (
                          <p className="text-ink-subtle text-xs font-normal">{row.reference}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {formatDateTime(new Date(row.paid_at), {
                          locale,
                          timeZone: organization.time_zone,
                        })}
                      </td>
                      <td className="px-4 py-3">
                        {row.customer_id ? (
                          <Link
                            to={customerDetailPath(row.customer_id)}
                            className="text-ink font-medium hover:underline"
                          >
                            {row.customer_name}
                          </Link>
                        ) : (
                          row.customer_name
                        )}
                        {row.customer_name_ar && row.customer_name_ar !== row.customer_name ? (
                          <p dir="rtl" className="text-ink-subtle text-xs">
                            {row.customer_name_ar}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        {row.rental_id && row.rental_reference ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              to={rentalDetailPath(row.rental_id)}
                              className="text-brand-700 font-medium hover:underline"
                            >
                              {row.rental_reference}
                            </Link>
                            {rentalStatusLabel ? (
                              <Badge tone="neutral">{rentalStatusLabel}</Badge>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-ink-subtle text-xs">
                            {t('workspace.ui.standalone')}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{methodLabels[row.method]}</span>
                          <Badge tone={row.purpose === 'deposit' ? 'info' : 'neutral'}>
                            {row.purpose === 'deposit'
                              ? t('workspace.extra.receipts.depositBadge')
                              : t('workspace.extra.receipts.rentalBadge')}
                          </Badge>
                        </div>
                      </td>
                      <td
                        className={cn(
                          'numeric px-4 py-3 text-end font-semibold whitespace-nowrap',
                          isVoided && 'line-through',
                        )}
                      >
                        {formatMoney(row.amount_minor, row.currency, { locale })}
                      </td>
                      <td className="px-4 py-3 text-end whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={t('common.view')}
                            onClick={() => setPreviewingRow(row)}
                            title={t('common.view')}
                          >
                            <Eye className="size-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={t('common.share')}
                            isLoading={sharingReceiptId === row.id}
                            onClick={() => void handleShareReceipt(row)}
                            title={t('common.share')}
                          >
                            <Share2 className="size-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={t('common.downloadPdf')}
                            isLoading={busyReceiptId === row.id}
                            onClick={() => void handlePdf(row, 'download')}
                            title={t('common.downloadPdf')}
                          >
                            <Download className="size-3.5" aria-hidden="true" />
                            {t('workspace.extra.financePagesDeep.pdfBtnLabel')}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={t('common.print')}
                            onClick={() => void handlePdf(row, 'print')}
                            title={t('common.print')}
                          >
                            <Printer className="size-3.5" aria-hidden="true" />
                          </Button>
                          {canVoid && !isVoided ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={t('workspace.ui.voidReceipt')}
                              onClick={() => setVoidTarget(row)}
                              title={t('workspace.ui.voidReceipt')}
                            >
                              <Ban className="size-3.5" aria-hidden="true" />
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {receiptsQuery.data && receiptsQuery.data.pageCount > 1 ? (
            <div className="border-line border-t px-4 py-3">
              <ListPagination
                page={page}
                pageCount={receiptsQuery.data.pageCount}
                total={receiptsQuery.data.total}
                noun="receipt"
                onPageChange={setPage}
              />
            </div>
          ) : null}
        </Card>
      )}

      <ConfirmDialog
        open={voidTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setVoidTarget(null)
            setVoidReason('')
          }
        }}
        title={t('workspace.extra.receipts.voidDialogTitle')}
        description={t('workspace.extra.receipts.voidDialogDesc')}
        confirmLabel={t('workspace.ui.voidReceipt')}
        tone="danger"
        isPending={voidPayment.isPending}
        onConfirm={async () => {
          if (!voidTarget) return
          try {
            await voidPayment.mutateAsync({
              paymentId: voidTarget.id,
              reason: voidReason.trim() || null,
            })
            toast.success(t('workspace.extra.receipts.receiptVoidedToast'))
            setVoidTarget(null)
            setVoidReason('')
          } catch (error) {
            toast.error(t('workspace.extra.receipts.voidReceiptFailedToast'), toErrorMessage(error))
          }
        }}
      >
        <Field label={t('workspace.extra.receipts.voidReasonLabel')}>
          <Input
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
            placeholder={t('workspace.extra.receipts.voidReasonPlaceholder')}
          />
        </Field>
      </ConfirmDialog>

      <ReceiptPreviewDialog
        data={previewingRow ? buildPdfData(previewingRow) : null}
        onClose={() => setPreviewingRow(null)}
        onShare={previewingRow ? () => void handleShareReceipt(previewingRow) : undefined}
        isSharing={previewingRow ? sharingReceiptId === previewingRow.id : false}
      />

      <PdfShareDialog target={shareTarget} onClose={() => setShareTarget(null)} />
    </div>
  )
}
