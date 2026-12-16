import { ArrowLeft, Plus, RotateCcw, Trash2, UserCheck, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Button,
  ButtonLink,
  Card,
  CardBody,
  CardFooter,
  CardHeader,
  Field,
  Input,
  PageHeader,
  Select,
  type SelectOption,
  Skeleton,
  useToast,
} from '@/components/ui'
import {
  useCreateQuotation,
  useQuotation,
  useQuotationVehicleOptions,
  useUpdateQuotation,
} from '@/features/quotations/queries'
import {
  DEFAULT_QUOTATION_TERMS,
  calculateQuotationVehicleRateMinor,
  formatQuotationDate,
  formatQuotationPrice,
  parseQuotationItems,
  quotationFormSchema,
} from '@/features/quotations/schemas'
import { CustomerPicker } from '@/features/rentals/components/CustomerPicker'
import {
  useComplianceOptions,
  useOrganizationSettings,
  useShowArabicFields,
} from '@/features/workspace/useOrganizationSettings'
import { useOrganization } from '@/features/workspace/workspace-context'
import { getZonedParts } from '@/lib/datetime/timezone'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { minorToDecimalString, parseMoneyToMinor } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { CustomerDirectoryEntry, Quotation } from '@/types/database'

interface DraftItemRow {
  readonly key: string
  readonly vehicle_id: string | null
  readonly vehicle_model: string
  readonly unit: string
  readonly price_input: string
  readonly priceOverridden: boolean
}

const QUICK_UNIT_SUGGESTIONS = ['1 Day', '1 Week', '1 Month'] as const

function todayIsoInZone(timeZone: string): string {
  const parts = getZonedParts(new Date(), timeZone)
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`
}

function makeEmptyRow(index: number): DraftItemRow {
  return {
    key: `row-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    vehicle_id: null,
    vehicle_model: '',
    unit: '1 Month',
    price_input: '',
    priceOverridden: false,
  }
}

interface QuotationFormContentProps {
  readonly isEdit: boolean
  readonly quotationId?: string
  readonly initialQuotation: Quotation | null
  readonly defaultTerms: string
  readonly monthlyDays: number
}

