import { TriangleAlert } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { expenseDetailPath } from '@/app/routes/paths'
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  Select,
  Switch,
  Textarea,
} from '@/components/ui'
import { formatDate } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import {
  formatCurrencyZeroPlaceholder,
  formatMoney,
  getCurrencySymbol,
  minorToDecimalString,
  parseMoneyToMinor,
} from '@/lib/money/money'
import { computeTaxBreakdown, resolveDefaultTaxLabel, shouldSplitIndiaGst } from '@/lib/money/tax'
import { cn } from '@/lib/utils/cn'
import type { ExpenseCategoryRecord, ExpenseVendor } from '@/types/database'

import { ALLOCATION_HINTS, ALLOCATION_LABELS, EXPENSE_ALLOCATIONS } from '../allocation'
import { formatTaxRate, parseTaxRatePercent, taxFromGross } from '../money'
import { useDuplicateExpenses, useRentalOptions, useVehicleOptions } from '../queries'
import { PAYMENT_METHOD_LABELS, PAYMENT_METHOD_VALUES, type ExpenseFormInput } from '../schemas'
import { VendorPicker } from './VendorPicker'

export interface ExpensePayableState {
  readonly status: 'paid' | 'unpaid'
  readonly dueOn: string
  readonly payeeName: string
  readonly onChange: (patch: {
    status?: 'paid' | 'unpaid'
    dueOn?: string
    payeeName?: string
  }) => void
}

export interface ExpenseFormProps {
  values: ExpenseFormInput
  onChange: (patch: Partial<ExpenseFormInput>) => void
  errors: Record<string, string>
  categories: readonly ExpenseCategoryRecord[]
  currentVendor?: ExpenseVendor | null
  canManageVendors: boolean
  locale: string
  agencyCurrency?: string | null
  countryCode?: string | null
  /** Whether tax is enabled in agency settings. Defaults true for isolated unit tests. */
  taxEnabled?: boolean
  defaultTaxLabel?: string | null
  /** Optional paid/unpaid switch when creating a cost that may route to Accounts Payable. */
  payable?: ExpensePayableState
  /** Excluded from the duplicate check when editing, so it cannot match itself. */
  editingExpenseId?: string
  /** Locks the relation when the form was opened from a vehicle or a rental. */
  lockedRelation?: 'vehicle' | 'rental' | null
}

/**
 * Recording what the agency spent.
 *
 * Four groups, in the order a person reads a receipt: what it cost, what kind
 * of cost it is, who was paid, and the paperwork. Only the selector the chosen
 * allocation actually needs is shown — asking which vehicle an office rent
 * belongs to is a question with no answer.
 *
 * Nothing optional is required. A legitimate cost can be recorded with a date,
 * a description, an amount and a category; the tax, the supplier, the reference
 * and the receipt are all things an agency may or may not have.
 */
