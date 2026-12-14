import { ArrowLeft } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from '@/components/ui'
import { useDrivers } from '@/features/drivers/queries'
import { VendorPicker } from '@/features/expenses/components/VendorPicker'
import {
  useExpenseCategories,
  useExpenseVendors,
  useVehicleOptions,
} from '@/features/expenses/queries'
import { useApBill, useCreateApBill, useUpdateApBill } from '@/features/finance/queries'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { toIsoDateInTimeZone } from '@/lib/datetime/timezone'
import { useAppTranslation } from '@/lib/i18n/i18n'
import {
  formatCurrencyZeroPlaceholder,
  getCurrencySymbol,
  minorToDecimalString,
  parseMoneyToMinor,
} from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { ApBill } from '@/types/database'

interface BillFormValues {
  vendorId: string
  payeeName: string
  billNumber: string
  description: string
  categoryId: string
  vehicleId: string
  driverId: string
  issuedOn: string
  dueOn: string
  total: string
  notes: string
}

function emptyBillForm(today: string): BillFormValues {
  return {
    vendorId: '',
    payeeName: '',
    billNumber: '',
    description: '',
    categoryId: '',
    vehicleId: '',
    driverId: '',
    issuedOn: today,
    dueOn: today,
    total: '',
    notes: '',
  }
}

function billToForm(bill: ApBill, currency: string): BillFormValues {
  return {
    vendorId: bill.vendor_id ?? '',
    payeeName: bill.payee_name,
    billNumber: bill.bill_number ?? '',
    description: bill.description,
    categoryId: bill.category_id ?? '',
    vehicleId: bill.vehicle_id ?? '',
    driverId: bill.driver_id ?? '',
    issuedOn: bill.issued_on,
    dueOn: bill.due_on,
    total: minorToDecimalString(bill.total_minor, currency),
    notes: bill.notes ?? '',
  }
}