function QuotationFormContent({
  isEdit,
  quotationId,
  initialQuotation,
  defaultTerms,
  monthlyDays,
}: QuotationFormContentProps) {
  const { t } = useAppTranslation()
  const navigate = useNavigate()
  const toast = useToast()

  const organization = useOrganization()
  const compliance = useComplianceOptions()
  const showArabicFields = useShowArabicFields()
  const vehiclesQuery = useQuotationVehicleOptions()

  const createQuotation = useCreateQuotation()
  const updateQuotation = useUpdateQuotation()

  const currency = initialQuotation?.currency ?? organization.default_currency
  const quoteDate = initialQuotation?.quote_date ?? todayIsoInZone(organization.time_zone)

  const initialItems = useMemo<DraftItemRow[]>(() => {
    if (!initialQuotation) return [makeEmptyRow(0)]
    const parsedItems = parseQuotationItems(initialQuotation.items)
    return parsedItems.length > 0
      ? parsedItems.map((item, idx) => ({
          key: `existing-${idx}`,
          vehicle_id: item.vehicle_id,
          vehicle_model: item.vehicle_model,
          unit: item.unit,
          price_input: minorToDecimalString(item.price_minor, initialQuotation.currency),
          priceOverridden: Boolean(item.vehicle_id),
        }))
      : [makeEmptyRow(0)]
  }, [initialQuotation])

  const [customerId, setCustomerId] = useState<string | null>(
    () => initialQuotation?.customer_id ?? null,
  )
  const [showCustomerPicker, setShowCustomerPicker] = useState(false)
  const [recipientName, setRecipientName] = useState(() => initialQuotation?.recipient_name ?? '')
  const [recipientNameAr, setRecipientNameAr] = useState(
    () => initialQuotation?.recipient_name_ar ?? '',
  )
  const [items, setItems] = useState<DraftItemRow[]>(initialItems)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const vehiclesList = vehiclesQuery.data

  const vehicleMap = useMemo(() => {
    const map = new Map<string, NonNullable<typeof vehiclesList>[number]>()
    for (const v of vehiclesList ?? []) {
      map.set(v.id, v)
    }
    return map
  }, [vehiclesList])

  const vehicleSelectOptions = useMemo<SelectOption[]>(() => {
    return [
      { value: '', label: t('workspace.extra.quotations.customVehicleOption') },
      ...(vehiclesList ?? []).map((v) => ({
        value: v.id,
        label: `${v.make} ${v.model} · ${v.registration_plate} (${currency} ${formatQuotationPrice(
          v.daily_rate_minor,
          currency,
        )}/d)`,
      })),
    ]
  }, [vehiclesList, currency, t])

  const handleSelectCustomer = (customer: CustomerDirectoryEntry) => {
    setCustomerId(customer.customer_id)
    setRecipientName(customer.display_name)
    if (customer.name_ar) {
      setRecipientNameAr(customer.name_ar)
    }
    setShowCustomerPicker(false)
  }

  const updateRow = (key: string, patch: Partial<DraftItemRow>) => {
    setItems((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)))
  }

  const computeAutoPriceInput = (vehicleId: string, unitText: string): string => {
    const vehicle = vehicleMap.get(vehicleId)
    if (!vehicle) return ''
    const minor = calculateQuotationVehicleRateMinor(vehicle, unitText, monthlyDays)
    return minor > 0 ? minorToDecimalString(minor, currency) : ''
  }

  const handleSelectVehicleForRow = (key: string, vehicleId: string) => {
    if (!vehicleId) {
      updateRow(key, { vehicle_id: null, priceOverridden: false })
      return
    }
    const found = vehicleMap.get(vehicleId)
    setItems((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row
        const autoPrice = computeAutoPriceInput(vehicleId, row.unit)
        return {
          ...row,
          vehicle_id: vehicleId,
          vehicle_model: found ? `${found.make} ${found.model}`.trim() : row.vehicle_model,
          price_input: autoPrice || row.price_input,
          priceOverridden: false,
        }
      }),
    )
  }

  const handleUnitChange = (key: string, nextUnit: string, forceRecalculate = false) => {
    setItems((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row
        if (row.vehicle_id && (forceRecalculate || !row.priceOverridden)) {
          const autoPrice = computeAutoPriceInput(row.vehicle_id, nextUnit)
          return {
            ...row,
            unit: nextUnit,
            price_input: autoPrice || row.price_input,
            priceOverridden: false,
          }
        }
        return { ...row, unit: nextUnit }
      }),
    )
  }

  const totalMinor = useMemo(
    () =>
      items.reduce((sum, row) => {
        const parsed = parseMoneyToMinor(row.price_input, currency)
        return sum + (parsed !== null && parsed > 0 ? parsed : 0)
      }, 0),
    [items, currency],
  )

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()

    const nextErrors: Record<string, string> = {}
    const normalizedItems = items.map((row, idx) => {
      const minor = parseMoneyToMinor(row.price_input, currency)
      if (minor === null || minor < 0) {
        nextErrors[`item_price_${idx}`] = t('workspace.extra.quotations.invalidPrice')
      }
      return {
        vehicle_id: row.vehicle_id,
        vehicle_model: row.vehicle_model.trim(),
        unit: row.unit.trim(),
        price_minor: minor ?? 0,
      }
    })

    const resolvedTerms = isEdit ? (initialQuotation?.terms ?? null) : defaultTerms || null
    const parsed = quotationFormSchema.safeParse({
      quotation_number: isEdit ? (initialQuotation?.quotation_number ?? '') : '',
      quote_date: quoteDate,
      customer_id: customerId,
      recipient_name: recipientName,
      recipient_name_ar: recipientNameAr.trim() ? recipientNameAr.trim() : null,
      currency,
      items: normalizedItems,
      terms: resolvedTerms,
      notes: initialQuotation?.notes ?? null,
    })

    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const [head, idx, field] = issue.path
        if (head === 'items' && typeof idx === 'number' && typeof field === 'string') {
          nextErrors[`item_${field}_${idx}`] = issue.message
        } else if (typeof head === 'string' && !nextErrors[head]) {
          nextErrors[head] = issue.message
        }
      }
    }

    if (Object.keys(nextErrors).length > 0 || !parsed.success) {
      setErrors(nextErrors)
      return
    }

    setErrors({})
    try {
      if (isEdit && quotationId && initialQuotation) {
        await updateQuotation.mutateAsync({
          id: quotationId,
          input: {
            quotation_number: initialQuotation.quotation_number,
            quote_date: quoteDate,
            customer_id: parsed.data.customer_id ?? null,
            recipient_name: parsed.data.recipient_name,
            recipient_name_ar: parsed.data.recipient_name_ar ?? null,
            currency,
            items: parsed.data.items.map((item) => ({
              vehicle_id: item.vehicle_id ?? null,
              vehicle_model: item.vehicle_model,
              unit: item.unit,
              price_minor: item.price_minor,
            })),
            terms: resolvedTerms,
            notes: initialQuotation.notes ?? null,
          },
        })
        toast.success(t('workspace.extra.quotations.updatedToast'))
      } else {
        await createQuotation.mutateAsync({
          quote_date: quoteDate,
          customer_id: parsed.data.customer_id ?? null,
          recipient_name: parsed.data.recipient_name,
          recipient_name_ar: parsed.data.recipient_name_ar ?? null,
          currency,
          items: parsed.data.items.map((item) => ({
            vehicle_id: item.vehicle_id ?? null,
            vehicle_model: item.vehicle_model,
            unit: item.unit,
            price_minor: item.price_minor,
          })),
          terms: resolvedTerms,
          notes: null,
        })
        toast.success(t('workspace.extra.quotations.createdToast'))
      }
      void navigate(paths.quotations)
    } catch (error) {
      toast.error(t('common.changeFailed'), toErrorMessage(error))
    }
  }

  const isSaving = createQuotation.isPending || updateQuotation.isPending

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader
        eyebrow={t('workspace.extra.quotations.title')}
        title={
          isEdit
            ? t('workspace.extra.quotations.editTitle')
            : t('workspace.extra.quotations.newQuotation')
        }
        description={
          isEdit && initialQuotation
            ? `${initialQuotation.quotation_number} · ${formatQuotationDate(initialQuotation.quote_date)} · ${currency}`
            : undefined
        }
        actions={
          <ButtonLink to={paths.quotations} variant="secondary" size="sm">
            <ArrowLeft className="size-4" />
            {t('workspace.extra.quotations.backToList')}
          </ButtonLink>
        }
      />

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 sm:space-y-6">
        <Card>
          <CardHeader
            title={t('workspace.extra.quotations.recipientHeading')}
            actions={
              <div className="flex items-center gap-2">
                {customerId ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setCustomerId(null)}
                  >
                    <X className="size-3.5" />
                    {t('workspace.extra.quotations.unlinkCustomer')}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setShowCustomerPicker((prev) => !prev)}
                >
                  <UserCheck className="size-3.5" />
                  {showCustomerPicker
                    ? t('common.cancel')
                    : t('workspace.extra.quotations.pickCustomer')}
                </Button>
              </div>
            }
          />
          <CardBody className="space-y-4">
            {showCustomerPicker ? (
              <div className="border-line bg-surface-muted/30 rounded-md border p-3">
                <CustomerPicker
                  selectedIds={customerId ? [customerId] : []}
                  compliance={compliance}
                  onSelect={handleSelectCustomer}
                />
              </div>
            ) : null}

            <div className={showArabicFields ? 'grid gap-4 sm:grid-cols-2' : ''}>
              <Field
                label={t('workspace.extra.quotations.recipientNameLabel')}
                error={errors.recipient_name}
                required
              >
                <Input
                  value={recipientName}
                  placeholder={t('workspace.extra.quotations.recipientPlaceholder')}
                  onChange={(e) => setRecipientName(e.target.value)}
                />
              </Field>

              {showArabicFields ? (
                <Field
                  label={t('workspace.extra.quotations.recipientArabicLabel')}
                  error={errors.recipient_name_ar}
                >
                  <Input
                    dir="rtl"
                    value={recipientNameAr}
                    placeholder={t('workspace.extra.quotations.recipientArabicPlaceholder')}
                    onChange={(e) => setRecipientNameAr(e.target.value)}
                  />
                </Field>
              ) : null}
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title={t('workspace.extra.quotations.itemsHeading')}
            actions={
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setItems((prev) => [...prev, makeEmptyRow(prev.length)])}
              >
                <Plus className="size-4" />
                {t('workspace.extra.quotations.addItem')}
              </Button>
            }
          />
          <CardBody className="space-y-4">
            {items.map((row, idx) => {
              const linkedVehicle = row.vehicle_id ? vehicleMap.get(row.vehicle_id) : undefined
              const autoMinor = linkedVehicle
                ? calculateQuotationVehicleRateMinor(linkedVehicle, row.unit, monthlyDays)
                : null

              return (
                <div key={row.key} className="border-line rounded-lg border p-3.5 sm:p-4">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <span className="text-ink-muted text-xs font-semibold tracking-wide uppercase">
                      {t('workspace.extra.quotations.itemLabel', { number: idx + 1 })}
                    </span>
                    {items.length > 1 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={t('common.delete')}
                        onClick={() => setItems((prev) => prev.filter((r) => r.key !== row.key))}
                      >
                        <Trash2 className="text-danger size-4" />
                      </Button>
                    ) : null}
                  </div>

                  <div className="grid gap-3.5 sm:grid-cols-12">
                    <div className="sm:col-span-5">
                      <Field label={t('workspace.extra.quotations.fleetVehicleLabel')}>
                        <Select
                          options={vehicleSelectOptions}
                          value={row.vehicle_id ?? ''}
                          onChange={(e) => handleSelectVehicleForRow(row.key, e.target.value)}
                        />
                      </Field>
                    </div>

                    <div className="sm:col-span-7">
                      <Field
                        label={t('workspace.extra.quotations.vehicleModelLabel')}
                        error={errors[`item_vehicle_model_${idx}`]}
                        required
                      >
                        <Input
                          value={row.vehicle_model}
                          placeholder="Nissan Sunny"
                          onChange={(e) => updateRow(row.key, { vehicle_model: e.target.value })}
                        />
                      </Field>
                    </div>

                    <div className="sm:col-span-6">
                      <Field
                        label={t('workspace.extra.quotations.unitLabel')}
                        error={errors[`item_unit_${idx}`]}
                        required
                      >
                        <div className="space-y-2">
                          <div className="flex flex-wrap gap-1.5">
                            {QUICK_UNIT_SUGGESTIONS.map((preset) => {
                              const active = row.unit.trim().toLowerCase() === preset.toLowerCase()
                              return (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() => handleUnitChange(row.key, preset, true)}
                                  className={
                                    active
                                      ? 'border-brand bg-brand/10 text-brand min-h-9 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors sm:min-h-0'
                                      : 'border-line text-ink-muted hover:border-brand hover:text-brand min-h-9 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors sm:min-h-0'
                                  }
                                >
                                  {preset}
                                </button>
                              )
                            })}
                          </div>
                          <Input
                            value={row.unit}
                            placeholder="1 Month"
                            onChange={(e) => handleUnitChange(row.key, e.target.value)}
                          />
                        </div>
                      </Field>
                    </div>

                    <div className="sm:col-span-6">
                      <Field
                        label={t('workspace.extra.quotations.priceLabel', { currency })}
                        error={errors[`item_price_${idx}`]}
                        hint={
                          autoMinor !== null && autoMinor > 0 ? (
                            <span className="inline-flex flex-wrap items-center gap-2">
                              <span>
                                {`${t('workspace.extra.quotations.autoRateHint')}: ${currency} ${formatQuotationPrice(
                                  autoMinor,
                                  currency,
                                )}`}
                              </span>
                              {row.priceOverridden ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateRow(row.key, {
                                      price_input: minorToDecimalString(autoMinor, currency),
                                      priceOverridden: false,
                                    })
                                  }
                                  className="text-brand inline-flex items-center gap-1 font-medium hover:underline"
                                >
                                  <RotateCcw className="size-3" />
                                  {t('common.reset')}
                                </button>
                              ) : null}
                            </span>
                          ) : undefined
                        }
                        required
                      >
                        <Input
                          inputMode="decimal"
                          value={row.price_input}
                          placeholder={minorToDecimalString(0, currency)}
                          onChange={(e) =>
                            updateRow(row.key, {
                              price_input: e.target.value,
                              priceOverridden: true,
                            })
                          }
                        />
                      </Field>
                    </div>
                  </div>
                </div>
              )
            })}
          </CardBody>
          <CardFooter className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-ink-muted text-sm">
              <span>{`${t('workspace.extra.quotations.totalLabel')}: `}</span>
              <span className="text-ink font-semibold tabular-nums">
                {`${currency} ${formatQuotationPrice(totalMinor, currency)}`}
              </span>
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
              <ButtonLink to={paths.quotations} variant="secondary" className="w-full sm:w-auto">
                {t('common.cancel')}
              </ButtonLink>
              <Button
                type="submit"
                variant="primary"
                isLoading={isSaving}
                className="w-full sm:w-auto"
              >
                {isEdit ? t('common.saveChanges') : t('workspace.extra.quotations.createSubmit')}
              </Button>
            </div>
          </CardFooter>
        </Card>
      </form>
    </div>
  )
}

