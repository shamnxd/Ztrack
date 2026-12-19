import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CheckCircle2,
  Download,
  Eye,
  FileText,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Share2,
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  ListPagination,
  ListToolbar,
  PageHeader,
  PdfShareDialog,
  type PdfShareTarget,
  Select,
  SkeletonTable,
  useToast,
} from '@/components/ui'
import { useCustomerList } from '@/features/customers/queries'
import { InvoicePreviewDialog } from '@/features/finance/components/InvoicePreviewDialog'
import { KpiStrip } from '@/features/finance/components/KpiStrip'
import {
  reconcileInvoiceWithRental,
  sumByCurrency,
  unappliedCreditsByRentalMap,
} from '@/features/finance/domain'
import { buildInvoicePdfData } from '@/features/finance/invoice-data'
import { downloadInvoicePdf, shareInvoicePdf } from '@/features/finance/invoice-pdf'
import { resolveInvoiceTemplatePrefs } from '@/features/finance/invoice-presets'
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
import {
  fetchRental,
  fetchRentalBoardEntriesByIds,
  fetchRentalLineItems,
  removeCharge,
} from '@/features/rentals/api'
import { PaymentDialog } from '@/features/rentals/components/PaymentDialog'
import { invalidateRentals, useRentalList } from '@/features/rentals/queries'
import { useOrganizationBrandingMedia } from '@/features/workspace/useOrganizationLogo'
import { useOrganizationSettings } from '@/features/workspace/useOrganizationSettings'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { formatDate, parseIsoDate } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import { computeTaxBreakdown } from '@/lib/money/tax'
import { toErrorMessage } from '@/lib/supabase/errors'
import type {
  InvoiceDocumentType,
  InvoiceRecord,
  InvoiceStatus,
  RentalBoardEntry,
} from '@/types/database'

