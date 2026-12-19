import { ArrowLeft, Ban, Check, Pencil, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Field,
  Input,
  PageHeader,
  Skeleton,
  useToast,
} from '@/components/ui'
import { ChangeHistory } from '@/features/expenses/components/ChangeHistory'
import { AllocationCell, ExpenseStatusBadge } from '@/features/expenses/components/ExpenseBadges'
import { ExpenseForm } from '@/features/expenses/components/ExpenseForm'
import { ReceiptPanel } from '@/features/expenses/components/ReceiptPanel'
import { canEdit, canVoid, editBlockedReason } from '@/features/expenses/allocation'
import {
  useExpense,
  useExpenseCategories,
  useExpenseChanges,
  useUpdateExpense,
  useVoidExpense,
} from '@/features/expenses/queries'
import {
  buildExpenseSchema,
  PAYMENT_METHOD_LABELS,
  type ExpenseFormInput,
} from '@/features/expenses/schemas'
import { useOrganizationSettings } from '@/features/workspace/useOrganizationSettings'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { formatDate, formatDateTime } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney, minorToDecimalString } from '@/lib/money/money'
import { computeTaxBreakdown, isAgencyTaxEnabled } from '@/lib/money/tax'
import { toErrorMessage } from '@/lib/supabase/errors'
import { useIsMobileV2 } from '@/lib/utils/use-is-desktop'

/**
 * One cost, in full.
 *
 * The actions offered are the ones the record's state actually allows; the rest
 * are absent with the reason stated, because "why can't I edit this?" is the
 * question a manager actually has.
 */