export default function QuotationFormPage() {
  const { t } = useAppTranslation()
  const { quotationId } = useParams<{ quotationId: string }>()
  const isEdit = Boolean(quotationId)

  const settingsQuery = useOrganizationSettings()
  const quotationQuery = useQuotation(quotationId)

  if (isEdit && quotationQuery.isError) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow={t('workspace.extra.quotations.title')}
          title={t('workspace.extra.quotations.editTitle')}
        />
        <ErrorState error={quotationQuery.error} onRetry={() => void quotationQuery.refetch()} />
      </div>
    )
  }

  if ((isEdit && quotationQuery.isLoading) || (!isEdit && settingsQuery.isLoading)) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow={t('workspace.extra.quotations.title')}
          title={
            isEdit
              ? t('workspace.extra.quotations.editTitle')
              : t('workspace.extra.quotations.newQuotation')
          }
        />
        <Card>
          <CardBody className="space-y-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-32 w-full" />
          </CardBody>
        </Card>
      </div>
    )
  }

  if (isEdit && !quotationQuery.isLoading && !quotationQuery.data) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow={t('workspace.extra.quotations.title')}
          title={t('workspace.extra.quotations.editTitle')}
        />
        <Card>
          <CardBody className="space-y-3">
            <p className="text-ink-muted text-sm">{t('workspace.extra.quotations.notFoundDesc')}</p>
            <ButtonLink to={paths.quotations} variant="secondary" size="sm">
              <ArrowLeft className="size-4" />
              {t('workspace.extra.quotations.backToList')}
            </ButtonLink>
          </CardBody>
        </Card>
      </div>
    )
  }

  const defaultTerms = settingsQuery.data?.quotation_terms ?? DEFAULT_QUOTATION_TERMS
  const monthlyDays = settingsQuery.data?.default_monthly_km_days ?? 30

  return (
    <QuotationFormContent
      key={isEdit ? quotationQuery.data!.id : `new-${settingsQuery.dataUpdatedAt}`}
      isEdit={isEdit}
      quotationId={quotationId}
      initialQuotation={isEdit ? (quotationQuery.data ?? null) : null}
      defaultTerms={defaultTerms}
      monthlyDays={monthlyDays}
    />
  )
}