export function InvoicesPage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const locale = activeLocale || organization.locale
  const { data: settings } = useOrganizationSettings()
  const { logoUrl, signatureUrl, sealUrl } = useOrganizationBrandingMedia(organization)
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
  const [downloadingId, setDownloadingId] = useState<string | null>(null)
  const [sharingId, setSharingId] = useState<string | null>(null)
  const [shareTarget, setShareTarget] = useState<PdfShareTarget | null>(null)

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
  const baseRentalMap = useMemo(() => new Map(rentals.map((r) => [r.id, r])), [rentals])
  const missingRentalIds = useMemo(() => {
    if (!rentalsQuery.isSuccess) return [] as string[]
    const ids = new Set<string>()
    for (const inv of invoices) {
      if (inv.rental_id && !baseRentalMap.has(inv.rental_id)) ids.add(inv.rental_id)
    }
    return [...ids]
  }, [invoices, baseRentalMap, rentalsQuery.isSuccess])

  const extraRentalsQuery = useQuery({
    queryKey: ['invoices-missing-rentals', organization.id, missingRentalIds],
    queryFn: () => fetchRentalBoardEntriesByIds(missingRentalIds),
    enabled: missingRentalIds.length > 0,
  })

  const rentalMap = useMemo(() => {
    const map = new Map(baseRentalMap)
    for (const row of extraRentalsQuery.data ?? []) {
      map.set(row.id, row)
    }
    return map
  }, [baseRentalMap, extraRentalsQuery.data])

  const formatMultiCurrency = (map: ReadonlyMap<string, number>) => {
    if (map.size === 0) {
      return formatMoney(0, organization.default_currency, { locale })
    }
    return Array.from(map.entries())
      .map(([currency, amount]) => formatMoney(amount, currency, { locale }))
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
        t('workspace.extra.financePagesDeep.docUpdatedToast'),
        t('workspace.extra.financePagesDeep.docMarkedStatusDesc', {
          number: inv.invoice_number,
          status: INVOICE_STATUS_LABELS[status].toLowerCase(),
        }),
      )
    } catch (cause) {
      toast.error(
        t('workspace.extra.financePagesDeep.couldNotUpdateStatusToast'),
        toErrorMessage(cause),
      )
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
      toast.success(t('workspace.extra.financePagesDeep.docDeletedToast'), deleting.invoice_number)
      setDeleting(null)
    } catch (cause) {
      toast.error(
        t('workspace.extra.financePagesDeep.couldNotDeleteDocToast'),
        toErrorMessage(cause),
      )
    }
  }

  const syncFromContract = async (inv: InvoiceRecord) => {
    if (!inv.rental_id) return
    setSyncingId(inv.id)
    try {
      const [fullRental, lineItems] = await Promise.all([
        fetchRental(inv.rental_id),
        fetchRentalLineItems(inv.rental_id).catch(() => []),
      ])
      const nextStatus: InvoiceStatus =
        inv.status === 'issued' && fullRental.balance_due_minor <= 0 && fullRental.total_minor > 0
          ? 'paid'
          : inv.status
      const mappedLineItems =
        lineItems.length > 0
          ? lineItems.map((item) => ({
              description: item.description,
              sacCode: inv.sac_code ?? null,
              quantity: item.quantity,
              unitAmountMinor: item.unit_amount_minor,
              amountMinor: item.amount_minor,
              taxable: item.is_taxable,
            }))
          : undefined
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
          ...(mappedLineItems ? { lineItems: mappedLineItems } : {}),
        },
      })
      toast.success(
        t('workspace.extra.financePagesDeep.syncedWithContractToast'),
        t('workspace.extra.financePagesDeep.invoiceUpdatedToDesc', {
          number: inv.invoice_number,
          amount: formatMoney(fullRental.total_minor, fullRental.currency, { locale }),
        }),
      )
    } catch (cause) {
      toast.error(
        t('workspace.extra.financePagesDeep.couldNotSyncInvoiceToast'),
        toErrorMessage(cause),
      )
    } finally {
      setSyncingId(null)
    }
  }

  const prepareInvoicePdfData = async (inv: InvoiceRecord) => {
    const customer = customerMap.get(inv.customer_id) ?? null
    const rental = inv.rental_id ? (rentalMap.get(inv.rental_id) ?? null) : null
    const unappliedCredits = inv.rental_id ? (unappliedCreditsByRental.get(inv.rental_id) ?? 0) : 0
    const rec = reconcileInvoiceWithRental(inv, rental ?? undefined, unappliedCredits)
    const rentalLineItems =
      inv.document_type === 'tax_invoice' && inv.rental_id
        ? await fetchRentalLineItems(inv.rental_id).catch(() => [])
        : []
    const templatePrefs = resolveInvoiceTemplatePrefs(settings, organization.id)
    return buildInvoicePdfData({
      invoice: inv,
      organization,
      customer,
      customerNameFallback:
        customer?.display_name ?? t('workspace.extra.financePagesDeep.customerFallbackName'),
      rental,
      rentalLineItems,
      livePaidMinor:
        inv.document_type === 'tax_invoice' && inv.status !== 'draft' && inv.status !== 'voided'
          ? rec.livePaidMinor
          : null,
      liveDueMinor:
        inv.document_type === 'tax_invoice' && inv.status !== 'draft' && inv.status !== 'voided'
          ? rec.liveDueMinor
          : null,
      templatePrefs,
      logoUrl: logoUrl ?? null,
      signatureUrl,
      sealUrl,
    })
  }

  const handleDownloadPdf = async (inv: InvoiceRecord) => {
    setDownloadingId(inv.id)
    try {
      const data = await prepareInvoicePdfData(inv)
      await downloadInvoicePdf(data)
    } catch (cause) {
      toast.error(
        t('workspace.extra.financePagesDeep.couldNotDownloadPdfToast'),
        toErrorMessage(cause),
      )
    } finally {
      setDownloadingId(null)
    }
  }

  const handleShareInvoice = async (inv: InvoiceRecord) => {
    setSharingId(inv.id)
    try {
      const data = await prepareInvoicePdfData(inv)
      const fallbackTarget = await shareInvoicePdf(data, {
        amountLabel: formatMoney(inv.total_minor, inv.currency, { locale }),
        documentLabel: INVOICE_TYPE_LABELS[inv.document_type],
        onView: () => setPreviewing(inv),
      })
      if (fallbackTarget) {
        setShareTarget(fallbackTarget)
      }
    } catch (cause) {
      toast.error(
        t('workspace.extra.financePagesDeep.couldNotDownloadPdfToast'),
        toErrorMessage(cause),
      )
    } finally {
      setSharingId(null)
    }
  }

  const previewRental = previewing?.rental_id ? (rentalMap.get(previewing.rental_id) ?? null) : null
  const previewRec = previewing
    ? reconcileInvoiceWithRental(
        previewing,
        previewRental ?? undefined,
        previewing.rental_id ? (unappliedCreditsByRental.get(previewing.rental_id) ?? 0) : 0,
      )
    : null

  if (redirectToNew) {
    return <Navigate to={newInvoiceHref} replace />
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('workspace.pages.invoicesTitle')}
        description={t('workspace.pages.invoicesDesc')}
        actions={
          canCreate ? (
            <ButtonLink variant="primary" size="sm" leadingIcon={<Plus />} to={newInvoiceHref}>
              {t('workspace.extra.financeUi.newInvoice')}
            </ButtonLink>
          ) : undefined
        }
      />

      {invoicesQuery.isLoading || invoices.length > 0 ? (
        <KpiStrip
          isLoading={invoicesQuery.isLoading}
          items={[
            {
              label: t('workspace.extra.financePagesDeep.totalInvoicedLabel'),
              value: formatMultiCurrency(kpis.totalBilled),
              hint: t('workspace.extra.financePagesDeep.activeTaxInvoicesHint'),
              icon: FileText,
              tone: 'brand',
            },
            {
              label: t('workspace.extra.financePagesDeep.awaitingPaymentLabel'),
              value: formatMultiCurrency(kpis.openReceivable),
              hint: t('workspace.extra.financePagesDeep.openCountHint', { count: kpis.openCount }),
              icon: Send,
              tone: kpis.openCount > 0 ? 'caution' : 'default',
            },
            {
              label: t('workspace.extra.financePagesDeep.paidInvoicesLabel'),
              value: formatMultiCurrency(kpis.paidTotal),
              hint: t('workspace.extra.financePagesDeep.settledVolumeHint'),
              icon: CheckCircle2,
              tone: 'positive',
            },
            {
              label: t('workspace.extra.financePagesDeep.creditNotesLabel'),
              value: formatMultiCurrency(kpis.creditTotal),
              hint: t('workspace.extra.financePagesDeep.refundsAdjustmentsHint'),
              icon: FileText,
            },
          ]}
        />
      ) : null}

      <ListToolbar
        search={search}
        onSearchChange={(value) => {
          setSearch(value)
          if (page !== 1) setPage(1)
        }}
        searchPlaceholder={t('workspace.extra.financePagesDeep.searchInvoicesPlaceholder')}
        searchAriaLabel={t('workspace.extra.financePagesDeep.searchInvoicesAria')}
        activeFilterCount={activeFilterCount}
        onClearAll={clearAllFilters}
        filterGridClassName="lg:grid-cols-2"
      >
        <Field label={t('workspace.extra.financeUi.documentType')}>
          <Select
            aria-label={t('workspace.extra.financeUi.documentType')}
            value={typeFilter}
            options={[
              { value: '', label: t('workspace.extra.financeUi.allDocuments') },
              { value: 'tax_invoice', label: t('workspace.extra.financeUi.taxInvoice') },
              { value: 'credit_note', label: t('workspace.extra.financeUi.creditNote') },
            ]}
            onChange={(e) => {
              setTypeFilter(e.target.value as '' | InvoiceDocumentType)
              if (page !== 1) setPage(1)
            }}
          />
        </Field>
        <Field label={t('workspace.extra.financeUi.statusFilter')}>
          <Select
            aria-label={t('workspace.extra.financeUi.statusFilter')}
            value={statusFilter}
            options={[
              { value: '', label: t('workspace.extra.financeUi.allStatuses') },
              { value: 'draft', label: t('workspace.ui.statusDraft') },
              { value: 'issued', label: t('workspace.ui.statusIssued') },
              { value: 'paid', label: t('workspace.ui.statusPaid') },
              { value: 'voided', label: t('workspace.ui.statusVoided') },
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
              title={t('workspace.extra.financeUi.invoicesLoadError')}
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
                  ? t('workspace.extra.financeUi.noInvoicesTitle')
                  : t('workspace.extra.financeUi.noMatchingDocumentsTitle')
              }
              description={
                invoices.length === 0
                  ? t('workspace.extra.financeUi.noInvoicesDesc')
                  : t('workspace.extra.financeUi.noMatchingDocumentsDesc')
              }
              action={
                invoices.length === 0 && canCreate ? (
                  <ButtonLink variant="primary" size="sm" to={newInvoiceHref}>
                    {t('workspace.extra.financeUi.createFirstInvoice')}
                  </ButtonLink>
                ) : undefined
              }
            />
          </CardBody>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-[0.8125rem]">
              <thead>
                <tr className="border-line text-ink-subtle border-b text-xs tracking-wide uppercase">
                  <th
                    scope="col"
                    className="w-10 py-2.5 ps-4 pe-2 text-start font-medium whitespace-nowrap"
                  >
                    {t('workspace.extra.financeUi.numberCol')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    {t('workspace.extra.financeUi.documentNumberCol')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    {t('workspace.extra.financeUi.customerAndContractCol')}
                  </th>
                  <th
                    scope="col"
                    className="hidden px-3 py-2.5 text-start font-medium 2xl:table-cell"
                  >
                    {t('workspace.extra.financeUi.summaryCol')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-end font-medium whitespace-nowrap">
                    {t('workspace.extra.financeUi.totalCol')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    {t('workspace.extra.financeUi.statusCol')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-end font-medium whitespace-nowrap">
                    <span className="sr-only">{t('workspace.extra.financeUi.actionsSrOnly')}</span>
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
                  const canCollect =
                    canCollectPayment &&
                    Boolean(rental) &&
                    inv.document_type === 'tax_invoice' &&
                    inv.status !== 'voided' &&
                    (rental?.balance_due_minor ?? 0) > 0
                  const canSync = canUpdate && rec.hasContractDrift

                  return (
                    <tr key={inv.id} className="hover:bg-surface-muted/50">
                      <td
                        data-numeric=""
                        className="text-ink-subtle py-2.5 ps-4 pe-2 whitespace-nowrap tabular-nums"
                      >
                        {serialStart + index}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <p className="identifier text-ink font-medium">{inv.invoice_number}</p>
                        <p className="text-ink-subtle text-xs">
                          {INVOICE_TYPE_LABELS[inv.document_type]} ·{' '}
                          {formatDate(
                            parseIsoDate(inv.issued_on, organization.time_zone) ??
                              new Date(inv.issued_on),
                            {
                              locale,
                              timeZone: organization.time_zone,
                            },
                          )}
                        </p>
                      </td>
                      <td className="max-w-[16rem] px-3 py-2.5">
                        <Link
                          to={customerDetailPath(inv.customer_id)}
                          className="text-ink hover:text-brand-700 block truncate font-medium underline-offset-2 hover:underline"
                        >
                          {customer?.display_name ??
                            t('workspace.extra.financePagesDeep.customerFallbackName')}
                        </Link>
                        {rental ? (
                          <p className="text-xs whitespace-nowrap">
                            <Link
                              to={rentalDetailPath(rental.id)}
                              className="identifier text-ink-subtle hover:underline"
                            >
                              {rental.reference}
                            </Link>
                          </p>
                        ) : null}
                        <p className="text-ink-muted mt-0.5 truncate text-xs 2xl:hidden">
                          {inv.line_summary}
                        </p>
                      </td>
                      <td className="text-ink-muted hidden max-w-[18rem] px-3 py-2.5 2xl:table-cell">
                        <p className="truncate">{inv.line_summary}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          {rec.hasContractDrift ? (
                            <Badge tone="caution">
                              {t('workspace.extra.financePagesDeep.contractDriftDelta', {
                                sign: rec.contractDriftMinor > 0 ? '+' : '',
                                amount: formatMoney(rec.contractDriftMinor, inv.currency, {
                                  locale,
                                }),
                              })}
                            </Badge>
                          ) : null}
                          {inv.document_type === 'credit_note' && inv.rental_line_item_id ? (
                            <Badge tone="info">
                              {t('workspace.extra.financeUi.appliedToContract')}
                            </Badge>
                          ) : null}
                          {rec.paidMismatchOnContract && rental ? (
                            <Badge tone="caution">
                              {t('workspace.extra.financeUi.contractOwes', {
                                amount: formatMoney(rental.balance_due_minor, rental.currency, {
                                  locale,
                                }),
                              })}
                            </Badge>
                          ) : null}
                        </div>
                      </td>
                      <td className="numeric px-3 py-2.5 text-end whitespace-nowrap">
                        <p className="text-ink font-medium">
                          {formatMoney(inv.total_minor, inv.currency, {
                            locale,
                          })}
                        </p>
                        {inv.tax_minor > 0 ? (
                          <p className="text-ink-subtle text-xs">
                            {computeTaxBreakdown({
                              taxMinor: inv.tax_minor,
                              taxRateBps: inv.tax_rate_bps,
                              taxLabel: inv.tax_label,
                              countryCode: organization.country_code,
                              gstMode: inv.gst_mode,
                            })
                              .map(
                                (line) =>
                                  `${line.label} ${formatMoney(line.amountMinor, inv.currency, {
                                    locale,
                                  })}`,
                              )
                              .join(' · ')}
                          </p>
                        ) : null}
                        {inv.document_type === 'tax_invoice' &&
                        inv.status !== 'draft' &&
                        inv.status !== 'voided' &&
                        rental ? (
                          <p className="text-ink-subtle text-xs">
                            {t('workspace.extra.financeUi.paidPrefix')}{' '}
                            {formatMoney(rec.livePaidMinor, inv.currency, {
                              locale,
                            })}
                            {rec.liveDueMinor > 0
                              ? ` · ${t('workspace.extra.receipts.dueSuffix', {
                                  amount: formatMoney(rec.liveDueMinor, inv.currency, { locale }),
                                })}`
                              : t('workspace.extra.financeUi.settledSuffix')}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <Badge tone={INVOICE_STATUS_TONES[inv.status]}>
                            {INVOICE_STATUS_LABELS[inv.status]}
                          </Badge>
                          {rec.hasContractDrift ? (
                            <Badge tone="caution" className="2xl:hidden">
                              {t('workspace.extra.financeUi.driftBadge')}
                            </Badge>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-end whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          {canCollect && rental ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setCollectRental(rental)}
                            >
                              <Wallet className="size-3.5" aria-hidden="true" />
                              {t('workspace.extra.financeUi.collect')}
                            </Button>
                          ) : canSync ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              isLoading={syncingId === inv.id}
                              onClick={() => void syncFromContract(inv)}
                            >
                              <RefreshCw className="size-3.5" aria-hidden="true" />
                              {t('workspace.extra.financeUi.sync')}
                            </Button>
                          ) : canUpdate && inv.status === 'draft' ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => void quickStatus(inv, 'issued')}
                            >
                              {t('workspace.extra.financeUi.issue')}
                            </Button>
                          ) : canUpdate &&
                            inv.status === 'issued' &&
                            inv.document_type === 'tax_invoice' &&
                            (!inv.rental_id || (rental && rental.balance_due_minor <= 0)) ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => void quickStatus(inv, 'paid')}
                            >
                              {t('workspace.extra.financeUi.markPaid')}
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={t('workspace.extra.financePagesDeep.previewNamedAria', {
                                number: inv.invoice_number,
                              })}
                              onClick={() => setPreviewing(inv)}
                            >
                              <Eye className="size-3.5" aria-hidden="true" />
                            </Button>
                          )}

                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={t('common.share')}
                            title={t('common.share')}
                            isLoading={sharingId === inv.id}
                            onClick={() => void handleShareInvoice(inv)}
                          >
                            <Share2 className="size-3.5" aria-hidden="true" />
                          </Button>

                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={t(
                                  'workspace.extra.financePagesDeep.moreActionsNamedAria',
                                  { number: inv.invoice_number },
                                )}
                                className="size-8 p-0"
                              >
                                <MoreHorizontal className="size-4" aria-hidden="true" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={() => setPreviewing(inv)}>
                                <Eye aria-hidden="true" />
                                {t('workspace.extra.financeUi.preview')}
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                disabled={sharingId === inv.id}
                                onSelect={() => void handleShareInvoice(inv)}
                              >
                                <Share2 aria-hidden="true" />
                                {t('common.share')}
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                disabled={downloadingId === inv.id}
                                onSelect={() => void handleDownloadPdf(inv)}
                              >
                                <Download aria-hidden="true" />
                                {t('workspace.extra.financePagesDeep.downloadPdfBtn')}
                              </DropdownMenuItem>
                              {canSync && canCollect ? (
                                <DropdownMenuItem onSelect={() => void syncFromContract(inv)}>
                                  <RefreshCw aria-hidden="true" />
                                  {t('workspace.extra.financeUi.syncWithContract')}
                                </DropdownMenuItem>
                              ) : null}
                              {canUpdate && inv.status === 'draft' && (canCollect || canSync) ? (
                                <DropdownMenuItem onSelect={() => void quickStatus(inv, 'issued')}>
                                  <Send aria-hidden="true" />
                                  {t('workspace.extra.financeUi.issueDocument')}
                                </DropdownMenuItem>
                              ) : null}
                              {canUpdate &&
                              inv.status === 'issued' &&
                              inv.document_type === 'tax_invoice' &&
                              (!inv.rental_id || (rental && rental.balance_due_minor <= 0)) &&
                              (canCollect || canSync) ? (
                                <DropdownMenuItem onSelect={() => void quickStatus(inv, 'paid')}>
                                  <CheckCircle2 aria-hidden="true" />
                                  {t('workspace.extra.financeUi.markPaid')}
                                </DropdownMenuItem>
                              ) : null}
                              {canUpdate ? (
                                <DropdownMenuItem
                                  onSelect={() => void navigate(invoiceEditPath(inv.id))}
                                >
                                  <Pencil aria-hidden="true" />
                                  {t('workspace.extra.financePagesDeep.editBtn')}
                                </DropdownMenuItem>
                              ) : null}
                              {canDelete ? (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    tone="critical"
                                    onSelect={() => setDeleting(inv)}
                                  >
                                    <Trash2 aria-hidden="true" />
                                    {t('workspace.extra.financePagesDeep.deleteBtn')}
                                  </DropdownMenuItem>
                                </>
                              ) : null}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <ul className="divide-line divide-y md:hidden">
            {rows.map((inv) => {
              const customer = customerMap.get(inv.customer_id)
              const rental = inv.rental_id ? rentalMap.get(inv.rental_id) : undefined
              const rec = reconcileInvoiceWithRental(
                inv,
                rental,
                inv.rental_id ? (unappliedCreditsByRental.get(inv.rental_id) ?? 0) : 0,
              )
              const canCollect =
                canCollectPayment &&
                Boolean(rental) &&
                inv.document_type === 'tax_invoice' &&
                inv.status !== 'voided' &&
                (rental?.balance_due_minor ?? 0) > 0
              const canSync = canUpdate && rec.hasContractDrift

              return (
                <li key={inv.id} className="space-y-2.5 px-4 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="identifier text-ink font-semibold whitespace-nowrap">
                        {inv.invoice_number}
                      </p>
                      <Link
                        to={customerDetailPath(inv.customer_id)}
                        className="text-ink mt-0.5 block truncate text-[0.875rem] font-medium hover:underline"
                      >
                        {customer?.display_name ??
                          t('workspace.extra.financePagesDeep.customerFallbackName')}
                      </Link>
                      {rental ? (
                        <Link
                          to={rentalDetailPath(rental.id)}
                          className="identifier text-ink-subtle mt-0.5 block text-xs hover:underline"
                        >
                          {rental.reference}
                        </Link>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span
                        data-numeric=""
                        className="text-ink text-[0.9375rem] font-semibold whitespace-nowrap"
                      >
                        {formatMoney(inv.total_minor, inv.currency, {
                          locale,
                        })}
                      </span>
                      <Badge tone={INVOICE_STATUS_TONES[inv.status]}>
                        {INVOICE_STATUS_LABELS[inv.status]}
                      </Badge>
                    </div>
                  </div>

                  <p className="text-ink-subtle text-xs">
                    {INVOICE_TYPE_LABELS[inv.document_type]} ·{' '}
                    {formatDate(
                      parseIsoDate(inv.issued_on, organization.time_zone) ??
                        new Date(inv.issued_on),
                      { locale, timeZone: organization.time_zone },
                    )}
                    {inv.line_summary ? ` · ${inv.line_summary}` : ''}
                  </p>

                  {inv.document_type === 'tax_invoice' &&
                  inv.status !== 'draft' &&
                  inv.status !== 'voided' &&
                  rental ? (
                    <p className="text-ink-muted text-xs">
                      {t('workspace.extra.financeUi.paidPrefix')}{' '}
                      {formatMoney(rec.livePaidMinor, inv.currency, {
                        locale,
                      })}
                      {rec.liveDueMinor > 0
                        ? ` · ${t('workspace.extra.receipts.dueSuffix', {
                            amount: formatMoney(rec.liveDueMinor, inv.currency, { locale }),
                          })}`
                        : t('workspace.extra.financeUi.settledSuffix')}
                    </p>
                  ) : null}

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <div>
                      {canCollect && rental ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setCollectRental(rental)}
                        >
                          <Wallet className="size-3.5" aria-hidden="true" />
                          {t('workspace.extra.financeUi.collect')}
                        </Button>
                      ) : canSync ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          isLoading={syncingId === inv.id}
                          onClick={() => void syncFromContract(inv)}
                        >
                          <RefreshCw className="size-3.5" aria-hidden="true" />
                          {t('workspace.extra.financeUi.sync')}
                        </Button>
                      ) : canUpdate && inv.status === 'draft' ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => void quickStatus(inv, 'issued')}
                        >
                          {t('workspace.extra.financeUi.issue')}
                        </Button>
                      ) : canUpdate &&
                        inv.status === 'issued' &&
                        inv.document_type === 'tax_invoice' &&
                        (!inv.rental_id || (rental && rental.balance_due_minor <= 0)) ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => void quickStatus(inv, 'paid')}
                        >
                          {t('workspace.extra.financeUi.markPaid')}
                        </Button>
                      ) : (
                        <Button size="sm" variant="secondary" onClick={() => setPreviewing(inv)}>
                          <Eye className="size-3.5" aria-hidden="true" />
                          {t('workspace.extra.financeUi.preview')}
                        </Button>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={t('common.share')}
                        title={t('common.share')}
                        isLoading={sharingId === inv.id}
                        onClick={() => void handleShareInvoice(inv)}
                      >
                        <Share2 className="size-3.5" aria-hidden="true" />
                      </Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={t('workspace.extra.financePagesDeep.moreActionsNamedAria', {
                              number: inv.invoice_number,
                            })}
                            className="size-8 p-0"
                          >
                            <MoreHorizontal className="size-4" aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => setPreviewing(inv)}>
                            <Eye aria-hidden="true" />
                            {t('workspace.extra.financeUi.preview')}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={sharingId === inv.id}
                            onSelect={() => void handleShareInvoice(inv)}
                          >
                            <Share2 aria-hidden="true" />
                            {t('common.share')}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={downloadingId === inv.id}
                            onSelect={() => void handleDownloadPdf(inv)}
                          >
                            <Download aria-hidden="true" />
                            {t('workspace.extra.financePagesDeep.downloadPdfBtn')}
                          </DropdownMenuItem>
                          {canSync && canCollect ? (
                            <DropdownMenuItem onSelect={() => void syncFromContract(inv)}>
                              <RefreshCw aria-hidden="true" />
                              {t('workspace.extra.financeUi.syncWithContract')}
                            </DropdownMenuItem>
                          ) : null}
                          {canUpdate &&
                          inv.status === 'issued' &&
                          inv.document_type === 'tax_invoice' &&
                          (!inv.rental_id || (rental && rental.balance_due_minor <= 0)) &&
                          (canCollect || canSync) ? (
                            <DropdownMenuItem onSelect={() => void quickStatus(inv, 'paid')}>
                              <CheckCircle2 aria-hidden="true" />
                              {t('workspace.extra.financeUi.markPaid')}
                            </DropdownMenuItem>
                          ) : null}
                          {canUpdate ? (
                            <DropdownMenuItem
                              onSelect={() => void navigate(invoiceEditPath(inv.id))}
                            >
                              <Pencil aria-hidden="true" />
                              {t('workspace.extra.financePagesDeep.editBtn')}
                            </DropdownMenuItem>
                          ) : null}
                          {canDelete ? (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem tone="critical" onSelect={() => setDeleting(inv)}>
                                <Trash2 aria-hidden="true" />
                                {t('workspace.extra.financePagesDeep.deleteBtn')}
                              </DropdownMenuItem>
                            </>
                          ) : null}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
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
        customer={previewing ? (customerMap.get(previewing.customer_id) ?? null) : null}
        rental={previewRental}
        livePaidMinor={
          previewing &&
          previewRec &&
          previewing.document_type === 'tax_invoice' &&
          previewing.status !== 'draft' &&
          previewing.status !== 'voided'
            ? previewRec.livePaidMinor
            : null
        }
        liveDueMinor={
          previewing &&
          previewRec &&
          previewing.document_type === 'tax_invoice' &&
          previewing.status !== 'draft' &&
          previewing.status !== 'voided'
            ? previewRec.liveDueMinor
            : null
        }
        onClose={() => setPreviewing(null)}
        onShare={previewing ? () => void handleShareInvoice(previewing) : undefined}
        isSharing={previewing ? sharingId === previewing.id : false}
      />

      <PdfShareDialog target={shareTarget} onClose={() => setShareTarget(null)} />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('workspace.extra.financePagesDeep.deleteDocTitle')}
        description={
          deleting
            ? t('workspace.extra.financePagesDeep.deleteDocDesc', {
                number: deleting.invoice_number,
              })
            : ''
        }
        confirmLabel={t('workspace.extra.financePagesDeep.deleteDocConfirmBtn')}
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
          locale={locale}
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