export function ExpenseForm({
  values,
  onChange,
  errors,
  categories,
  currentVendor,
  canManageVendors,
  locale,
  agencyCurrency,
  countryCode,
  taxEnabled = true,
  defaultTaxLabel,
  payable,
  editingExpenseId,
  lockedRelation,
}: ExpenseFormProps) {
  const { t } = useAppTranslation()
  const [showTax, setShowTax] = useState(() => values.taxAmount !== '' && values.taxAmount !== '0')
  const isUnpaid = payable?.status === 'unpaid'

  const currency = values.currency || agencyCurrency || 'USD'
  const showCurrencySelector =
    !agencyCurrency ||
    (Boolean(editingExpenseId) &&
      Boolean(values.currency) &&
      values.currency.toUpperCase() !== agencyCurrency.toUpperCase())
  const currencySymbol = getCurrencySymbol(currency, locale)
  const currencyOptions = useMemo(() => {
    const codes = Array.from(
      new Set([
        ...(agencyCurrency ? [agencyCurrency.toUpperCase()] : []),
        ...(values.currency ? [values.currency.toUpperCase()] : []),
        'INR',
        'OMR',
        'USD',
        'EUR',
        'GBP',
        'AED',
        'SAR',
        'KWD',
        'BHD',
        'QAR',
        'SGD',
      ]),
    )
    return codes.map((code) => ({ value: code, label: code }))
  }, [agencyCurrency, values.currency])
  const amountMinor = parseMoneyToMinor(values.amount || '0', currency) ?? 0
  const taxMinor = parseMoneyToMinor(values.taxAmount || '0', currency) ?? 0
  const netMinor = Math.max(0, amountMinor - taxMinor)
  const resolvedTaxLabel = values.taxLabel || resolveDefaultTaxLabel(countryCode, defaultTaxLabel)
  const taxBreakdown =
    taxMinor > 0
      ? computeTaxBreakdown({
          taxMinor,
          taxRateBps: values.taxRateBps ?? 0,
          taxLabel: resolvedTaxLabel,
          countryCode,
        })
      : []

  const selectedCategory = categories.find((category) => category.id === values.categoryId)

  // Only the relation the allocation needs is fetched, and only once the
  // allocation asks for it. Both read the whole set rather than a page: a
  // hundred-and-fiftieth car missing from the selector is a car whose costs
  // cannot be recorded at all.
  const vehiclesQuery = useVehicleOptions(values.allocation === 'vehicle')
  const rentalsQuery = useRentalOptions(values.allocation === 'rental')

  /**
   * A cost that looks like one already recorded.
   *
   * Asked only when there is something real to match on — a supplier plus
   * either a document number or an amount and a date. It warns; the desk
   * decides. Agencies buy the same thing twice.
   */
  const duplicateProbe = useMemo(
    () => ({
      vendorId: values.vendorId === '' ? null : (values.vendorId ?? null),
      reference: values.reference === '' ? null : (values.reference ?? null),
      amountMinor: amountMinor > 0 ? amountMinor : null,
      currency,
      incurredOn: values.incurredOn || null,
      ...(editingExpenseId ? { excludeExpenseId: editingExpenseId } : {}),
    }),
    [values.vendorId, values.reference, values.incurredOn, amountMinor, currency, editingExpenseId],
  )

  const duplicatesQuery = useDuplicateExpenses(
    duplicateProbe,
    Boolean(duplicateProbe.vendorId) &&
      (Boolean(duplicateProbe.reference) ||
        (duplicateProbe.amountMinor !== null && Boolean(duplicateProbe.incurredOn))),
  )
  const duplicates = duplicatesQuery.data ?? []

  const applyRate = (input: string) => {
    const bps = parseTaxRatePercent(input)
    onChange({ taxRateBps: bps })
    if (bps !== null && bps > 0 && amountMinor > 0) {
      // Gross includes the tax, so the tax inside it is gross × r / (1 + r).
      const implied = taxFromGross(amountMinor, bps)
      onChange({
        taxRateBps: bps,
        taxAmount: minorToDecimalString(implied, currency),
      })
    }
  }

  return (
    <div className="space-y-4">
      {/* ------------------------------------------------------------- cost */}
      <Card>
        <CardHeader
          title={t('workspace.extra.expensesDeep.theCostTitle')}
          description={t('workspace.extra.expensesDeep.theCostDesc')}
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
            <Field
              label={t('workspace.extra.expensesDeep.dateIncurredLabel')}
              required
              hint={t('workspace.extra.expensesDeep.dateIncurredHint')}
              {...(errors.incurredOn ? { error: errors.incurredOn } : {})}
            >
              <Input
                type="date"
                value={values.incurredOn}
                onChange={(event) => onChange({ incurredOn: event.target.value })}
              />
            </Field>

            <Field
              label={t('workspace.extra.expensesDeep.whatWasItForLabel')}
              required
              {...(errors.description ? { error: errors.description } : {})}
            >
              <Input
                value={values.description}
                onChange={(event) => onChange({ description: event.target.value })}
                maxLength={500}
                placeholder={t('workspace.extra.expensesDeep.frontBrakePadsPlaceholder')}
              />
            </Field>
          </div>

          <div
            className={showCurrencySelector ? 'grid gap-4 sm:grid-cols-[1fr_8rem]' : 'grid gap-4'}
          >
            <Field
              label={
                isUnpaid
                  ? t('workspace.extra.expensesDeep.amountDueBilledLabel')
                  : t('workspace.extra.expensesDeep.amountPaidLabel')
              }
              required
              hint={
                isUnpaid
                  ? t('workspace.extra.expensesDeep.amountDueHint')
                  : t('workspace.extra.expensesDeep.amountPaidHint')
              }
              {...(errors.amount ? { error: errors.amount } : {})}
            >
              <Input
                value={values.amount}
                inputMode="decimal"
                prefix={currencySymbol}
                numeric
                onChange={(event) => onChange({ amount: event.target.value })}
                placeholder={formatCurrencyZeroPlaceholder(currency)}
              />
            </Field>

            {showCurrencySelector ? (
              <Field
                label={t('workspace.extra.expensesDeep.currencyLabel')}
                required
                hint={
                  agencyCurrency && values.currency && values.currency !== agencyCurrency
                    ? t('workspace.extra.expensesDeep.excludedFromPnlHint', {
                        currency: agencyCurrency,
                      })
                    : undefined
                }
                {...(errors.currency ? { error: errors.currency } : {})}
              >
                <Select
                  value={currency}
                  onChange={(event) => onChange({ currency: event.target.value.toUpperCase() })}
                  options={currencyOptions}
                />
              </Field>
            ) : null}
          </div>

          {taxEnabled ? (
            <label className="border-line bg-surface-muted/40 flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-md border px-3 py-2">
              <span className="text-ink text-[0.8125rem] font-medium">
                {t('workspace.extra.expensesDeep.recordTaxOnThisLabel')}
              </span>
              <Switch
                checked={showTax}
                onChange={(event) => {
                  const next = event.target.checked
                  setShowTax(next)
                  if (next && !values.taxLabel?.trim()) {
                    onChange({ taxLabel: resolveDefaultTaxLabel(countryCode, defaultTaxLabel) })
                  }
                }}
              />
            </label>
          ) : null}

          {showTax ? (
            <div className="border-line bg-surface-muted space-y-3 rounded-md border p-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field
                  label={t('workspace.extra.expensesDeep.rateLabel')}
                  hint={t('workspace.extra.expensesDeep.rateOptionalHint')}
                >
                  <Input
                    value={values.taxRateBps === null ? '' : String(values.taxRateBps / 100)}
                    inputMode="decimal"
                    placeholder={countryCode === 'IN' ? '18' : countryCode === 'OM' ? '5' : '20'}
                    onChange={(event) => applyRate(event.target.value)}
                  />
                </Field>

                <Field
                  label={t('workspace.extra.expensesDeep.taxIncludedLabel')}
                  {...(errors.taxAmount ? { error: errors.taxAmount } : {})}
                >
                  <Input
                    value={values.taxAmount}
                    inputMode="decimal"
                    prefix={currencySymbol}
                    numeric
                    onChange={(event) => onChange({ taxAmount: event.target.value })}
                    placeholder={formatCurrencyZeroPlaceholder(currency)}
                  />
                </Field>

                <Field
                  label={t('workspace.extra.expensesDeep.taxCalledLabel')}
                  hint={
                    shouldSplitIndiaGst({
                      countryCode,
                      taxLabel: values.taxLabel || defaultTaxLabel,
                    })
                      ? t('workspace.extra.expensesDeep.gstSplitsCgstSgstHint')
                      : t('workspace.extra.expensesDeep.vatGstTvaPlaceholder')
                  }
                >
                  <Input
                    value={values.taxLabel ?? ''}
                    placeholder={resolveDefaultTaxLabel(countryCode, defaultTaxLabel)}
                    onChange={(event) => onChange({ taxLabel: event.target.value })}
                    maxLength={40}
                  />
                </Field>
              </div>

              <p className="text-ink-muted text-[0.75rem]">
                {t('workspace.extra.expensesDeep.taxSummaryPrefix', {
                  amount: formatMoney(amountMinor, currency, { locale }),
                })}
                {t('workspace.extra.expensesDeep.taxSummaryBeforeTax', {
                  amount: formatMoney(netMinor, currency, { locale }),
                  label: resolvedTaxLabel,
                })}
                {taxBreakdown.length > 0
                  ? ` · ${taxBreakdown
                      .map(
                        (line) =>
                          `${formatMoney(line.amountMinor, currency, { locale })} ${line.label}${line.rateBps > 0 ? ` (${line.rateText})` : ''}`,
                      )
                      .join(' + ')}`
                  : t('workspace.extra.expensesDeep.taxSummaryFlatTax', {
                      amount: formatMoney(taxMinor, currency, { locale }),
                      rateSuffix: values.taxRateBps
                        ? t('workspace.extra.expensesDeep.taxSummaryAtRate', {
                            rate: formatTaxRate(values.taxRateBps),
                          })
                        : '',
                    })}
                {t('workspace.extra.expensesDeep.taxSummaryGrossFooter')}
              </p>
            </div>
          ) : null}
        </CardBody>
      </Card>

      {/* --------------------------------------------------- classification */}
      <Card>
        <CardHeader
          title={t('workspace.extra.expensesDeep.whatItBelongsToTitle')}
          description={t('workspace.extra.expensesDeep.whatItBelongsToDesc')}
        />
        <CardBody className="space-y-4">
          <Field
            label={t('workspace.extra.expensesDeep.categoryLabel')}
            required
            {...(errors.categoryId ? { error: errors.categoryId } : {})}
          >
            <Select
              value={values.categoryId}
              placeholder={t('workspace.extra.expensesDeep.chooseCategoryPlaceholder')}
              onChange={(event) => {
                const next = categories.find((category) => category.id === event.target.value)
                onChange({
                  categoryId: event.target.value,
                  // The category suggests where this kind of cost usually goes;
                  // the desk may still say otherwise.
                  ...(next?.default_allocation && !lockedRelation
                    ? { allocation: next.default_allocation }
                    : {}),
                })
              }}
              options={categories.map((category) => ({
                value: category.id,
                label: category.name,
              }))}
            />
          </Field>

          <fieldset disabled={Boolean(lockedRelation)}>
            <legend className="text-ink mb-1.5 block text-[0.8125rem] leading-5 font-medium">
              {t('workspace.extra.expensesDeep.belongsToLabel')}
              <span className="text-critical-600 ms-0.5" aria-hidden="true">
                *
              </span>
            </legend>

            <div className="grid gap-2 sm:grid-cols-3">
              {EXPENSE_ALLOCATIONS.map((allocation) => {
                const isActive = values.allocation === allocation
                return (
                  <button
                    key={allocation}
                    type="button"
                    onClick={() => onChange({ allocation })}
                    aria-pressed={isActive}
                    disabled={Boolean(lockedRelation)}
                    className={cn(
                      'border-line rounded-md border px-3 py-2.5 text-start transition-colors',
                      'focus-visible:outline-brand-500 focus-visible:outline-2 focus-visible:outline-offset-1',
                      'disabled:cursor-not-allowed disabled:opacity-60',
                      isActive
                        ? 'border-brand-400 bg-brand-50/60'
                        : 'hover:border-line-strong bg-surface',
                    )}
                  >
                    <span
                      className={cn(
                        'block text-[0.8125rem] font-medium',
                        isActive ? 'text-brand-700' : 'text-ink',
                      )}
                    >
                      {ALLOCATION_LABELS[allocation]}
                    </span>
                    <span className="text-ink-subtle mt-0.5 block text-xs">
                      {ALLOCATION_HINTS[allocation]}
                    </span>
                  </button>
                )
              })}
            </div>
          </fieldset>

          {lockedRelation ? (
            <p className="text-ink-subtle text-[0.75rem]">
              {t('workspace.extra.expensesDeep.lockedRelationHint', {
                source:
                  lockedRelation === 'vehicle'
                    ? t('workspace.extra.expensesDeep.openedFromVehicle')
                    : t('workspace.extra.expensesDeep.openedFromRental'),
              })}
            </p>
          ) : null}

          {/* Only the selector the allocation actually needs. */}
          {values.allocation === 'vehicle' ? (
            <Field
              label={t('workspace.extra.expensesDeep.vehicleLabel')}
              required
              {...(errors.vehicleId ? { error: errors.vehicleId } : {})}
            >
              <Select
                value={values.vehicleId ?? ''}
                placeholder={t('workspace.extra.expensesDeep.chooseVehiclePlaceholder')}
                disabled={lockedRelation === 'vehicle'}
                onChange={(event) => onChange({ vehicleId: event.target.value })}
                options={(vehiclesQuery.data ?? []).map((vehicle) => ({
                  value: vehicle.id,
                  label: `${vehicle.make} ${vehicle.model} · ${vehicle.registration_plate}${
                    vehicle.archived_at ? t('workspace.extra.expensesDeep.retiredParenSuffix') : ''
                  }`,
                }))}
              />
            </Field>
          ) : null}

          {values.allocation === 'rental' ? (
            <Field
              label={t('workspace.extra.expensesDeep.rentalLabel')}
              required
              hint={t('workspace.extra.expensesDeep.rentalVehicleFollowsHint')}
              {...(errors.rentalId ? { error: errors.rentalId } : {})}
            >
              <Select
                value={values.rentalId ?? ''}
                placeholder={t('workspace.extra.expensesDeep.chooseRentalPlaceholder')}
                disabled={lockedRelation === 'rental'}
                onChange={(event) => onChange({ rentalId: event.target.value })}
                options={(rentalsQuery.data ?? []).map((rental) => ({
                  value: rental.id,
                  label: `${rental.reference} · ${formatDate(new Date(rental.starts_at), {
                    locale,
                    timeZone: 'UTC',
                  })}`,
                }))}
              />
            </Field>
          ) : null}

          {selectedCategory?.default_allocation &&
          selectedCategory.default_allocation !== values.allocation ? (
            <p className="text-ink-subtle text-[0.75rem]">
              {t('workspace.extra.expensesDeep.categoryUsuallyBelongsHint', {
                category: selectedCategory.name,
                defaultAllocation:
                  ALLOCATION_LABELS[selectedCategory.default_allocation].toLowerCase(),
                chosenAllocation: ALLOCATION_LABELS[values.allocation].toLowerCase(),
              })}
            </p>
          ) : null}
        </CardBody>
      </Card>

      {/* ------------------------------------------------- vendor / payment */}
      <Card>
        <CardHeader
          title={
            isUnpaid
              ? t('workspace.extra.expensesDeep.payableAndSupplierTitle')
              : t('workspace.extra.expensesDeep.whoWasPaidTitle')
          }
          description={
            isUnpaid
              ? t('workspace.extra.expensesDeep.payableInApDesc')
              : t('workspace.extra.expensesDeep.allOptionalDesc')
          }
        />
        <CardBody className="space-y-4">
          {payable ? (
            <fieldset>
              <legend className="text-ink mb-1.5 block text-[0.8125rem] leading-5 font-medium">
                {t('workspace.extra.expensesDeep.paymentStatusLegend')}
              </legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {(
                  [
                    {
                      value: 'paid' as const,
                      label: t('workspace.extra.expensesDeep.paidOptionLabel'),
                      hint: t('workspace.extra.expensesDeep.paidOptionHint'),
                    },
                    {
                      value: 'unpaid' as const,
                      label: t('workspace.extra.expensesDeep.unpaidPayableLabel'),
                      hint: t('workspace.extra.expensesDeep.unpaidPayableHint'),
                    },
                  ] as const
                ).map((option) => {
                  const isActive = payable.status === option.value
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => payable.onChange({ status: option.value })}
                      aria-pressed={isActive}
                      className={cn(
                        'border-line rounded-md border px-3 py-2.5 text-start transition-colors',
                        'focus-visible:outline-brand-500 focus-visible:outline-2 focus-visible:outline-offset-1',
                        isActive
                          ? 'border-brand-400 bg-brand-50/60'
                          : 'hover:border-line-strong bg-surface',
                      )}
                    >
                      <span
                        className={cn(
                          'block text-[0.8125rem] font-medium',
                          isActive ? 'text-brand-700' : 'text-ink',
                        )}
                      >
                        {option.label}
                      </span>
                      <span className="text-ink-subtle mt-0.5 block text-xs">{option.hint}</span>
                    </button>
                  )
                })}
              </div>
            </fieldset>
          ) : null}

          <VendorPicker
            value={values.vendorId ?? ''}
            onChange={(vendorId) => onChange({ vendorId })}
            canCreate={canManageVendors}
            currentVendor={currentVendor ?? null}
          />

          <div className="grid gap-4 sm:grid-cols-2">
            {isUnpaid && payable ? (
              <Field
                label={t('workspace.extra.expensesDeep.dueDateLabel')}
                required
                {...(errors.dueOn ? { error: errors.dueOn } : {})}
              >
                <Input
                  type="date"
                  value={payable.dueOn}
                  onChange={(event) => payable.onChange({ dueOn: event.target.value })}
                />
              </Field>
            ) : (
              <Field label={t('workspace.extra.expensesDeep.paidByLabel')}>
                <Select
                  value={values.paymentMethod ?? ''}
                  onChange={(event) => onChange({ paymentMethod: event.target.value })}
                  options={[
                    { value: '', label: t('workspace.extra.expensesDeep.notRecordedOption') },
                    ...PAYMENT_METHOD_VALUES.map((method) => ({
                      value: method,
                      label: PAYMENT_METHOD_LABELS[method],
                    })),
                  ]}
                />
              </Field>
            )}

            <Field label={t('workspace.extra.expensesDeep.invoiceReceiptNumberLabel')}>
              <Input
                value={values.reference ?? ''}
                onChange={(event) => onChange({ reference: event.target.value })}
                maxLength={96}
                placeholder="INV-2026-0184"
              />
            </Field>
          </div>

          {isUnpaid && payable ? (
            <Field
              label={t('workspace.extra.expensesDeep.payeeNameNoSupplierLabel')}
              hint={t('workspace.extra.expensesDeep.payeeNameNoSupplierHint')}
              {...(errors.payeeName ? { error: errors.payeeName } : {})}
            >
              <Input
                value={payable.payeeName}
                onChange={(event) => payable.onChange({ payeeName: event.target.value })}
                maxLength={160}
                placeholder={t('workspace.extra.expensesDeep.payeeExamplesPlaceholder')}
              />
            </Field>
          ) : null}

          {duplicates.length > 0 ? (
            <Alert
              tone={duplicates[0]?.match_strength === 'strong' ? 'caution' : 'info'}
              title={
                duplicates[0]?.match_strength === 'strong'
                  ? t('workspace.extra.expensesDeep.mayAlreadyBeRecordedTitle')
                  : t('workspace.extra.expensesDeep.somethingSimilarOnFileTitle')
              }
            >
              <ul className="mt-1 space-y-1">
                {duplicates.slice(0, 3).map((duplicate) => (
                  <li key={duplicate.expense_id} className="text-[0.8125rem]">
                    <Link
                      to={expenseDetailPath(duplicate.expense_id)}
                      className="underline underline-offset-2"
                    >
                      {duplicate.description ?? t('workspace.extra.expensesDeep.untitledCost')}
                    </Link>{' '}
                    · {formatMoney(duplicate.amount_minor, duplicate.currency, { locale })} ·{' '}
                    {formatDate(new Date(`${duplicate.incurred_on}T00:00:00Z`), {
                      locale,
                      timeZone: 'UTC',
                    })}{' '}
                    <span className="opacity-80">({duplicate.match_reason})</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[0.75rem] opacity-90">
                {t('workspace.extra.expensesDeep.secondCostNotBlockedNote')}
              </p>
            </Alert>
          ) : null}
        </CardBody>
      </Card>

      {/* ------------------------------------------------------ paperwork */}
      <Card>
        <CardHeader
          title={t('workspace.extra.expensesDeep.notesLabel')}
          description={t('workspace.extra.expensesDeep.receiptsAttachedAfterSaveDesc')}
        />
        <CardBody className="space-y-4">
          <Field label={t('workspace.extra.expensesDeep.notesLabel')}>
            <Textarea
              value={values.notes ?? ''}
              rows={3}
              maxLength={2000}
              onChange={(event) => onChange({ notes: event.target.value })}
            />
          </Field>

          {values.allocation === 'vehicle' ? (
            <Field
              label={t('workspace.extra.expensesDeep.odometerAtTimeLabel')}
              hint={t('workspace.extra.expensesDeep.odometerAtTimeHint')}
              {...(errors.odometer ? { error: errors.odometer } : {})}
            >
              <Input
                value={values.odometer ?? ''}
                inputMode="numeric"
                onChange={(event) => onChange({ odometer: event.target.value })}
              />
            </Field>
          ) : null}
        </CardBody>
      </Card>

      {errors.form ? (
        <Alert tone="critical" title={t('workspace.extra.expensesDeep.costNotSavedTitle')}>
          <span className="flex items-start gap-2">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {errors.form}
          </span>
        </Alert>
      ) : null}
    </div>
  )
}