export function ExpenseDetailPage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const isMobileV2 = useIsMobileV2()
  const { expenseId } = useParams<{ expenseId: string }>()
  const organization = useOrganization()
  const toast = useToast()

  const canUpdate = usePermission('expenses.update')
  const canVoidExpense = usePermission('expenses.void')
  const canManageAttachments = usePermission('expenses.update')
  const canManageVendors = usePermission('expenseVendors.manage')

  const expenseQuery = useExpense(expenseId)
  const settingsQuery = useOrganizationSettings()
  const categoriesQuery = useExpenseCategories(true)
  const changesQuery = useExpenseChanges(expenseId)
  const updateExpense = useUpdateExpense(expenseId ?? '')
  const voidExpense = useVoidExpense(expenseId ?? '')

  const [isEditing, setIsEditing] = useState(false)
  const [isVoiding, setIsVoiding] = useState(false)
  const [voidReason, setVoidReason] = useState('')
  const [draft, setDraft] = useState<ExpenseFormInput | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const expense = expenseQuery.data
  const locale = activeLocale || organization.locale
  const timeZone = organization.time_zone

  const asFormValues = useMemo((): ExpenseFormInput | null => {
    if (!expense) return null
    return {
      incurredOn: expense.incurred_on,
      description: expense.description ?? '',
      amount: minorToDecimalString(expense.amount_minor, expense.currency),
      taxAmount:
        expense.tax_amount_minor > 0
          ? minorToDecimalString(expense.tax_amount_minor, expense.currency)
          : '',
      taxRateBps: expense.tax_rate_bps,
      taxLabel: expense.tax_label ?? '',
      currency: expense.currency,
      categoryId: expense.category_id,
      allocation: expense.allocation,
      vehicleId: expense.allocation === 'vehicle' ? (expense.effective_vehicle_id ?? '') : '',
      rentalId: expense.rental_id ?? '',
      vendorId: expense.vendor_id ?? '',
      paymentMethod: expense.payment_method ?? '',
      reference: expense.reference ?? '',
      notes: expense.notes ?? '',
      odometer: expense.odometer === null ? '' : String(expense.odometer),
    }
  }, [expense])

  if (expenseQuery.isError) {
    return (
      <Card>
        <ErrorState error={expenseQuery.error} onRetry={() => void expenseQuery.refetch()} />
      </Card>
    )
  }

  if (!expense || !expenseId) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-72" />
        <Card>
          <CardBody className="space-y-3">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </CardBody>
        </Card>
      </div>
    )
  }

  const editable = canUpdate && canEdit(expense)
  const voidable = canVoidExpense && canVoid(expense)
  const blockedReason = editBlockedReason(expense)

  const startEditing = () => {
    setDraft(asFormValues)
    setErrors({})
    setIsEditing(true)
  }

  const save = async () => {
    if (!draft) return
    const schema = buildExpenseSchema(draft.currency || expense.currency)
    const parsed = schema.safeParse(draft)

    if (!parsed.success) {
      const next: Record<string, string> = {}
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form')
        next[key] ??= issue.message
      }
      setErrors(next)
      return
    }

    try {
      await updateExpense.mutateAsync(parsed.data)
      toast.success(
        t('workspace.extra.expensesDeep.costUpdatedToast'),
        t('workspace.extra.expensesDeep.costUpdatedDesc'),
      )
      setIsEditing(false)
      setDraft(null)
    } catch (failure) {
      setErrors({ form: toErrorMessage(failure) })
    }
  }

  const money = (minor: number) => formatMoney(minor, expense.currency, { locale })

  return (
    <div className="space-y-6">
      <div>
        <Link
          to={paths.expenses}
          className={
            isMobileV2
              ? 'text-brand-800 lg:text-ink-subtle lg:hover:text-ink inline-flex items-center gap-1.5 text-[14px] font-medium transition-colors lg:text-[0.8125rem] lg:font-normal'
              : 'text-ink-subtle hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem] transition-colors'
          }
        >
          <ArrowLeft
            className={isMobileV2 ? 'size-4 lg:size-3.5 rtl:rotate-180' : 'size-3.5'}
            aria-hidden="true"
          />
          {t('workspace.extra.expensesDeep.allCostsBack')}
        </Link>
      </div>

      <PageHeader
        title={expense.description ?? t('workspace.extra.expensesDeep.untitledCost')}
        description={`${money(expense.amount_minor)} · ${formatDate(
          new Date(`${expense.incurred_on}T00:00:00Z`),
          { locale, timeZone: 'UTC' },
        )} · ${expense.category_name}`}
        actions={
          isEditing ? (
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                leadingIcon={<X />}
                onClick={() => {
                  setIsEditing(false)
                  setDraft(null)
                  setErrors({})
                }}
              >
                {t('workspace.extra.expensesDeep.cancelBtn')}
              </Button>
              <Button
                variant="primary"
                leadingIcon={<Check />}
                onClick={() => void save()}
                isLoading={updateExpense.isPending}
              >
                {t('workspace.extra.expensesDeep.saveChangesBtn')}
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {editable ? (
                <Button variant="secondary" leadingIcon={<Pencil />} onClick={startEditing}>
                  {t('workspace.extra.expensesDeep.editBtn')}
                </Button>
              ) : null}
              {voidable ? (
                <Button variant="ghost" leadingIcon={<Ban />} onClick={() => setIsVoiding(true)}>
                  {t('workspace.extra.expensesDeep.voidBtn')}
                </Button>
              ) : null}
            </div>
          )
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <ExpenseStatusBadge status={expense.status} />
        {expense.source === 'financing' ? (
          <Badge tone="info">{t('workspace.extra.expensesDeep.fromFinancingBadge')}</Badge>
        ) : null}
        {expense.source === 'import' ? (
          <Badge tone="neutral">{t('workspace.extra.expensesDeep.importedBadge')}</Badge>
        ) : null}
        {expense.category_archived ? (
          <Badge tone="neutral">{t('workspace.extra.expensesDeep.categoryRetiredBadge')}</Badge>
        ) : null}
      </div>

      {expense.status === 'voided' ? (
        <Alert tone="critical" title={t('workspace.extra.expensesDeep.costVoidedAlertTitle')}>
          {t('workspace.extra.expensesDeep.costVoidedAlertDesc')}
          {expense.void_reason
            ? t('workspace.extra.expensesDeep.reasonGivenPrefix', { reason: expense.void_reason })
            : ''}
        </Alert>
      ) : null}

      {blockedReason && expense.status !== 'voided' ? (
        <Alert tone="info" title={t('workspace.extra.expensesDeep.cannotEditCostTitle')}>
          {blockedReason}
        </Alert>
      ) : null}

      {isEditing && draft ? (
        <div className="max-w-3xl">
          <ExpenseForm
            values={draft}
            onChange={(patch) =>
              setDraft((current) => (current ? { ...current, ...patch } : current))
            }
            errors={errors}
            categories={categoriesQuery.data ?? []}
            canManageVendors={canManageVendors}
            locale={locale}
            agencyCurrency={organization.default_currency}
            countryCode={organization.country_code}
            taxEnabled={isAgencyTaxEnabled(settingsQuery.data) || expense.tax_amount_minor > 0}
            defaultTaxLabel={settingsQuery.data?.tax_label ?? null}
            editingExpenseId={expense.id}
          />
          <Alert
            tone="caution"
            title={t('workspace.extra.expensesDeep.changesFinancialReportingTitle')}
            className="mt-4"
          >
            {t('workspace.extra.expensesDeep.changesFinancialReportingDesc')}
          </Alert>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[1fr_22rem]">
          <div className="space-y-5">
            <Card>
              <CardHeader title={t('workspace.extra.expensesDeep.theCostTitle')} />
              <CardBody>
                <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                  <Detail label={t('workspace.extra.expensesDeep.amountPaidLabel')}>
                    <span data-numeric="" className="text-[0.9375rem] font-semibold">
                      {money(expense.amount_minor)}
                    </span>
                  </Detail>
                  <Detail label={t('workspace.extra.expensesDeep.dateIncurredLabel')}>
                    {formatDate(new Date(`${expense.incurred_on}T00:00:00Z`), {
                      locale,
                      timeZone: 'UTC',
                    })}
                  </Detail>
                  {expense.tax_amount_minor > 0 ? (
                    <>
                      {computeTaxBreakdown({
                        taxMinor: expense.tax_amount_minor,
                        taxRateBps: expense.tax_rate_bps ?? 0,
                        taxLabel:
                          expense.tax_label ?? t('workspace.extra.expensesDeep.taxIncludedLabel'),
                        countryCode: organization.country_code,
                      }).map((line) => (
                        <Detail
                          key={line.label}
                          label={
                            expense.tax_label
                              ? line.label
                              : t('workspace.extra.expensesDeep.taxIncludedLabel')
                          }
                        >
                          {money(line.amountMinor)}
                          {line.rateBps > 0 ? ` · ${line.rateText}` : ''}
                        </Detail>
                      ))}
                      <Detail label={t('workspace.extra.expensesDeep.beforeTaxLabel')}>
                        {money(expense.net_amount_minor)}
                      </Detail>
                    </>
                  ) : null}
                  <Detail label={t('workspace.extra.expensesDeep.categoryLabel')}>
                    {expense.category_name}
                    {expense.category_archived
                      ? t('workspace.extra.expensesDeep.retiredParenSuffix')
                      : ''}
                  </Detail>
                  <Detail label={t('workspace.extra.expensesDeep.belongsToLabel')}>
                    <AllocationCell expense={expense} />
                  </Detail>
                  <Detail label={t('workspace.extra.expensesDeep.supplierLabel')}>
                    {expense.vendor_name ?? t('workspace.extra.expensesDeep.notRecordedOption')}
                    {expense.vendor_archived
                      ? t('workspace.extra.expensesDeep.retiredParenSuffix')
                      : ''}
                  </Detail>
                  <Detail label={t('workspace.extra.expensesDeep.paidByLabel')}>
                    {expense.payment_method
                      ? PAYMENT_METHOD_LABELS[expense.payment_method]
                      : t('workspace.extra.expensesDeep.notRecordedOption')}
                  </Detail>
                  <Detail label={t('workspace.extra.expensesDeep.referenceLabel')}>
                    {expense.reference ?? '—'}
                  </Detail>
                  {expense.odometer !== null ? (
                    <Detail label={t('workspace.extra.expensesDeep.odometerLabel')}>
                      {expense.odometer.toLocaleString(locale)}
                    </Detail>
                  ) : null}
                </dl>

                {expense.notes ? (
                  <div className="border-line mt-4 border-t pt-3">
                    <p className="text-ink-subtle text-[0.75rem]">
                      {t('workspace.extra.expensesDeep.notesLabel')}
                    </p>
                    <p className="text-ink mt-1 text-[0.8125rem] whitespace-pre-wrap">
                      {expense.notes}
                    </p>
                  </div>
                ) : null}
              </CardBody>
            </Card>

            <ReceiptPanel
              expenseId={expense.id}
              canManage={canManageAttachments && expense.status === 'recorded'}
              locale={locale}
              timeZone={timeZone}
            />
          </div>

          <aside className="space-y-5">
            <Card>
              <CardHeader
                title={t('workspace.extra.expensesDeep.historyTitle')}
                description={t('workspace.extra.expensesDeep.historyDesc')}
              />
              <CardBody>
                <ChangeHistory
                  events={changesQuery.data ?? []}
                  currency={expense.currency}
                  locale={locale}
                  timeZone={timeZone}
                />
              </CardBody>
            </Card>

            <Card>
              <CardHeader title={t('workspace.extra.expensesDeep.provenanceTitle')} />
              <CardBody>
                <dl className="space-y-3">
                  <Detail label={t('workspace.extra.expensesDeep.recordedLabel')}>
                    {formatDateTime(new Date(expense.created_at), { locale, timeZone })}
                  </Detail>
                  {expense.updated_at !== expense.created_at ? (
                    <Detail label={t('workspace.extra.expensesDeep.lastChangedLabel')}>
                      {formatDateTime(new Date(expense.updated_at), { locale, timeZone })}
                    </Detail>
                  ) : null}
                  {expense.voided_at ? (
                    <Detail label={t('workspace.extra.expensesDeep.voidedLabel')}>
                      {formatDateTime(new Date(expense.voided_at), { locale, timeZone })}
                    </Detail>
                  ) : null}
                </dl>
                <p className="text-ink-subtle mt-3 text-[0.75rem]">
                  {t('workspace.extra.expensesDeep.provenanceDateExplanation')}
                </p>
              </CardBody>
            </Card>
          </aside>
        </div>
      )}

      <ConfirmDialog
        open={isVoiding}
        onOpenChange={(open) => {
          setIsVoiding(open)
          if (!open) setVoidReason('')
        }}
        title={t('workspace.extra.expensesDeep.voidThisCostTitle')}
        description={t('workspace.extra.expensesDeep.voidThisCostDesc')}
        confirmLabel={t('workspace.extra.expensesDeep.voidCostBtn')}
        isPending={voidExpense.isPending}
        onConfirm={() => {
          void voidExpense
            .mutateAsync(voidReason.trim() || null)
            .then(() => {
              toast.success(
                t('workspace.extra.expensesDeep.costVoidedToast'),
                t('workspace.extra.expensesDeep.costVoidedToastDesc'),
              )
              setIsVoiding(false)
              setVoidReason('')
            })
            .catch((failure: unknown) => {
              toast.error(
                t('workspace.extra.expensesDeep.couldNotVoidCostToast'),
                toErrorMessage(failure),
              )
            })
        }}
      >
        <Field
          label={t('workspace.extra.expensesDeep.voidReasonLabel')}
          hint={t('workspace.extra.expensesDeep.voidReasonHint')}
        >
          <Input
            value={voidReason}
            onChange={(event) => setVoidReason(event.target.value)}
            maxLength={500}
            placeholder={t('workspace.extra.expensesDeep.voidReasonPlaceholder')}
          />
        </Field>
      </ConfirmDialog>
    </div>
  )
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-ink-subtle text-[0.75rem]">{label}</dt>
      <dd className="text-ink mt-0.5 text-[0.8125rem]">{children}</dd>
    </div>
  )
}