function PayableFormBody({ existing }: { existing: ApBill | null }) {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const locale = activeLocale || organization.locale
  const navigate = useNavigate()
  const toast = useToast()
  const canCreateVendor = usePermission('expenseVendors.manage')
  const createBill = useCreateApBill()
  const updateBill = useUpdateApBill()

  const vendorsQuery = useExpenseVendors()
  const categoriesQuery = useExpenseCategories()
  const vehiclesQuery = useVehicleOptions(true)
  const driversQuery = useDrivers()

  const currency = existing?.currency ?? organization.default_currency
  const [form, setForm] = useState<BillFormValues>(() =>
    existing
      ? billToForm(existing, currency)
      : emptyBillForm(toIsoDateInTimeZone(new Date(), organization.time_zone)),
  )
  const [error, setError] = useState<string | null>(null)

  const vendors = vendorsQuery.data ?? []
  const categories = categoriesQuery.data ?? []
  const vehicles = vehiclesQuery.data ?? []
  const drivers = driversQuery.data ?? []
  const currentVendor = existing?.vendor_id
    ? (vendors.find((v) => v.id === existing.vendor_id) ?? null)
    : null
  const isSaving = createBill.isPending || updateBill.isPending

  const onVendorChange = (vendorId: string) => {
    const matched = vendors.find((v) => v.id === vendorId)
    setForm((prev) => ({
      ...prev,
      vendorId,
      payeeName: matched ? matched.name : prev.payeeName,
    }))
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)

    const payeeName = form.payeeName.trim()
    const description = form.description.trim()
    if (!payeeName) {
      setError(t('workspace.extra.financePagesDeep.enterPayeeNameError'))
      return
    }
    if (!description) {
      setError(t('workspace.extra.financePagesDeep.describeBillError'))
      return
    }
    if (!form.issuedOn || !form.dueOn || form.dueOn < form.issuedOn) {
      setError(t('workspace.extra.financePagesDeep.billDueAfterIssueError'))
      return
    }
    const totalMinor = parseMoneyToMinor(form.total, currency)
    if (totalMinor === null || totalMinor <= 0) {
      setError(t('workspace.extra.financePagesDeep.billTotalPositiveError'))
      return
    }
    if (existing && totalMinor < existing.amount_paid_minor) {
      setError(t('workspace.extra.financePagesDeep.billTotalBelowPaidError'))
      return
    }

    const input = {
      vendorId: form.vendorId || null,
      driverId: form.driverId || null,
      vehicleId: form.vehicleId || null,
      categoryId: form.categoryId || null,
      payeeName,
      billNumber: form.billNumber.trim() || null,
      description,
      currency,
      issuedOn: form.issuedOn,
      dueOn: form.dueOn,
      totalMinor,
      notes: form.notes.trim() || null,
    }

    try {
      if (existing) {
        await updateBill.mutateAsync({ billId: existing.id, input })
        toast.success(
          t('workspace.extra.financePagesDeep.billUpdatedToast'),
          t('workspace.extra.financePagesDeep.billSavedDesc', { payee: payeeName }),
        )
      } else {
        await createBill.mutateAsync(input)
        toast.success(
          t('workspace.extra.financePagesDeep.payableBillAddedToast'),
          t('workspace.extra.financePagesDeep.billAddedToApDesc', { payee: payeeName }),
        )
      }
      void navigate(paths.payables, { replace: true })
    } catch (cause) {
      setError(toErrorMessage(cause))
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-6">
      {error ? <Alert tone="critical">{error}</Alert> : null}

      <Card>
        <CardHeader
          title={t('workspace.extra.financeUi.payeeAndSupplier')}
          description={t('workspace.extra.financeUi.payeeAndSupplierDesc')}
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('workspace.extra.financeUi.vendorOptional')}>
              <VendorPicker
                value={form.vendorId}
                onChange={onVendorChange}
                canCreate={canCreateVendor}
                currentVendor={currentVendor}
              />
            </Field>
            <Field label={t('workspace.extra.financeUi.payeeName')} required>
              <Input
                autoFocus
                maxLength={160}
                value={form.payeeName}
                onChange={(e) => setForm((f) => ({ ...f, payeeName: e.target.value }))}
                placeholder={t('workspace.extra.financeUi.payeePlaceholder')}
              />
            </Field>
          </div>
          <Field label={t('workspace.extra.financeUi.descriptionLabel')} required>
            <Input
              maxLength={500}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder={t('workspace.extra.financePagesDeep.billDescPlaceholder')}
            />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t('workspace.extra.financeUi.datesAndAmount')} />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t('workspace.extra.financeUi.billInvoiceNumber')}>
              <Input
                maxLength={80}
                value={form.billNumber}
                onChange={(e) => setForm((f) => ({ ...f, billNumber: e.target.value }))}
                placeholder="INV-2026-041"
              />
            </Field>
            <Field label={t('workspace.extra.financeUi.billDate')} required>
              <Input
                type="date"
                value={form.issuedOn}
                onChange={(e) => setForm((f) => ({ ...f, issuedOn: e.target.value }))}
              />
            </Field>
            <Field label={t('workspace.extra.financeUi.dueDate')} required>
              <Input
                type="date"
                value={form.dueOn}
                onChange={(e) => setForm((f) => ({ ...f, dueOn: e.target.value }))}
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={t('workspace.extra.financePagesDeep.billTotalLabel', { currency })}
              required
            >
              <Input
                inputMode="decimal"
                prefix={getCurrencySymbol(currency, locale)}
                placeholder={formatCurrencyZeroPlaceholder(currency)}
                value={form.total}
                onChange={(e) => setForm((f) => ({ ...f, total: e.target.value }))}
              />
            </Field>
            <Field label={t('workspace.extra.financePagesDeep.categoryLabel')}>
              <Select
                value={form.categoryId}
                options={[
                  { value: '', label: t('workspace.extra.financePagesDeep.uncategorizedOption') },
                  ...categories.map((c) => ({ value: c.id, label: c.name })),
                ]}
                onChange={(e) => setForm((f) => ({ ...f, categoryId: e.target.value }))}
              />
            </Field>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={t('workspace.extra.financePagesDeep.allocationAndNotesTitle')}
          description={t('workspace.extra.financePagesDeep.allocationAndNotesDesc')}
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('workspace.extra.financePagesDeep.linkedVehicleOptional')}>
              <Select
                value={form.vehicleId}
                options={[
                  { value: '', label: t('workspace.extra.financePagesDeep.noneOption') },
                  ...vehicles.map((v) => ({
                    value: v.id,
                    label: `${v.registration_plate} · ${v.make} ${v.model}`,
                  })),
                ]}
                onChange={(e) => setForm((f) => ({ ...f, vehicleId: e.target.value }))}
              />
            </Field>
            <Field label={t('workspace.extra.financePagesDeep.linkedDriverOptional')}>
              <Select
                value={form.driverId}
                options={[
                  { value: '', label: t('workspace.extra.financePagesDeep.noneOption') },
                  ...drivers.map((d) => ({ value: d.id, label: d.full_name })),
                ]}
                onChange={(e) =>
                  setForm((f) => {
                    const matched = drivers.find((d) => d.id === e.target.value)
                    return {
                      ...f,
                      driverId: e.target.value,
                      payeeName: !f.payeeName && matched ? matched.full_name : f.payeeName,
                    }
                  })
                }
              />
            </Field>
          </div>

          <Field label={t('workspace.extra.financePagesDeep.notesLabel')}>
            <Textarea
              rows={3}
              maxLength={2000}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
            />
          </Field>
        </CardBody>
      </Card>

      <div className="border-line flex items-center justify-end gap-2 border-t pt-4">
        <Button
          type="button"
          variant="ghost"
          onClick={() => void navigate(paths.payables)}
          disabled={isSaving}
        >
          {t('workspace.extra.financePagesDeep.cancelBtn')}
        </Button>
        <Button type="submit" variant="primary" isLoading={isSaving}>
          {existing
            ? t('workspace.extra.financePagesDeep.saveBillBtn')
            : t('workspace.extra.financePagesDeep.addBillBtn')}
        </Button>
      </div>
    </form>
  )
}

