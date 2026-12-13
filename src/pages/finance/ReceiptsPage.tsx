import { Ban, Download, Plus, Printer, Receipt } from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { customerDetailPath, rentalDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  ListPagination,
  ListToolbar,
  PageHeader,
  Select,
  SkeletonTable,
  Textarea,
  useToast,
} from '@/components/ui'
import { useCustomerList } from '@/features/customers/queries'
import {
  downloadPaymentReceiptPdf,
  openPaymentReceiptPdfForPrint,
} from '@/features/finance/receipt-pdf'
import type { PaymentReceiptPdfData } from '@/features/finance/receipt-document'
import {
  type ReceiptListRow,
  useCreatePaymentReceipt,
  useReceiptsPage,
} from '@/features/finance/receipts'
import { useRentalList, useVoidPayment } from '@/features/rentals/queries'
import { PAYMENT_METHOD_OPTIONS } from '@/features/rentals/schemas'
import { useOrganizationLogo } from '@/features/workspace/useOrganizationLogo'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatDateTime } from '@/lib/datetime/format'
import { fromDateTimeLocalValue, toDateTimeLocalValue } from '@/lib/datetime/timezone'
import {
  formatCurrencyZeroPlaceholder,
  formatMoney,
  minorToDecimalString,
  parseMoneyToMinor,
} from '@/lib/money/money'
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
  const [createOpen, setCreateOpen] = useState(false)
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
            <Button variant="primary" leadingIcon={<Plus />} onClick={() => setCreateOpen(true)}>
              {t('workspace.pages.createReceiptBtn')}
            </Button>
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
              <Button variant="primary" leadingIcon={<Plus />} onClick={() => setCreateOpen(true)}>
                Create first receipt
              </Button>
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

      {createOpen ? <CreateReceiptDialog onClose={() => setCreateOpen(false)} /> : null}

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

function CreateReceiptDialog({ onClose }: { onClose: () => void }) {
  const organization = useOrganization()
  const toast = useToast()
  const createReceipt = useCreatePaymentReceipt()

  const customersQuery = useCustomerList({ page: 1, pageSize: 200, includeArchived: false })
  const rentalsQuery = useRentalList({ page: 1, pageSize: 200 })

  const customers = useMemo(() => customersQuery.data?.rows ?? [], [customersQuery.data])
  const allRentals = useMemo(() => rentalsQuery.data?.rows ?? [], [rentalsQuery.data])

  const [customerId, setCustomerId] = useState('')
  const [rentalId, setRentalId] = useState('')
  const [purpose, setPurpose] = useState<PaymentPurpose>('rental_charge')
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [amountInput, setAmountInput] = useState('')
  const [paidAtLocal, setPaidAtLocal] = useState(() =>
    toDateTimeLocalValue(new Date(), organization.time_zone),
  )
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  const customerRentals = useMemo(
    () =>
      customerId
        ? allRentals.filter((r) => r.customer_id === customerId && r.status !== 'cancelled')
        : allRentals.filter((r) => r.status !== 'cancelled'),
    [allRentals, customerId],
  )

  const currency = organization.default_currency

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!customerId) {
      setError('Select the customer.')
      return
    }
    const minor = parseMoneyToMinor(amountInput, currency)
    if (minor === null || minor <= 0) {
      setError('Enter an amount greater than zero.')
      return
    }
    const parsedPaid = fromDateTimeLocalValue(paidAtLocal, organization.time_zone)
    if (!parsedPaid) {
      setError('Enter a valid receipt date and time.')
      return
    }

    try {
      const created = await createReceipt.mutateAsync({
        customerId,
        rentalId: rentalId || null,
        purpose,
        method,
        amountMinor: minor,
        currency,
        paidAt: parsedPaid.toISOString(),
        reference: reference.trim() || null,
        notes: notes.trim() || null,
      })
      toast.success(
        `Receipt ${created.receipt_number || ''} created`.trim(),
        `${formatMoney(created.amount_minor, created.currency, { locale: organization.locale })} recorded.`,
      )
      onClose()
    } catch (err) {
      setError(toErrorMessage(err))
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        size="md"
        title="Create payment receipt"
        description="Record an inbound customer payment or security deposit and generate a sequential receipt number."
        footer={
          <>
            <Button variant="ghost" onClick={onClose} disabled={createReceipt.isPending}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="create-receipt-form"
              variant="primary"
              isLoading={createReceipt.isPending}
            >
              Save receipt
            </Button>
          </>
        }
      >
        <form id="create-receipt-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {error ? <Alert tone="critical">{error}</Alert> : null}

          <Field label="Customer" required>
            <Select
              value={customerId}
              onChange={(e) => {
                setCustomerId(e.target.value)
                setRentalId('')
              }}
              options={[
                { value: '', label: 'Select customer…' },
                ...customers.map((c) => ({
                  value: c.customer_id,
                  label: c.name_ar ? `${c.display_name} (${c.name_ar})` : c.display_name,
                })),
              ]}
            />
          </Field>

          <Field
            label="Rental contract (optional)"
            hint="Leave standalone or link to reduce an open balance."
          >
            <Select
              value={rentalId}
              onChange={(e) => {
                const nextRentalId = e.target.value
                setRentalId(nextRentalId)
                const match = allRentals.find((r) => r.id === nextRentalId)
                if (match && !customerId) {
                  setCustomerId(match.customer_id)
                }
                if (match && match.balance_due_minor > 0 && amountInput.trim() === '') {
                  setAmountInput(minorToDecimalString(match.balance_due_minor, currency))
                }
              }}
              options={[
                { value: '', label: 'Standalone customer receipt (no rental)' },
                ...customerRentals.map((r) => ({
                  value: r.id,
                  label: `${r.reference} · ${r.vehicle_plate}${
                    r.balance_due_minor > 0
                      ? ` (due ${formatMoney(r.balance_due_minor, r.currency, { locale: organization.locale })})`
                      : ''
                  }`,
                })),
              ]}
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={`Amount (${currency})`} required>
              <Input
                inputMode="decimal"
                placeholder={formatCurrencyZeroPlaceholder(currency)}
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
              />
            </Field>
            <Field label="Method" required>
              <Select
                value={method}
                onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                options={PAYMENT_METHOD_OPTIONS}
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Purpose">
              <Select
                value={purpose}
                onChange={(e) => setPurpose(e.target.value as PaymentPurpose)}
                options={[
                  { value: 'rental_charge', label: 'Rental charge' },
                  { value: 'deposit', label: 'Security deposit' },
                ]}
              />
            </Field>
            <Field label="Received date & time" required>
              <Input
                type="datetime-local"
                value={paidAtLocal}
                onChange={(e) => setPaidAtLocal(e.target.value)}
              />
            </Field>
          </div>

          <Field label="Reference / transaction #">
            <Input
              maxLength={80}
              placeholder="Card auth, bank ref, cheque #…"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
          </Field>

          <Field label="Notes">
            <Textarea
              rows={2}
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  )
}
