import {
  AlertTriangle,
  ArrowUpRight,
  Ban,
  CalendarClock,
  CheckCircle2,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  Wallet,
} from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'

import { paths, payableEditPath, rentalDetailPath, vehicleDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  CardBody,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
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
import { resolveExpenseCategoryId } from '@/features/expenses/allocation'
import {
  useCreateLinkedExpense,
  useExpenseCategories,
  useExpenseLinks,
  useVehicleOptions,
} from '@/features/expenses/queries'
import { PAYMENT_METHOD_LABELS, PAYMENT_METHOD_VALUES } from '@/features/expenses/schemas'
import { KpiStrip } from '@/features/finance/components/KpiStrip'
import {
  AP_STATUS_LABELS,
  AP_STATUS_TONES,
  apBillDueTiming,
  sumByCurrency,
} from '@/features/finance/domain'
import {
  useApBillPayments,
  useApBills,
  useApBillsPage,
  useDeleteApBill,
  useRecordApBillPayment,
  useVoidApBill,
  useVoidApBillPayment,
} from '@/features/finance/queries'
import {
  useOrganization,
  usePermission,
  usePlanFeature,
} from '@/features/workspace/workspace-context'
import { formatDate } from '@/lib/datetime/format'
import { toIsoDateInTimeZone } from '@/lib/datetime/timezone'
import { useAppTranslation } from '@/lib/i18n/i18n'
import {
  formatCurrencyZeroPlaceholder,
  formatMoney,
  getCurrencySymbol,
  minorToDecimalString,
  parseMoneyToMinor,
} from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import { useNow } from '@/lib/utils/useNow'
import type { ApBill, ApBillPayment, ApBillStatus, PaymentMethod } from '@/types/database'

function BillDescriptionLine({
  description,
  vehicle,
}: {
  readonly description: string | null
  readonly vehicle?: { readonly id: string; readonly registration_plate: string }
}) {
  return (
    <>
      {description}
      {vehicle ? (
        <>
          {description ? ' · ' : ''}
          <Link
            to={vehicleDetailPath(vehicle.id)}
            className="identifier text-ink font-medium hover:underline"
          >
            {vehicle.registration_plate}
          </Link>
        </>
      ) : null}
    </>
  )
}

function ApBillPaymentsDialog({
  bill,
  today,
  canUpdate,
  onClose,
}: {
  bill: ApBill
  today: string
  canUpdate: boolean
  onClose: () => void
}) {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const locale = activeLocale || organization.locale
  const toast = useToast()
  const hasExpenses = usePlanFeature('expenses')
  const canCreateExpense = usePermission('expenses.create') && hasExpenses
  const paymentsQuery = useApBillPayments(bill.id)
  const categoriesQuery = useExpenseCategories()
  const linksQuery = useExpenseLinks(canCreateExpense)
  const recordPayment = useRecordApBillPayment()
  const createLinkedExpense = useCreateLinkedExpense()
  const voidPayment = useVoidApBillPayment(bill.id)

  const categories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data])
  const expenseLinks = linksQuery.data
  const maintenanceAlreadyExpensed = Boolean(
    bill.maintenance_record_id &&
    expenseLinks?.maintenanceRecordIds.has(bill.maintenance_record_id),
  )

  const [amount, setAmount] = useState(() =>
    bill.balance_due_minor > 0 ? minorToDecimalString(bill.balance_due_minor, bill.currency) : '',
  )
  const [paidOn, setPaidOn] = useState(today)
  const [method, setMethod] = useState<PaymentMethod>('bank_transfer')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [alsoLogExpense, setAlsoLogExpense] = useState(true)
  const [expenseCategoryId, setExpenseCategoryId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [voidingPayment, setVoidingPayment] = useState<ApBillPayment | null>(null)
  const [voidReason, setVoidReason] = useState('')
  const [voidError, setVoidError] = useState<string | null>(null)

  const resolvedCategoryId =
    expenseCategoryId ||
    bill.category_id ||
    resolveExpenseCategoryId(categories, ['maintenance', 'other']) ||
    ''
  const canLogExpenseOnPayout =
    canCreateExpense && !maintenanceAlreadyExpensed && Boolean(resolvedCategoryId)

  const payments = paymentsQuery.data ?? []
  const canPay = canUpdate && bill.status !== 'voided' && bill.balance_due_minor > 0

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)

    const minor = parseMoneyToMinor(amount, bill.currency)
    if (minor === null || minor <= 0) {
      setError(t('workspace.extra.financePagesDeep.payoutAboveZeroError'))
      return
    }
    if (minor > bill.balance_due_minor) {
      setError(
        t('workspace.extra.financePagesDeep.payoutExceedsBalanceError', {
          balance: formatMoney(bill.balance_due_minor, bill.currency, { locale }),
        }),
      )
      return
    }

    try {
      const payment = await recordPayment.mutateAsync({
        billId: bill.id,
        amountMinor: minor,
        currency: bill.currency,
        paidOn,
        method,
        reference: reference.trim() || null,
        notes: notes.trim() || null,
      })

      let loggedExpense = false
      if (alsoLogExpense && canLogExpenseOnPayout) {
        try {
          await createLinkedExpense.mutateAsync({
            values: {
              incurredOn: paidOn,
              description: `${bill.payee_name}: ${bill.description}`.slice(0, 200),
              amount: minor,
              taxAmount: 0,
              taxRateBps: null,
              taxLabel: null,
              currency: bill.currency,
              categoryId: resolvedCategoryId,
              allocation: bill.rental_id ? 'rental' : bill.vehicle_id ? 'vehicle' : 'overhead',
              vehicleId: bill.vehicle_id,
              rentalId: bill.rental_id ?? null,
              vendorId: bill.vendor_id,
              paymentMethod: method,
              reference: reference.trim() || bill.bill_number || null,
              notes: notes.trim() || null,
              odometer: null,
            },
            links: { apBillPaymentId: payment.id },
          })
          loggedExpense = true
        } catch (expenseCause) {
          toast.error(
            t('workspace.extra.financePagesDeep.payoutSavedExpenseFailedToast'),
            toErrorMessage(expenseCause),
          )
        }
      }

      toast.success(
        t('workspace.extra.financePagesDeep.paymentRecordedToast'),
        loggedExpense
          ? t('workspace.extra.financePagesDeep.paidAndLoggedDesc', { payee: bill.payee_name })
          : t('workspace.extra.financePagesDeep.paidPayeeDesc', { payee: bill.payee_name }),
      )
      onClose()
    } catch (cause) {
      setError(toErrorMessage(cause))
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title={t('workspace.extra.financePagesDeep.payableDialogTitle', {
          payee: bill.payee_name,
        })}
        description={`${bill.bill_number ? `${bill.bill_number} · ` : ''}${bill.description}`}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              {t('common.close')}
            </Button>
            {canPay ? (
              <Button
                type="submit"
                form="ap-payment-form"
                variant="primary"
                isLoading={recordPayment.isPending}
              >
                {t('workspace.extra.financeUi.recordPayout')}
              </Button>
            ) : null}
          </>
        }
      >
        <div className="space-y-4">
          <div className="bg-surface-muted border-line grid grid-cols-1 gap-3 rounded-md border px-3.5 py-2.5 text-[0.8125rem] sm:grid-cols-3">
            <div>
              <p className="text-ink-subtle text-[0.75rem]">
                {t('workspace.extra.financeUi.totalBill')}
              </p>
              <p className="numeric font-semibold">
                {formatMoney(bill.total_minor, bill.currency, { locale })}
              </p>
            </div>
            <div>
              <p className="text-ink-subtle text-[0.75rem]">
                {t('workspace.extra.financeUi.paidPrefix')}
              </p>
              <p className="numeric text-positive-700 font-semibold">
                {formatMoney(bill.amount_paid_minor, bill.currency, {
                  locale,
                })}
              </p>
            </div>
            <div>
              <p className="text-ink-subtle text-[0.75rem]">
                {t('workspace.extra.financeUi.remainingBalance')}
              </p>
              <p className="numeric text-critical-600 font-semibold">
                {formatMoney(bill.balance_due_minor, bill.currency, {
                  locale,
                })}
              </p>
            </div>
          </div>

          {canPay ? (
            <form id="ap-payment-form" onSubmit={(e) => void submit(e)} className="space-y-3">
              {error ? <Alert tone="critical">{error}</Alert> : null}
              <div className="grid gap-3 sm:grid-cols-3">
                <Field
                  label={t('workspace.extra.receipts.amountLabel', { currency: bill.currency })}
                  required
                >
                  <Input
                    inputMode="decimal"
                    prefix={getCurrencySymbol(bill.currency, locale)}
                    placeholder={formatCurrencyZeroPlaceholder(bill.currency)}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </Field>
                <Field label={t('workspace.extra.financeUi.paidOnCol')} required>
                  <Input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
                </Field>
                <Field label={t('workspace.extra.receipts.methodLabel')} required>
                  <Select
                    value={method}
                    options={PAYMENT_METHOD_VALUES.map((m) => ({
                      value: m,
                      label: PAYMENT_METHOD_LABELS[m],
                    }))}
                    onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                  />
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('workspace.extra.financeUi.referenceUtr')}>
                  <Input
                    maxLength={96}
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                  />
                </Field>
                <Field label={t('workspace.extra.receipts.notesLabel')}>
                  <Input maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
                </Field>
              </div>
              {maintenanceAlreadyExpensed ? (
                <Alert tone="info">
                  {t('workspace.extra.financePagesDeep.maintenanceAlreadyExpensedNote')}
                </Alert>
              ) : canCreateExpense ? (
                <div className="bg-surface-muted border-line space-y-2 rounded-md border p-3">
                  <label className="flex items-start gap-2.5 text-[0.8125rem]">
                    <input
                      type="checkbox"
                      checked={alsoLogExpense}
                      onChange={(e) => setAlsoLogExpense(e.target.checked)}
                      className="accent-brand-600 mt-0.5 size-4 rounded"
                    />
                    <span>
                      <span className="text-ink block font-medium">
                        {t('workspace.extra.financePagesDeep.alsoLogPayoutExpenseLabel')}
                      </span>
                      <span className="text-ink-subtle text-xs">
                        {t('workspace.extra.financePagesDeep.alsoLogPayoutExpenseDesc')}
                      </span>
                    </span>
                  </label>
                  {alsoLogExpense && !bill.category_id && categories.length > 0 ? (
                    <Field label={t('workspace.extra.financePagesDeep.expenseCategoryLabel')}>
                      <Select
                        value={resolvedCategoryId}
                        options={categories.map((c) => ({ value: c.id, label: c.name }))}
                        onChange={(e) => setExpenseCategoryId(e.target.value)}
                      />
                    </Field>
                  ) : null}
                </div>
              ) : null}
            </form>
          ) : null}

          <div className="space-y-2">
            <p className="text-ink text-[0.75rem] font-semibold">
              {t('workspace.extra.peopleAndSettingsUi.paymentHistory')}
            </p>
            {paymentsQuery.isLoading ? (
              <SkeletonTable rows={2} columns={4} />
            ) : payments.length === 0 ? (
              <p className="text-ink-subtle text-[0.75rem]">
                {t('workspace.extra.financePagesDeep.noPayoutsRecordedYet')}
              </p>
            ) : (
              <ul className="divide-line border-line divide-y rounded-md border">
                {payments.map((payment) => (
                  <li
                    key={payment.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[0.75rem]"
                  >
                    <div>
                      <span className="numeric font-medium">
                        {formatMoney(payment.amount_minor, payment.currency, {
                          locale,
                        })}
                      </span>{' '}
                      · {PAYMENT_METHOD_LABELS[payment.method]}
                      {payment.reference ? ` · ${payment.reference}` : ''}
                      <p className="text-ink-subtle">
                        {formatDate(new Date(`${payment.paid_on}T00:00:00Z`), {
                          locale,
                          timeZone: 'UTC',
                        })}
                      </p>
                      {expenseLinks?.apBillPaymentIds.has(payment.id) && !payment.voided_at ? (
                        <div className="mt-1">
                          <Badge tone="info">
                            {t('workspace.extra.financePagesDeep.inExpensesBadge')}
                          </Badge>
                        </div>
                      ) : null}
                      {payment.voided_at && payment.void_reason ? (
                        <p className="text-ink-subtle mt-0.5">{payment.void_reason}</p>
                      ) : null}
                    </div>
                    {payment.voided_at ? (
                      <Badge tone="neutral">
                        {t('workspace.extra.financePagesDeep.voidedBadge')}
                      </Badge>
                    ) : canUpdate ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setVoidingPayment(payment)
                          setVoidReason('')
                          setVoidError(null)
                        }}
                      >
                        {t('workspace.extra.financePagesDeep.voidBtn')}
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <ConfirmDialog
          open={voidingPayment !== null}
          onOpenChange={(open) => {
            if (!open) {
              setVoidingPayment(null)
              setVoidReason('')
              setVoidError(null)
            }
          }}
          title={t('workspace.extra.financePagesDeep.voidPayoutTitle')}
          description={
            voidingPayment && expenseLinks?.apBillPaymentIds.has(voidingPayment.id)
              ? t('workspace.extra.financePagesDeep.voidPayoutReversesExpenseDesc')
              : t('workspace.extra.financePagesDeep.voidPayoutRestoresBalanceDesc')
          }
          confirmLabel={t('workspace.extra.financePagesDeep.voidPayoutBtn')}
          tone="danger"
          isPending={voidPayment.isPending}
          onConfirm={() => {
            if (!voidingPayment) return
            const reason = voidReason.trim()
            if (!reason) {
              setVoidError(t('workspace.extra.financePagesDeep.payoutVoidReasonRequiredError'))
              return
            }
            setVoidError(null)
            void voidPayment
              .mutateAsync({ paymentId: voidingPayment.id, reason })
              .then(() => {
                toast.success(t('workspace.extra.financePagesDeep.paymentVoidedToast'))
                setVoidingPayment(null)
                setVoidReason('')
              })
              .catch((cause) => setVoidError(toErrorMessage(cause)))
          }}
        >
          <Field
            label={t('workspace.extra.financePagesDeep.reasonLabel')}
            required
            {...(voidError ? { error: voidError } : {})}
          >
            <Input
              id="ap-payment-void-reason"
              value={voidReason}
              onChange={(e) => {
                setVoidReason(e.target.value)
                if (voidError) setVoidError(null)
              }}
              placeholder={t('workspace.extra.financePagesDeep.payoutVoidPlaceholder')}
            />
          </Field>
        </ConfirmDialog>
      </DialogContent>
    </Dialog>
  )
}

export function PayablesPage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const locale = activeLocale || organization.locale
  const navigate = useNavigate()
  const toast = useToast()
  const nowMs = useNow()
  const now = useMemo(() => new Date(nowMs), [nowMs])
  const today = useMemo(
    () => toIsoDateInTimeZone(now, organization.time_zone),
    [now, organization.time_zone],
  )
  const [searchParams, setSearchParams] = useSearchParams()

  const canCreate = usePermission('payables.create')
  const canUpdate = usePermission('payables.update')
  const canDelete = usePermission('payables.delete')

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'open' | 'overdue' | 'all' | ApBillStatus>(
    'open',
  )
  const [payingBill, setPayingBill] = useState<ApBill | null>(null)
  const [voidTarget, setVoidTarget] = useState<ApBill | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ApBill | null>(null)

  const page = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1)
  const setPage = (nextPage: number) => {
    const next = new URLSearchParams(searchParams)
    if (nextPage <= 1) next.delete('page')
    else next.set('page', String(nextPage))
    setSearchParams(next)
  }

  const billsQuery = useApBills()
  const pagedQuery = useApBillsPage({
    search,
    status: statusFilter,
    ...(statusFilter === 'overdue' ? { today } : {}),
    page,
  })
  const vehiclesQuery = useVehicleOptions()
  const voidBill = useVoidApBill()
  const deleteBill = useDeleteApBill()

  const bills = useMemo(() => billsQuery.data ?? [], [billsQuery.data])
  const vehicleMap = useMemo(
    () => new Map((vehiclesQuery.data ?? []).map((v) => [v.id, v])),
    [vehiclesQuery.data],
  )
  const rows = pagedQuery.data?.rows ?? []
  const total = pagedQuery.data?.total ?? 0
  const pageCount = pagedQuery.data?.pageCount ?? 1
  const pageSize = pagedQuery.data?.pageSize ?? 25
  const serialStart = (page - 1) * pageSize + 1

  const activeFilterCount = statusFilter !== 'open' ? 1 : 0
  const clearAllFilters = () => {
    setStatusFilter('open')
    if (page !== 1) setPage(1)
  }

  const formatMultiCurrency = (map: ReadonlyMap<string, number>) => {
    if (map.size === 0) {
      return formatMoney(0, organization.default_currency, { locale })
    }
    return Array.from(map.entries())
      .map(([currency, amount]) => formatMoney(amount, currency, { locale }))
      .join(' · ')
  }

  const kpis = useMemo(() => {
    const open = bills.filter((b) => b.status === 'unpaid' || b.status === 'partially_paid')
    const overdue = open.filter((b) => apBillDueTiming(b, organization.time_zone, now).isOverdue)
    const dueSoon = open.filter((b) => apBillDueTiming(b, organization.time_zone, now).isDueSoon)
    const settled = bills.filter((b) => b.status === 'paid')
    const paidBills = bills.filter((b) => b.status !== 'voided' && b.amount_paid_minor > 0)

    return {
      openTotal: sumByCurrency(open, (b) => b.balance_due_minor),
      overdueTotal: sumByCurrency(overdue, (b) => b.balance_due_minor),
      dueSoonTotal: sumByCurrency(dueSoon, (b) => b.balance_due_minor),
      paidTotal: sumByCurrency(paidBills, (b) => b.amount_paid_minor),
      openCount: open.length,
      overdueCount: overdue.length,
      settledCount: settled.length,
    }
  }, [bills, organization.time_zone, now])

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('workspace.pages.payablesTitle')}
        description={t('workspace.pages.payablesDesc')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={paths.financing}
              className="border-line bg-surface hover:bg-surface-muted inline-flex items-center rounded-md border px-3 py-1.5 text-[0.8125rem] font-medium transition-colors"
            >
              {t('workspace.extra.financePagesDeep.lenderInstallmentsLink')}
            </Link>
            {canCreate ? (
              <ButtonLink variant="primary" leadingIcon={<Plus />} to={paths.payableNew}>
                {t('workspace.extra.financeUi.newPayable')}
              </ButtonLink>
            ) : null}
          </div>
        }
      />

      {billsQuery.isLoading || bills.length > 0 ? (
        <KpiStrip
          isLoading={billsQuery.isLoading}
          items={[
            {
              label: t('workspace.extra.financePagesDeep.openPayablesLabel'),
              value: formatMultiCurrency(kpis.openTotal),
              hint: t('workspace.extra.financePagesDeep.unpaidOrPartialHint', {
                count: kpis.openCount,
                unit:
                  kpis.openCount === 1
                    ? t('workspace.extra.financePagesDeep.billSingle')
                    : t('workspace.extra.financePagesDeep.billPlural'),
              }),
              icon: ArrowUpRight,
            },
            {
              label: t('workspace.extra.financePagesDeep.overdueBillsLabel'),
              value: formatMultiCurrency(kpis.overdueTotal),
              hint: t('workspace.extra.financePagesDeep.pastDueDateHint', {
                count: kpis.overdueCount,
              }),
              tone: kpis.overdueCount > 0 ? 'critical' : 'default',
              icon: AlertTriangle,
            },
            {
              label: t('workspace.extra.financePagesDeep.dueWithin7DaysLabel'),
              value: formatMultiCurrency(kpis.dueSoonTotal),
              tone: kpis.dueSoonTotal.size > 0 ? 'caution' : 'default',
              icon: CalendarClock,
            },
            {
              label: t('workspace.extra.financePagesDeep.totalPaidToDateLabel'),
              value: formatMultiCurrency(kpis.paidTotal),
              hint: t('workspace.extra.financePagesDeep.billsSettledHint', {
                count: kpis.settledCount,
                unit:
                  kpis.settledCount === 1
                    ? t('workspace.extra.financePagesDeep.billSingle')
                    : t('workspace.extra.financePagesDeep.billPlural'),
              }),
              tone: 'positive',
              icon: CheckCircle2,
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
        searchPlaceholder={t('workspace.extra.financePagesDeep.searchPayablesPlaceholder')}
        searchAriaLabel={t('workspace.extra.financePagesDeep.searchPayablesPlaceholder')}
        activeFilterCount={activeFilterCount}
        onClearAll={clearAllFilters}
        filterGridClassName="sm:grid-cols-1 lg:grid-cols-1"
      >
        <Field label={t('workspace.extra.financePagesDeep.billStatusFilterLabel')}>
          <Select
            aria-label={t('workspace.extra.financePagesDeep.filterPayablesAria')}
            value={statusFilter}
            options={[
              {
                value: 'open',
                label: t('workspace.extra.financePagesDeep.statusOpenUnpaidPartial'),
              },
              {
                value: 'overdue',
                label: t('workspace.extra.financePagesDeep.statusOverdueOnly'),
              },
              { value: 'paid', label: t('workspace.extra.financePagesDeep.statusPaid') },
              { value: 'voided', label: t('workspace.extra.financePagesDeep.statusVoided') },
              { value: 'all', label: t('workspace.extra.financePagesDeep.allBillsOption') },
            ]}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'open' | 'overdue' | 'all' | ApBillStatus)
              if (page !== 1) setPage(1)
            }}
          />
        </Field>
      </ListToolbar>

      {pagedQuery.isPending ? (
        <SkeletonTable rows={5} columns={8} />
      ) : pagedQuery.isError ? (
        <Card>
          <CardBody>
            <ErrorState
              error={pagedQuery.error}
              title={t('workspace.extra.financePagesDeep.payablesLoadError')}
              onRetry={() => void pagedQuery.refetch()}
            />
          </CardBody>
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={Wallet}
              title={
                bills.length === 0
                  ? t('workspace.extra.financePagesDeep.noPayablesRecordedTitle')
                  : t('workspace.extra.financePagesDeep.noMatchingBillsTitle')
              }
              description={
                bills.length === 0
                  ? t('workspace.extra.financePagesDeep.noPayablesDesc')
                  : t('workspace.extra.financePagesDeep.switchBillsFilterDesc')
              }
              action={
                bills.length === 0 && canCreate ? (
                  <ButtonLink variant="primary" size="sm" to={paths.payableNew}>
                    {t('workspace.extra.financePagesDeep.addFirstPayableBtn')}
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
                    #
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    {t('workspace.extra.financeUi.payeeCol')}
                  </th>
                  <th
                    scope="col"
                    className="hidden px-3 py-2.5 text-start font-medium 2xl:table-cell"
                  >
                    {t('workspace.extra.financeUi.descriptionCol')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    {t('workspace.extra.financeUi.dueDate')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-end font-medium whitespace-nowrap">
                    {t('workspace.extra.financeUi.totalPaidCol')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-end font-medium whitespace-nowrap">
                    {t('workspace.extra.financeUi.balanceDueCol')}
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
                {rows.map((bill, index) => {
                  const timing = apBillDueTiming(bill, organization.time_zone, now)
                  const vehicle = bill.vehicle_id ? vehicleMap.get(bill.vehicle_id) : undefined
                  const canVoid =
                    canUpdate && bill.status !== 'voided' && bill.amount_paid_minor === 0
                  const canEdit = canUpdate && bill.status !== 'voided'
                  const hasMenu = canEdit || canVoid || canDelete

                  return (
                    <tr key={bill.id} className="hover:bg-surface-muted/50">
                      <td
                        data-numeric=""
                        className="text-ink-subtle py-2.5 ps-4 pe-2 whitespace-nowrap tabular-nums"
                      >
                        {serialStart + index}
                      </td>
                      <td className="max-w-[15rem] px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-ink truncate font-medium">{bill.payee_name}</p>
                          {bill.toll_fine_id ? (
                            <Link to={paths.tollsFines}>
                              <Badge tone="neutral">
                                {t('workspace.extra.financePagesDeep.tollFineBadge')}
                              </Badge>
                            </Link>
                          ) : bill.maintenance_record_id ? (
                            <Link to={paths.maintenance}>
                              <Badge tone="neutral">
                                {t('workspace.extra.financePagesDeep.maintenanceBadge')}
                              </Badge>
                            </Link>
                          ) : bill.rental_id ? (
                            <Link to={rentalDetailPath(bill.rental_id)}>
                              <Badge tone="brand">
                                {t('workspace.extra.financePagesDeep.commissionBadge')}
                              </Badge>
                            </Link>
                          ) : null}
                        </div>
                        <p className="text-ink-subtle text-xs whitespace-nowrap">
                          {bill.bill_number ? (
                            <span className="identifier">{bill.bill_number} · </span>
                          ) : null}
                          {t('workspace.extra.financePagesDeep.issuedPrefix')}{' '}
                          {formatDate(new Date(`${bill.issued_on}T00:00:00Z`), {
                            locale,
                            timeZone: 'UTC',
                          })}
                        </p>
                        <p className="text-ink-muted mt-0.5 truncate text-xs 2xl:hidden">
                          <BillDescriptionLine description={bill.description} vehicle={vehicle} />
                        </p>
                      </td>
                      <td className="text-ink-muted hidden max-w-[18rem] px-3 py-2.5 2xl:table-cell">
                        <span className="line-clamp-2">
                          <BillDescriptionLine description={bill.description} vehicle={vehicle} />
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <p className="text-ink">
                          {formatDate(new Date(`${bill.due_on}T00:00:00Z`), {
                            locale,
                            timeZone: 'UTC',
                          })}
                        </p>
                        <Badge tone={timing.tone}>{timing.label}</Badge>
                      </td>
                      <td className="numeric px-3 py-2.5 text-end whitespace-nowrap">
                        <p>
                          {formatMoney(bill.total_minor, bill.currency, {
                            locale,
                          })}
                        </p>
                        <p className="text-ink-subtle text-xs">
                          {t('workspace.extra.financeUi.paidPrefix')}{' '}
                          {formatMoney(bill.amount_paid_minor, bill.currency, {
                            locale,
                          })}
                        </p>
                      </td>
                      <td className="numeric px-3 py-2.5 text-end font-semibold whitespace-nowrap">
                        <span
                          className={
                            bill.balance_due_minor > 0 && bill.status !== 'voided'
                              ? 'text-critical-600'
                              : 'text-ink-subtle'
                          }
                        >
                          {formatMoney(
                            bill.status === 'voided' ? 0 : bill.balance_due_minor,
                            bill.currency,
                            { locale },
                          )}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <Badge tone={AP_STATUS_TONES[bill.status]}>
                          {AP_STATUS_LABELS[bill.status]}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 text-end whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            size="sm"
                            variant={
                              bill.status !== 'paid' && bill.status !== 'voided' && canUpdate
                                ? 'secondary'
                                : 'ghost'
                            }
                            onClick={() => setPayingBill(bill)}
                          >
                            {bill.status !== 'paid' && bill.status !== 'voided' && canUpdate
                              ? t('workspace.extra.financePagesDeep.payBtn')
                              : t('workspace.extra.financePagesDeep.historyBtn')}
                          </Button>
                          {hasMenu ? (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  aria-label={t(
                                    'workspace.extra.financePagesDeep.moreActionsBillAria',
                                    { payee: bill.payee_name },
                                  )}
                                  className="size-8 p-0"
                                >
                                  <MoreHorizontal className="size-4" aria-hidden="true" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {canEdit ? (
                                  <DropdownMenuItem
                                    onSelect={() => void navigate(payableEditPath(bill.id))}
                                  >
                                    <Pencil aria-hidden="true" />
                                    {t('workspace.extra.financePagesDeep.editBtn')}
                                  </DropdownMenuItem>
                                ) : null}
                                {canVoid ? (
                                  <DropdownMenuItem onSelect={() => setVoidTarget(bill)}>
                                    <Ban aria-hidden="true" />
                                    {t('workspace.extra.financePagesDeep.voidBillAction')}
                                  </DropdownMenuItem>
                                ) : null}
                                {canDelete ? (
                                  <>
                                    {canEdit || canVoid ? <DropdownMenuSeparator /> : null}
                                    <DropdownMenuItem
                                      tone="critical"
                                      onSelect={() => setDeleteTarget(bill)}
                                    >
                                      <Trash2 aria-hidden="true" />
                                      {t('workspace.extra.financePagesDeep.deleteBtn')}
                                    </DropdownMenuItem>
                                  </>
                                ) : null}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <ul className="divide-line divide-y md:hidden">
            {rows.map((bill) => {
              const timing = apBillDueTiming(bill, organization.time_zone, now)
              const vehicle = bill.vehicle_id ? vehicleMap.get(bill.vehicle_id) : undefined
              const canVoid = canUpdate && bill.status !== 'voided' && bill.amount_paid_minor === 0
              const canEdit = canUpdate && bill.status !== 'voided'
              const hasMenu = canEdit || canVoid || canDelete

              return (
                <li key={bill.id} className="space-y-2.5 px-4 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-ink truncate text-[0.875rem] font-semibold">
                          {bill.payee_name}
                        </p>
                        {bill.toll_fine_id ? (
                          <Link to={paths.tollsFines}>
                            <Badge tone="neutral">
                              {t('workspace.extra.financePagesDeep.tollFineBadge')}
                            </Badge>
                          </Link>
                        ) : bill.maintenance_record_id ? (
                          <Link to={paths.maintenance}>
                            <Badge tone="neutral">
                              {t('workspace.extra.financePagesDeep.maintenanceBadge')}
                            </Badge>
                          </Link>
                        ) : null}
                      </div>
                      <p className="text-ink-subtle text-xs">
                        {bill.bill_number ? (
                          <span className="identifier">{bill.bill_number} · </span>
                        ) : null}
                        {t('workspace.extra.financePagesDeep.dueShortPrefix')}{' '}
                        {formatDate(new Date(`${bill.due_on}T00:00:00Z`), {
                          locale,
                          timeZone: 'UTC',
                        })}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span
                        data-numeric=""
                        className={
                          bill.balance_due_minor > 0 && bill.status !== 'voided'
                            ? 'text-critical-600 text-[0.9375rem] font-semibold whitespace-nowrap'
                            : 'text-ink text-[0.9375rem] font-semibold whitespace-nowrap'
                        }
                      >
                        {formatMoney(
                          bill.status === 'voided' ? 0 : bill.balance_due_minor,
                          bill.currency,
                          { locale },
                        )}
                      </span>
                      <Badge tone={AP_STATUS_TONES[bill.status]}>
                        {AP_STATUS_LABELS[bill.status]}
                      </Badge>
                    </div>
                  </div>

                  {bill.description || vehicle ? (
                    <p className="text-ink-muted line-clamp-2 text-xs">
                      <BillDescriptionLine description={bill.description} vehicle={vehicle} />
                    </p>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge tone={timing.tone}>{timing.label}</Badge>
                    <span className="text-ink-subtle">
                      {t('workspace.extra.financePagesDeep.totalWord')}{' '}
                      {formatMoney(bill.total_minor, bill.currency, {
                        locale,
                      })}{' '}
                      · {t('workspace.extra.financeUi.paidPrefix')}{' '}
                      {formatMoney(bill.amount_paid_minor, bill.currency, {
                        locale,
                      })}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <Button
                      size="sm"
                      variant={
                        bill.status !== 'paid' && bill.status !== 'voided' && canUpdate
                          ? 'secondary'
                          : 'ghost'
                      }
                      onClick={() => setPayingBill(bill)}
                    >
                      {bill.status !== 'paid' && bill.status !== 'voided' && canUpdate
                        ? t('workspace.extra.financePagesDeep.payBtn')
                        : t('workspace.extra.financePagesDeep.historyBtn')}
                    </Button>

                    {hasMenu ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={t('workspace.extra.financePagesDeep.moreActionsBillAria', {
                              payee: bill.payee_name,
                            })}
                            className="size-8 p-0"
                          >
                            <MoreHorizontal className="size-4" aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {canEdit ? (
                            <DropdownMenuItem
                              onSelect={() => void navigate(payableEditPath(bill.id))}
                            >
                              <Pencil aria-hidden="true" />
                              {t('workspace.extra.financePagesDeep.editBtn')}
                            </DropdownMenuItem>
                          ) : null}
                          {canVoid ? (
                            <DropdownMenuItem onSelect={() => setVoidTarget(bill)}>
                              <Ban aria-hidden="true" />
                              {t('workspace.extra.financePagesDeep.voidBillAction')}
                            </DropdownMenuItem>
                          ) : null}
                          {canDelete ? (
                            <>
                              {canEdit || canVoid ? <DropdownMenuSeparator /> : null}
                              <DropdownMenuItem
                                tone="critical"
                                onSelect={() => setDeleteTarget(bill)}
                              >
                                <Trash2 aria-hidden="true" />
                                {t('workspace.extra.financePagesDeep.deleteBtn')}
                              </DropdownMenuItem>
                            </>
                          ) : null}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : null}
                  </div>
                </li>
              )
            })}
          </ul>
          <ListPagination
            page={page}
            pageCount={pageCount}
            total={total}
            noun="bill"
            onPageChange={setPage}
          />
        </Card>
      )}

      {payingBill ? (
        <ApBillPaymentsDialog
          key={payingBill.id}
          bill={bills.find((b) => b.id === payingBill.id) ?? payingBill}
          today={today}
          canUpdate={canUpdate}
          onClose={() => setPayingBill(null)}
        />
      ) : null}

      <ConfirmDialog
        open={voidTarget !== null}
        onOpenChange={(open) => !open && setVoidTarget(null)}
        title={t('workspace.extra.financePagesDeep.voidBillConfirmTitle')}
        description={t('workspace.extra.financePagesDeep.voidBillConfirmDesc')}
        confirmLabel={t('workspace.extra.financePagesDeep.voidBillAction')}
        tone="danger"
        isPending={voidBill.isPending}
        onConfirm={() => {
          if (!voidTarget) return
          void voidBill
            .mutateAsync({
              billId: voidTarget.id,
              reason: t('workspace.extra.financePagesDeep.voidedFromApReason'),
            })
            .then(() => {
              toast.success(t('workspace.extra.financePagesDeep.billVoidedToast'))
              setVoidTarget(null)
            })
            .catch((cause) =>
              toast.error(
                t('workspace.extra.financePagesDeep.couldNotVoidBillToast'),
                toErrorMessage(cause),
              ),
            )
        }}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title={t('workspace.extra.financePagesDeep.deleteBillConfirmTitle')}
        description={t('workspace.extra.financePagesDeep.deleteBillConfirmDesc')}
        confirmLabel={t('workspace.extra.financePagesDeep.deleteBillConfirmBtn')}
        tone="danger"
        isPending={deleteBill.isPending}
        onConfirm={() => {
          if (!deleteTarget) return
          void deleteBill
            .mutateAsync(deleteTarget.id)
            .then(() => {
              toast.success(t('workspace.extra.financePagesDeep.billDeletedToast'))
              setDeleteTarget(null)
            })
            .catch((cause) =>
              toast.error(
                t('workspace.extra.financePagesDeep.couldNotDeleteBillToast'),
                toErrorMessage(cause),
              ),
            )
        }}
      />
    </div>
  )
}