export function PayableFormPage() {
  const { t } = useAppTranslation()
  const { billId } = useParams<{ billId: string }>()
  const navigate = useNavigate()
  const isEdit = Boolean(billId)
  const billQuery = useApBill(billId)

  if (isEdit && billQuery.isPending) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-72 w-full" />
      </div>
    )
  }

  if (isEdit && (billQuery.isError || !billQuery.data)) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <Link
          to={paths.payables}
          className="text-ink-muted hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem]"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          {t('workspace.extra.financePagesDeep.accountsPayableBack')}
        </Link>
        <Card>
          <CardBody>
            <ErrorState
              error={billQuery.error}
              title={t('workspace.extra.financePagesDeep.payableLoadError')}
              onRetry={() => void billQuery.refetch()}
            />
            <div className="mt-4">
              <Button variant="secondary" onClick={() => void navigate(paths.payables)}>
                {t('workspace.extra.financePagesDeep.backToPayablesBtn')}
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>
    )
  }

  const existing = billQuery.data ?? null

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link
          to={paths.payables}
          className="text-ink-muted hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem]"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          {t('workspace.extra.financePagesDeep.accountsPayableBack')}
        </Link>
      </div>

      <PageHeader
        title={
          existing
            ? t('workspace.extra.financePagesDeep.editPayableTitle')
            : t('workspace.extra.financePagesDeep.newPayableTitle')
        }
        description={t('workspace.extra.financePagesDeep.payableFormDesc')}
      />

      <PayableFormBody key={existing?.id ?? 'new'} existing={existing} />
    </div>
  )
}
