import { ArrowLeft, Check } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'

import { expenseDetailPath, paths } from '@/app/routes/paths'
import { Button, ButtonLink, PageHeader, useToast } from '@/components/ui'
import { ExpenseForm } from '@/features/expenses/components/ExpenseForm'
import {
  useCreateExpense,
  useExpenseCategories,
  useExpenseVendors,
} from '@/features/expenses/queries'
import {
  buildExpenseSchema,
  emptyExpenseForm,
  type ExpenseFormInput,
} from '@/features/expenses/schemas'
import { useCreateApBill } from '@/features/finance/queries'
import { useOrganizationSettings } from '@/features/workspace/useOrganizationSettings'
import {
  useOrganization,
  usePermission,
  usePlanFeature,
} from '@/features/workspace/workspace-context'
import { toIsoDateInTimeZone } from '@/lib/datetime/timezone'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { isAgencyTaxEnabled } from '@/lib/money/tax'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { ExpenseAllocation } from '@/types/database'

/**
 * Recording a cost.
 *
 * Context may arrive from a vehicle or a rental page — only an id and an
 * allocation, both re-validated here and again by the database. There is no
 * lighter path: a cost created from a vehicle page goes through this same form
 * and the same constraints as one created from scratch.
 */
export function ExpenseNewPage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const locale = activeLocale || organization.locale
  const navigate = useNavigate()
  const toast = useToast()
  const [searchParams] = useSearchParams()
  const createExpense = useCreateExpense()
  const createApBill = useCreateApBill()
  const categoriesQuery = useExpenseCategories()
  const vendorsQuery = useExpenseVendors()
  const settingsQuery = useOrganizationSettings()

  const canManageVendors = usePermission('expenseVendors.manage')
  const hasPayables = usePlanFeature('accounts_payable')
  const canCreatePayable = usePermission('payables.create') && hasPayables

  const prefill = useMemo(() => {
    const vehicleId = searchParams.get('vehicle')
    const rentalId = searchParams.get('rental')

    if (rentalId) return { allocation: 'rental' as ExpenseAllocation, rentalId, vehicleId: null }
    if (vehicleId) return { allocation: 'vehicle' as ExpenseAllocation, vehicleId, rentalId: null }
    return null
  }, [searchParams])

  const [values, setValues] = useState<ExpenseFormInput>(() => {
    const base = emptyExpenseForm(
      organization.default_currency,
      toIsoDateInTimeZone(new Date(), organization.time_zone),
    )
    if (!prefill) return base
    return {
      ...base,
      allocation: prefill.allocation,
      vehicleId: prefill.vehicleId ?? '',
      rentalId: prefill.rentalId ?? '',
    }
  })
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'unpaid'>('paid')
  const [payableDueOn, setPayableDueOn] = useState(() =>
    toIsoDateInTimeZone(new Date(), organization.time_zone),
  )
  const [payablePayeeName, setPayablePayeeName] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})

  // Deliberately not pre-selected. A category chosen for somebody is a
  // category nobody read, and every cost in the agency would drift towards
  // whichever one happened to sort first.
  const categories = categoriesQuery.data ?? []
  const vendors = vendorsQuery.data ?? []

  const submit = async () => {
    const effectiveCurrency = (values.currency || organization.default_currency)
      .trim()
      .toUpperCase()
    const schema = buildExpenseSchema(effectiveCurrency)
    const parsed = schema.safeParse({ ...values, currency: effectiveCurrency })

    if (!parsed.success) {
      const next: Record<string, string> = {}
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form')
        next[key] ??= issue.message
      }
      setErrors(next)
      return
    }

    if (paymentStatus === 'unpaid' && canCreatePayable) {
      const dueOn = payableDueOn.trim() || parsed.data.incurredOn
      if (dueOn < parsed.data.incurredOn) {
        setErrors({ dueOn: t('workspace.extra.expensesDeep.dueAfterIncurredError') })
        return
      }
      const matchedVendor = parsed.data.vendorId
        ? vendors.find((v) => v.id === parsed.data.vendorId)
        : undefined
      const payeeName =
        payablePayeeName.trim() ||
        matchedVendor?.name ||
        t('workspace.extra.expensesDeep.defaultSupplierPayee')

      setErrors({})
      try {
        await createApBill.mutateAsync({
          vendorId: parsed.data.vendorId,
          driverId: null,
          vehicleId: parsed.data.allocation === 'vehicle' ? parsed.data.vehicleId : null,
          categoryId: parsed.data.categoryId,
          payeeName,
          billNumber: parsed.data.reference,
          description: parsed.data.description,
          currency: parsed.data.currency,
          issuedOn: parsed.data.incurredOn,
          dueOn,
          totalMinor: parsed.data.amount,
          notes: parsed.data.notes,
        })
        toast.success(
          t('workspace.extra.expensesDeep.addedToApToast'),
          t('workspace.extra.expensesDeep.queuedAsUnpaidDesc', {
            description: parsed.data.description,
          }),
        )
        void navigate(paths.payables)
      } catch (failure) {
        setErrors({ form: toErrorMessage(failure) })
      }
      return
    }

    setErrors({})

    try {
      const expense = await createExpense.mutateAsync(parsed.data)
      toast.success(t('workspace.extra.expensesDeep.costRecordedToast'), parsed.data.description)
      void navigate(expenseDetailPath(expense.id))
    } catch (failure) {
      setErrors({ form: toErrorMessage(failure) })
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link
          to={paths.expenses}
          className="text-ink-muted hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem]"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          {t('workspace.extra.expensesDeep.expensesBackLink')}
        </Link>
      </div>

      <PageHeader
        title={t('workspace.extra.expensesDeep.recordCostBtn')}
        description={t('workspace.extra.expensesDeep.recordCostPageDesc')}
      />

      <div className="space-y-4">
        <ExpenseForm
          values={values}
          onChange={(patch) => setValues((current) => ({ ...current, ...patch }))}
          errors={errors}
          categories={categories}
          canManageVendors={canManageVendors}
          locale={locale}
          agencyCurrency={organization.default_currency}
          countryCode={organization.country_code}
          taxEnabled={isAgencyTaxEnabled(settingsQuery.data)}
          defaultTaxLabel={settingsQuery.data?.tax_label ?? null}
          {...(canCreatePayable
            ? {
                payable: {
                  status: paymentStatus,
                  dueOn: payableDueOn,
                  payeeName: payablePayeeName,
                  onChange: (patch) => {
                    if (patch.status !== undefined) setPaymentStatus(patch.status)
                    if (patch.dueOn !== undefined) setPayableDueOn(patch.dueOn)
                    if (patch.payeeName !== undefined) setPayablePayeeName(patch.payeeName)
                  },
                },
              }
            : {})}
          {...(prefill ? { lockedRelation: prefill.allocation as 'vehicle' | 'rental' } : {})}
        />

        <div className="border-line flex flex-wrap items-center justify-end gap-2 border-t pt-4">
          <ButtonLink variant="ghost" to={paths.expenses}>
            {t('workspace.extra.expensesDeep.cancelBtn')}
          </ButtonLink>
          <Button
            variant="primary"
            leadingIcon={<Check />}
            onClick={() => void submit()}
            isLoading={createExpense.isPending || createApBill.isPending}
          >
            {paymentStatus === 'unpaid' && canCreatePayable
              ? t('workspace.extra.expensesDeep.addToPayablesBtn')
              : t('workspace.extra.expensesDeep.recordCostBtn')}
          </Button>
        </div>

        <p className="text-ink-subtle text-[0.75rem]">
          {paymentStatus === 'unpaid' && canCreatePayable
            ? t('workspace.extra.expensesDeep.unpaidApHint')
            : t('workspace.extra.expensesDeep.attachReceiptsNextHint')}
        </p>
      </div>
    </div>
  )
}
