import { Ban, Download, Plus, Printer, Receipt } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import { customerDetailPath, paths, rentalDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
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
  Select,
  SkeletonTable,
  useToast,
} from '@/components/ui'
import {
  downloadPaymentReceiptPdf,
  openPaymentReceiptPdfForPrint,
} from '@/features/finance/receipt-pdf'
import type { PaymentReceiptPdfData } from '@/features/finance/receipt-document'
import { type ReceiptListRow, useReceiptsPage } from '@/features/finance/receipts'
import { useVoidPayment } from '@/features/rentals/queries'
import { PAYMENT_METHOD_OPTIONS } from '@/features/rentals/schemas'
import { useOrganizationLogo } from '@/features/workspace/useOrganizationLogo'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatDateTime } from '@/lib/datetime/format'
import { formatMoney } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { PaymentMethod, PaymentPurpose } from '@/types/database'

const METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: 'Cash',
  card: 'Card',
  bank_transfer: 'Bank transfer',
  cheque: 'Cheque',
  online: 'Online / UPI',
  other: 'Other',
}

export function ReceiptsPage() {
  const { t } = useAppTranslation()
  const organization = useOrganization()
  const { data: logoUrl } = useOrganizationLogo(organization.id, organization.logo_path)
  const toast = useToast()

  const canCreate = usePermission('payments.create')
  const canVoid = usePermission('payments.delete')

  const [search, setSearch] = useState('')
  const [purpose, setPurpose] = useState<PaymentPurpose | 'all'>('all')
  const [method, setMethod] = useState<PaymentMethod | 'all'>('all')
  const [page, setPage] = useState(1)
  const [voidTarget, setVoidTarget] = useState<ReceiptListRow | null>(null)
  const [voidReason, setVoidReason] = useState('')
  const [busyReceiptId, setBusyReceiptId] = useState<string | null>(null)

  const receiptsQuery = useReceiptsPage({ search, purpose, method, page, pageSize: 25 })
  const voidPayment = useVoidPayment()

  const buildPdfData = (row: ReceiptListRow): PaymentReceiptPdfData => {
    const address = [
      organization.address_line1,
      organization.address_line2,
      organization.city,
      organization.country_code,
    ]
      .filter((v): v is string => Boolean(v && v.trim()))
      .join(', ')

    return {
      receiptNumber:
        row.receipt_number || row.reference || `RCP-${row.id.slice(0, 6).toUpperCase()}`,
      paidAt: row.paid_at,
      amountMinor: row.amount_minor,
      currency: row.currency,
      method: row.method,
      purpose: row.purpose,
      reference: row.reference,
      notes: row.notes,
      rentalReference: row.rental_reference,
      customerName: row.customer_name,
      customerNameAr: row.customer_name_ar,
      agency: {
        name: organization.name,
        nameAr: organization.name_ar ?? null,
        legalName: organization.legal_name,
        commercialRegistrationNo: organization.commercial_registration_no ?? null,
        taxIdentifier: organization.tax_identifier,
        phone: organization.phone,
        email: organization.email,
        addressLine: address || null,
        addressAr: organization.address_ar ?? null,
        locale: organization.locale,
        timeZone: organization.time_zone,
        logoUrl: logoUrl ?? null,
      },
    }
  }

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
      toast.error('Could not produce receipt PDF', toErrorMessage(error))
    } finally {
      setBusyReceiptId(null)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('workspace.pages.receiptsTitle')}
        description={t('workspace.pages.receiptsDesc')}
        actions={
          canCreate ? (
            <ButtonLink variant="primary" leadingIcon={<Plus />} to={paths.receiptNew}>
              {t('workspace.pages.createReceiptBtn')}
            </ButtonLink>
          ) : undefined
        }
      />

      <ListToolbar
        search={search}
        onSearchChange={(value) => {
          setSearch(value)
          setPage(1)
        }}
        searchPlaceholder="Search receipt #, reference, or notes…"
        searchAriaLabel="Search payment receipts"
        activeFilterCount={(purpose !== 'all' ? 1 : 0) + (method !== 'all' ? 1 : 0)}
        onClearAll={() => {
          setPurpose('all')
          setMethod('all')
          setPage(1)
        }}
      >
        <Field label="Purpose">
          <Select
            aria-label="Filter by purpose"
            value={purpose}
            onChange={(e) => {
              setPurpose(e.target.value as PaymentPurpose | 'all')
              setPage(1)
            }}
            options={[
              { value: 'all', label: 'All purposes' },
              { value: 'rental_charge', label: 'Rental charges' },
              { value: 'deposit', label: 'Security deposits' },
            ]}
          />
        </Field>
        <Field label="Method">
          <Select
            aria-label="Filter by payment method"
            value={method}
            onChange={(e) => {
              setMethod(e.target.value as PaymentMethod | 'all')
              setPage(1)
            }}
            options={[{ value: 'all', label: 'All methods' }, ...PAYMENT_METHOD_OPTIONS]}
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
          title="No payment receipts yet"
          description="Receipts created here or recorded on rental contracts appear with printable voucher PDFs."
          action={
            canCreate ? (
              <ButtonLink variant="primary" leadingIcon={<Plus />} to={paths.receiptNew}>
                Create first receipt
              </ButtonLink>
            ) : undefined
          }
        />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[48rem] text-start text-[0.8125rem]">
              <thead className="bg-surface-inset text-ink-subtle border-line border-b text-[0.75rem]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Receipt #</th>
                  <th className="px-4 py-2.5 font-medium">Paid at</th>
                  <th className="px-4 py-2.5 font-medium">Customer</th>
                  <th className="px-4 py-2.5 font-medium">Rental</th>
                  <th className="px-4 py-2.5 font-medium">Method &amp; purpose</th>
                  <th className="px-4 py-2.5 text-end font-medium">Amount</th>
                  <th className="px-4 py-2.5 text-end font-medium">Voucher</th>
                </tr>
              </thead>
              <tbody className="divide-line divide-y">
                {(receiptsQuery.data?.rows ?? []).map((row) => (
                  <tr key={row.id} className="hover:bg-surface-muted/40">
                    <td className="px-4 py-3 font-medium">
                      <span className="identifier text-ink">
                        {row.receipt_number || `RCP-${row.id.slice(0, 6).toUpperCase()}`}
                      </span>
                      {row.reference ? (
                        <p className="text-ink-subtle text-xs font-normal">{row.reference}</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {formatDateTime(new Date(row.paid_at), {
                        locale: organization.locale,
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
                      {row.customer_name_ar ? (
                        <p dir="rtl" className="text-ink-subtle text-xs">
                          {row.customer_name_ar}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      {row.rental_id && row.rental_reference ? (
                        <Link
                          to={rentalDetailPath(row.rental_id)}
                          className="text-brand-700 font-medium hover:underline"
                        >
                          {row.rental_reference}
                        </Link>
                      ) : (
                        <span className="text-ink-subtle text-xs">Standalone</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>{METHOD_LABEL[row.method]}</span>
                        <Badge tone={row.purpose === 'deposit' ? 'info' : 'neutral'}>
                          {row.purpose === 'deposit' ? 'Deposit' : 'Rental'}
                        </Badge>
                      </div>
                    </td>
                    <td className="numeric px-4 py-3 text-end font-semibold whitespace-nowrap">
                      {formatMoney(row.amount_minor, row.currency, { locale: organization.locale })}
                    </td>
                    <td className="px-4 py-3 text-end whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label="Download receipt PDF"
                          isLoading={busyReceiptId === row.id}
                          onClick={() => void handlePdf(row, 'download')}
                          title="Download receipt PDF"
                        >
                          <Download className="size-3.5" aria-hidden="true" />
                          PDF
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label="Print receipt PDF"
                          onClick={() => void handlePdf(row, 'print')}
                          title="Open printable receipt"
                        >
                          <Printer className="size-3.5" aria-hidden="true" />
                        </Button>
                        {canVoid ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label="Void receipt"
                            onClick={() => setVoidTarget(row)}
                            title="Void receipt"
                          >
                            <Ban className="size-3.5" aria-hidden="true" />
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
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
        title="Void this receipt?"
        description="Voided receipts stay on the audit trail and are excluded from rental balances."
        confirmLabel="Void receipt"
        tone="danger"
        isPending={voidPayment.isPending}
        onConfirm={async () => {
          if (!voidTarget) return
          try {
            await voidPayment.mutateAsync({
              paymentId: voidTarget.id,
              reason: voidReason.trim() || null,
            })
            toast.success('Receipt voided')
            setVoidTarget(null)
            setVoidReason('')
          } catch (error) {
            toast.error('Could not void receipt', toErrorMessage(error))
          }
        }}
      >
        <Field label="Reason (optional)">
          <Input
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
            placeholder="Entered twice / wrong amount…"
          />
        </Field>
      </ConfirmDialog>
    </div>
  )
}
