import { useQueryClient } from '@tanstack/react-query'
import {
  CheckCircle2,
  Eye,
  FileText,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Send,
  Trash2,
  Wallet,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'

import { customerDetailPath, invoiceEditPath, paths, rentalDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  CardBody,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  ListPagination,
  ListToolbar,
  PageHeader,
  Select,
  SkeletonTable,
  useToast,
} from '@/components/ui'
import { useCustomerList } from '@/features/customers/queries'
import { KpiStrip } from '@/features/finance/components/KpiStrip'
import {
  reconcileInvoiceWithRental,
  sumByCurrency,
  unappliedCreditsByRentalMap,
} from '@/features/finance/domain'
import {
  INVOICE_STATUS_LABELS,
  INVOICE_STATUS_TONES,
  INVOICE_TYPE_LABELS,
} from '@/features/finance/invoices'
import {
  useDeleteInvoice,
  useInvoices,
  useInvoicesPage,
  useUpdateInvoice,
} from '@/features/finance/queries'
import { fetchRental, removeCharge } from '@/features/rentals/api'
import { PaymentDialog } from '@/features/rentals/components/PaymentDialog'
import { invalidateRentals, useRentalList } from '@/features/rentals/queries'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { formatDate, parseIsoDate } from '@/lib/datetime/format'
import { formatMoney } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type {
  InvoiceDocumentType,
  InvoiceRecord,
  InvoiceStatus,
  RentalBoardEntry,
} from '@/types/database'

function InvoicePreviewDialog({
  invoice,
  customerName,
  rentalRef,
  onClose,
}: {
  invoice: InvoiceRecord | null
  customerName: string
  rentalRef: string | null
  onClose: () => void
}) {
  const organization = useOrganization()
  if (!invoice) return null

  return (
    <Dialog open={true} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title={`${INVOICE_TYPE_LABELS[invoice.document_type]} ${invoice.invoice_number}`}
        description={organization.name}
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
            <Button variant="primary" onClick={() => window.print()}>
              <Printer className="size-4" aria-hidden="true" />
              Print / Save PDF
            </Button>
          </>
        }
      >
        <div className="space-y-4 text-sm">
          <div className="border-line flex items-start justify-between border-b pb-3">
            <div>
              <p className="text-ink-subtle text-xs">Billed to</p>
              <p className="text-ink font-semibold">{customerName}</p>
              {rentalRef ? <p className="text-ink-subtle text-xs">Contract {rentalRef}</p> : null}
            </div>
            <div className="text-end text-xs">
              <Badge tone={INVOICE_STATUS_TONES[invoice.status]}>
                {INVOICE_STATUS_LABELS[invoice.status]}
              </Badge>
              <p className="text-ink-subtle mt-1">
                Issued{' '}
                {formatDate(
                  parseIsoDate(invoice.issued_on, organization.time_zone) ??
                    new Date(invoice.issued_on),
                  {
                    locale: organization.locale,
                    timeZone: organization.time_zone,
                  },
                )}
              </p>
              {invoice.due_on ? (
                <p className="text-ink-subtle">
                  Due{' '}
                  {formatDate(
                    parseIsoDate(invoice.due_on, organization.time_zone) ??
                      new Date(invoice.due_on),
                    {
                      locale: organization.locale,
                      timeZone: organization.time_zone,
                    },
                  )}
                </p>
              ) : null}
            </div>
          </div>

          <div className="border-line rounded-lg border p-3">
            <p className="text-ink-subtle text-xs">Description</p>
            <p className="text-ink mt-1">{invoice.line_summary}</p>
          </div>

          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-ink-subtle">Subtotal</span>
              <span className="numeric font-medium">
                {formatMoney(invoice.subtotal_minor, invoice.currency, {
                  locale: organization.locale,
                })}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-subtle">
                {invoice.tax_label || 'Tax'} ({(invoice.tax_rate_bps / 100).toFixed(2)}%)
              </span>
              <span className="numeric font-medium">
                {formatMoney(invoice.tax_minor, invoice.currency, {
                  locale: organization.locale,
                })}
              </span>
            </div>
            <div className="border-line flex justify-between border-t pt-2 text-sm font-semibold">
              <span>Total</span>
              <span className="numeric">
                {formatMoney(invoice.total_minor, invoice.currency, {
                  locale: organization.locale,
                })}
              </span>
            </div>
          </div>

          {invoice.notes ? (
            <p className="text-ink-subtle border-line border-t pt-3 text-xs">{invoice.notes}</p>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function InvoicesPage() {
  const organization = useOrganization()
  const navigate = useNavigate()
  const toast = useToast()
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const canCreate = usePermission('invoices.create')
  const canUpdate = usePermission('invoices.update')
  const canDelete = usePermission('invoices.delete')
  const canCollectPayment = usePermission('payments.create')
  const canUpdateRental = usePermission('rentals.update')

  const initialRentalId = searchParams.get('rentalId') ?? ''
  const initialCustomerId = searchParams.get('customerId') ?? ''
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<'' | InvoiceDocumentType>('')
  const [statusFilter, setStatusFilter] = useState<'' | InvoiceStatus>('')
  const [previewing, setPreviewing] = useState<InvoiceRecord | null>(null)
  const [deleting, setDeleting] = useState<InvoiceRecord | null>(null)
  const [collectRental, setCollectRental] = useState<RentalBoardEntry | null>(null)
  const [syncingId, setSyncingId] = useState<string | null>(null)

  const page = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1)
  const setPage = (nextPage: number) => {
    const next = new URLSearchParams(searchParams)
    if (nextPage <= 1) next.delete('page')
    else next.set('page', String(nextPage))
    setSearchParams(next)
  }

  const newInvoiceQuery = new URLSearchParams()
  if (initialRentalId) newInvoiceQuery.set('rentalId', initialRentalId)
  if (initialCustomerId) newInvoiceQuery.set('customerId', initialCustomerId)
  const newInvoiceHref = newInvoiceQuery.toString()
    ? `${paths.invoiceNew}?${newInvoiceQuery.toString()}`
    : paths.invoiceNew

  const redirectToNew = searchParams.get('new') === '1' && canCreate

  const invoicesQuery = useInvoices()
  const pagedQuery = useInvoicesPage({
    search,
    documentType: typeFilter,
    status: statusFilter,
    page,
  })
  const rentalsQuery = useRentalList({ status: 'all', pageSize: 100, sort: 'starting_desc' })
  const customersQuery = useCustomerList({ pageSize: 100, sort: 'name' })
  const updateInvoice = useUpdateInvoice()
  const deleteInvoice = useDeleteInvoice()

  const invoices = useMemo(() => invoicesQuery.data ?? [], [invoicesQuery.data])
  const rows = pagedQuery.data?.rows ?? []
  const total = pagedQuery.data?.total ?? 0
  const pageCount = pagedQuery.data?.pageCount ?? 1
  const pageSize = pagedQuery.data?.pageSize ?? 25
  const serialStart = (page - 1) * pageSize + 1
  const rentals = useMemo(() => rentalsQuery.data?.rows ?? [], [rentalsQuery.data])
  const customers = useMemo(() => customersQuery.data?.rows ?? [], [customersQuery.data])

  const activeFilterCount = (typeFilter ? 1 : 0) + (statusFilter ? 1 : 0)
  const clearAllFilters = () => {
    setTypeFilter('')
    setStatusFilter('')
    if (page !== 1) setPage(1)
  }

  const customerMap = useMemo(() => new Map(customers.map((c) => [c.customer_id, c])), [customers])
  const rentalMap = useMemo(() => new Map(rentals.map((r) => [r.id, r])), [rentals])

  const formatMultiCurrency = (map: ReadonlyMap<string, number>) => {
    if (map.size === 0) {
      return formatMoney(0, organization.default_currency, { locale: organization.locale })
    }
    return Array.from(map.entries())
      .map(([currency, amount]) => formatMoney(amount, currency, { locale: organization.locale }))
      .join(' · ')
  }

  const unappliedCreditsByRental = useMemo(() => unappliedCreditsByRentalMap(invoices), [invoices])

  const kpis = useMemo(() => {
    const activeTax = invoices.filter(
      (i) => i.document_type === 'tax_invoice' && i.status !== 'voided',
    )
    const credits = invoices.filter(
      (i) => i.document_type === 'credit_note' && i.status !== 'voided',
    )
    const reconciled = activeTax.map((inv) => {
      const rental = inv.rental_id ? rentalMap.get(inv.rental_id) : undefined
      const creditsMinor = inv.rental_id ? (unappliedCreditsByRental.get(inv.rental_id) ?? 0) : 0
      return {
        currency: inv.currency,
        inv,
        rec: reconcileInvoiceWithRental(inv, rental, creditsMinor),
      }
    })

    return {
      totalBilled: sumByCurrency(activeTax, (i) => i.total_minor),
      openReceivable: sumByCurrency(reconciled, (row) => row.rec.liveDueMinor),
      paidTotal: sumByCurrency(reconciled, (row) => row.rec.livePaidMinor),
      creditTotal: sumByCurrency(credits, (i) => i.total_minor),
      openCount: reconciled.filter((row) => row.rec.liveDueMinor > 0).length,
    }
  }, [invoices, rentalMap, unappliedCreditsByRental])

  const quickStatus = async (inv: InvoiceRecord, status: InvoiceStatus) => {
    try {
      await updateInvoice.mutateAsync({
        invoiceId: inv.id,
        input: {
          rentalId: inv.rental_id,
          customerId: inv.customer_id,
          documentType: inv.document_type,
          invoiceNumber: inv.invoice_number,
          status,
          currency: inv.currency,
          issuedOn: inv.issued_on,
          dueOn: inv.due_on,
          subtotalMinor: inv.subtotal_minor,
          taxRateBps: inv.tax_rate_bps,
          taxMinor: inv.tax_minor,
          totalMinor: inv.total_minor,
          taxLabel: inv.tax_label,
          lineSummary: inv.line_summary,
          notes: inv.notes,
        },
      })
      toast.success(
        'Document updated',
        `${inv.invoice_number} marked ${INVOICE_STATUS_LABELS[status].toLowerCase()}.`,
      )
    } catch (cause) {
      toast.error('Could not update status', toErrorMessage(cause))
    }
  }

  const handleDelete = async () => {
    if (!deleting) return
    try {
      if (deleting.rental_line_item_id && canUpdateRental) {
        await removeCharge(deleting.rental_line_item_id).catch(() => {})
      }
      await deleteInvoice.mutateAsync(deleting.id)
      if (deleting.rental_line_item_id) {
        await invalidateRentals(queryClient, organization.id)
      }
      toast.success('Document deleted', deleting.invoice_number)
      setDeleting(null)
    } catch (cause) {
      toast.error('Could not delete document', toErrorMessage(cause))
    }
  }

  const syncFromContract = async (inv: InvoiceRecord) => {
    if (!inv.rental_id) return
    setSyncingId(inv.id)
    try {
      const fullRental = await fetchRental(inv.rental_id)
      const nextStatus: InvoiceStatus =
        inv.status === 'issued' && fullRental.balance_due_minor <= 0 && fullRental.total_minor > 0
          ? 'paid'
          : inv.status
      await updateInvoice.mutateAsync({
        invoiceId: inv.id,
        input: {
          subtotalMinor:
            fullRental.subtotal_minor + fullRental.extras_minor - fullRental.discount_minor,
          taxRateBps: fullRental.tax_rate_bps,
          taxMinor: fullRental.tax_minor,
          totalMinor: fullRental.total_minor,
          taxLabel: fullRental.tax_label,
          status: nextStatus,
        },
      })
      toast.success(
        'Synced with contract',
        `${inv.invoice_number} updated to ${formatMoney(fullRental.total_minor, fullRental.currency, { locale: organization.locale })}.`,
      )
    } catch (cause) {
      toast.error('Could not sync invoice', toErrorMessage(cause))
    } finally {
      setSyncingId(null)
    }
  }

  if (redirectToNew) {
    return <Navigate to={newInvoiceHref} replace />
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Invoices & credit notes"
        description="Issue numbered tax invoices and credit notes with tax breakdown and printable customer summaries."
        actions={
          canCreate ? (
            <ButtonLink variant="primary" size="sm" leadingIcon={<Plus />} to={newInvoiceHref}>
              New invoice
            </ButtonLink>
          ) : undefined
        }
      />

      <KpiStrip
        isLoading={invoicesQuery.isLoading}
        items={[
          {
            label: 'Total invoiced',
            value: formatMultiCurrency(kpis.totalBilled),
            hint: 'Active tax invoices (incl. tax)',
            icon: FileText,
            tone: 'brand',
          },
          {
            label: 'Awaiting payment',
            value: formatMultiCurrency(kpis.openReceivable),
            hint: `${kpis.openCount} issued invoices open`,
            icon: Send,
            tone: kpis.openCount > 0 ? 'caution' : 'default',
          },
          {
            label: 'Paid invoices',
            value: formatMultiCurrency(kpis.paidTotal),
            hint: 'Settled invoice volume',
            icon: CheckCircle2,
            tone: 'positive',
          },
          {
            label: 'Credit notes',
            value: formatMultiCurrency(kpis.creditTotal),
            hint: 'Refunds & adjustments issued',
            icon: FileText,
          },
        ]}
      />

      <ListToolbar
        search={search}
        onSearchChange={(value) => {
          setSearch(value)
          if (page !== 1) setPage(1)
        }}
        searchPlaceholder="Search invoice #, customer, contract #, or description..."
        searchAriaLabel="Search invoices and credit notes"
        activeFilterCount={activeFilterCount}
        onClearAll={clearAllFilters}
        filterGridClassName="lg:grid-cols-2"
      >
        <Field label="Document type">
          <Select
            aria-label="Filter by document type"
            value={typeFilter}
            options={[
              { value: '', label: 'All types' },
              { value: 'tax_invoice', label: 'Tax invoices' },
              { value: 'credit_note', label: 'Credit notes' },
            ]}
            onChange={(e) => {
              setTypeFilter(e.target.value as '' | InvoiceDocumentType)
              if (page !== 1) setPage(1)
            }}
          />
        </Field>
        <Field label="Status">
          <Select
            aria-label="Filter by invoice status"
            value={statusFilter}
            options={[
              { value: '', label: 'All statuses' },
              { value: 'draft', label: 'Draft' },
              { value: 'issued', label: 'Issued' },
              { value: 'paid', label: 'Paid' },
              { value: 'voided', label: 'Voided' },
            ]}
            onChange={(e) => {
              setStatusFilter(e.target.value as '' | InvoiceStatus)
              if (page !== 1) setPage(1)
            }}
          />
        </Field>
      </ListToolbar>

      {pagedQuery.isPending ? (
        <SkeletonTable rows={5} columns={7} />
      ) : pagedQuery.isError ? (
        <Card>
          <CardBody>
            <ErrorState
              error={pagedQuery.error}
              title="Invoices could not be loaded"
              onRetry={() => void pagedQuery.refetch()}
            />
          </CardBody>
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={FileText}
              title={
                invoices.length === 0
                  ? 'No invoices or credit notes yet'
                  : 'No documents match these filters'
              }
              description={
                invoices.length === 0
                  ? 'Generate your first numbered tax invoice directly from a rental contract or customer.'
                  : 'Clear the search or status filter to view other documents.'
              }
              action={
                invoices.length === 0 && canCreate ? (
                  <ButtonLink variant="primary" size="sm" to={newInvoiceHref}>
                    Create first invoice
                  </ButtonLink>
                ) : undefined
              }
            />
          </CardBody>
        </Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[58rem] text-[0.8125rem]">
              <thead>
                <tr className="border-line text-ink-subtle text-2xs border-b tracking-wide uppercase">
                  <th scope="col" className="w-12 py-2.5 ps-4 pe-2 text-start font-medium">
                    #
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Document #
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Customer & contract
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Summary
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-end font-medium">
                    Total (incl. tax)
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-end font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-line divide-y">
                {rows.map((inv, index) => {
                  const customer = customerMap.get(inv.customer_id)
                  const rental = inv.rental_id ? rentalMap.get(inv.rental_id) : undefined
                  const rec = reconcileInvoiceWithRental(
                    inv,
                    rental,
                    inv.rental_id ? (unappliedCreditsByRental.get(inv.rental_id) ?? 0) : 0,
                  )
                  return (
                    <tr key={inv.id} className="hover:bg-surface-muted/50">
                      <td data-numeric="" className="text-ink-subtle py-2.5 ps-4 pe-2 tabular-nums">
                        {serialStart + index}
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="text-ink font-medium">{inv.invoice_number}</p>
                        <p className="text-ink-subtle text-xs">
                          {INVOICE_TYPE_LABELS[inv.document_type]} ·{' '}
                          {formatDate(
                            parseIsoDate(inv.issued_on, organization.time_zone) ??
                              new Date(inv.issued_on),
                            {
                              locale: organization.locale,
                              timeZone: organization.time_zone,
                            },
                          )}
                        </p>
                      </td>
                      <td className="px-4 py-2.5">
                        <Link
                          to={customerDetailPath(inv.customer_id)}
                          className="text-ink hover:text-brand-700 font-medium underline-offset-2 hover:underline"
                        >
                          {customer?.display_name ?? 'Customer'}
                        </Link>
                        {rental ? (
                          <p className="text-xs">
                            <Link
                              to={rentalDetailPath(rental.id)}
                              className="text-ink-subtle hover:underline"
                            >
                              {rental.reference}
                            </Link>
                          </p>
                        ) : null}
                      </td>
                      <td className="text-ink-muted max-w-[18rem] px-4 py-2.5">
                        <p className="truncate">{inv.line_summary}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          {rec.hasContractDrift ? (
                            <Badge tone="caution">
                              Contract {rec.contractDriftMinor > 0 ? '+' : ''}
                              {formatMoney(rec.contractDriftMinor, inv.currency, {
                                locale: organization.locale,
                              })}
                            </Badge>
                          ) : null}
                          {inv.document_type === 'credit_note' && inv.rental_line_item_id ? (
                            <Badge tone="info">Applied to contract</Badge>
                          ) : null}
                          {rec.paidMismatchOnContract && rental ? (
                            <Badge tone="caution">
                              Contract owes{' '}
                              {formatMoney(rental.balance_due_minor, rental.currency, {
                                locale: organization.locale,
                              })}
                            </Badge>
                          ) : null}
                        </div>
                      </td>
                      <td className="numeric px-4 py-2.5 text-end">
                        <p className="text-ink font-medium">
                          {formatMoney(inv.total_minor, inv.currency, {
                            locale: organization.locale,
                          })}
                        </p>
                        {inv.tax_minor > 0 ? (
                          <p className="text-ink-subtle text-2xs">
                            Tax{' '}
                            {formatMoney(inv.tax_minor, inv.currency, {
                              locale: organization.locale,
                            })}
                          </p>
                        ) : null}
                        {inv.document_type === 'tax_invoice' &&
                        inv.status !== 'draft' &&
                        inv.status !== 'voided' &&
                        rental ? (
                          <p className="text-ink-subtle text-2xs">
                            Paid{' '}
                            {formatMoney(rec.livePaidMinor, inv.currency, {
                              locale: organization.locale,
                            })}
                            {rec.liveDueMinor > 0
                              ? ` · Due ${formatMoney(rec.liveDueMinor, inv.currency, { locale: organization.locale })}`
                              : ' · Settled'}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge tone={INVOICE_STATUS_TONES[inv.status]}>
                          {INVOICE_STATUS_LABELS[inv.status]}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-end">
                        <div className="inline-flex items-center justify-end gap-1">
                          {canUpdate && rec.hasContractDrift ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              isLoading={syncingId === inv.id}
                              onClick={() => void syncFromContract(inv)}
                            >
                              <RefreshCw className="size-3.5" aria-hidden="true" />
                              Sync
                            </Button>
                          ) : null}
                          {canCollectPayment &&
                          rental &&
                          inv.document_type === 'tax_invoice' &&
                          inv.status !== 'voided' &&
                          rental.balance_due_minor > 0 ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setCollectRental(rental)}
                            >
                              <Wallet className="size-3.5" aria-hidden="true" />
                              Collect
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Preview ${inv.invoice_number}`}
                            onClick={() => setPreviewing(inv)}
                          >
                            <Eye className="size-3.5" aria-hidden="true" />
                          </Button>
                          {canUpdate && inv.status === 'draft' ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => void quickStatus(inv, 'issued')}
                            >
                              Issue
                            </Button>
                          ) : null}
                          {canUpdate && inv.status === 'issued' ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => void quickStatus(inv, 'paid')}
                            >
                              Mark paid
                            </Button>
                          ) : null}
                          {canUpdate ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Edit ${inv.invoice_number}`}
                              onClick={() => void navigate(invoiceEditPath(inv.id))}
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                            </Button>
                          ) : null}
                          {canDelete ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Delete ${inv.invoice_number}`}
                              onClick={() => setDeleting(inv)}
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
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
          <ListPagination
            page={page}
            pageCount={pageCount}
            total={total}
            noun="document"
            onPageChange={setPage}
          />
        </Card>
      )}

      <InvoicePreviewDialog
        invoice={previewing}
        customerName={
          previewing ? (customerMap.get(previewing.customer_id)?.display_name ?? 'Customer') : ''
        }
        rentalRef={
          previewing && previewing.rental_id
            ? (rentalMap.get(previewing.rental_id)?.reference ?? null)
            : null
        }
        onClose={() => setPreviewing(null)}
      />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete invoice or credit note"
        description={
          deleting
            ? `Permanently delete ${deleting.invoice_number}? Consider marking it Voided instead if it was already sent to a customer.`
            : ''
        }
        confirmLabel="Delete document"
        tone="danger"
        isPending={deleteInvoice.isPending}
        onConfirm={() => void handleDelete()}
      />

      {collectRental ? (
        <PaymentDialog
          key={`${collectRental.id}-invoice-charge`}
          open
          onOpenChange={(open) => !open && setCollectRental(null)}
          rentalId={collectRental.id}
          currency={collectRental.currency}
          locale={organization.locale}
          timeZone={organization.time_zone}
          balanceDueMinor={collectRental.balance_due_minor}
          depositHeldMinor={collectRental.deposit_held_minor}
          depositAgreedMinor={collectRental.deposit_minor}
          intent="charge"
        />
      ) : null}
    </div>
  )
}
