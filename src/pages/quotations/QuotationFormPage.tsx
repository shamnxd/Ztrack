import { ArrowLeft, Plus, Trash2, UserCheck, X } from 'lucide-react'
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
  Textarea,
  useToast,
} from '@/components/ui'
import { useVehicleOptions } from '@/features/expenses/queries'
import { useCreateQuotation, useQuotation, useUpdateQuotation } from '@/features/quotations/queries'
import {
  DEFAULT_QUOTATION_PREFIX,
  DEFAULT_QUOTATION_TERMS,
  formatNextQuotationNumberPreview,
  parseQuotationItems,
  quotationFormSchema,
} from '@/features/quotations/schemas'
import { CustomerPicker } from '@/features/rentals/components/CustomerPicker'
import {
  useComplianceOptions,
  useOrganizationSettings,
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
  }
}

interface QuotationFormContentProps {
  readonly isEdit: boolean
  readonly quotationId?: string
  readonly initialQuotation: Quotation | null
  readonly defaultTerms: string
  readonly settingsPrefix: string
  readonly settingsNextNumber: number
}

function QuotationFormContent({
  isEdit,
  quotationId,
  initialQuotation,
  defaultTerms,
  settingsPrefix,
  settingsNextNumber,
}: QuotationFormContentProps) {
  const { t } = useAppTranslation()
  const navigate = useNavigate()
  const toast = useToast()

  const organization = useOrganization()
  const compliance = useComplianceOptions()
  const vehicleOptionsQuery = useVehicleOptions()

  const createQuotation = useCreateQuotation()
  const updateQuotation = useUpdateQuotation()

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
        }))
      : [makeEmptyRow(0)]
  }, [initialQuotation])

  const [quotationNumber, setQuotationNumber] = useState(
    () => initialQuotation?.quotation_number ?? '',
  )
  const [quoteDate, setQuoteDate] = useState(
    () => initialQuotation?.quote_date ?? todayIsoInZone(organization.time_zone),
  )
  const [currency, setCurrency] = useState(
    () => initialQuotation?.currency ?? organization.default_currency,
  )
  const [customerId, setCustomerId] = useState<string | null>(
    () => initialQuotation?.customer_id ?? null,
  )
  const [showCustomerPicker, setShowCustomerPicker] = useState(false)
  const [recipientName, setRecipientName] = useState(() => initialQuotation?.recipient_name ?? '')
  const [recipientNameAr, setRecipientNameAr] = useState(
    () => initialQuotation?.recipient_name_ar ?? '',
  )
  const [items, setItems] = useState<DraftItemRow[]>(initialItems)
  const [terms, setTerms] = useState(() =>
    initialQuotation ? (initialQuotation.terms ?? '') : defaultTerms,
  )
  const [notes, setNotes] = useState(() => initialQuotation?.notes ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})

  const vehicleSelectOptions = useMemo<SelectOption[]>(() => {
    const active = (vehicleOptionsQuery.data ?? []).filter((v) => !v.archived_at)
    return [
      { value: '', label: t('workspace.extra.quotations.customVehicleOption') },
      ...active.map((v) => ({
        value: v.id,
        label: `${v.make} ${v.model} (${v.registration_plate})`,
      })),
    ]
  }, [vehicleOptionsQuery.data, t])

  const autoNumberPlaceholder = useMemo(
    () => formatNextQuotationNumberPreview(settingsPrefix, settingsNextNumber),
    [settingsPrefix, settingsNextNumber],
  )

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

  const handleSelectVehicleForRow = (key: string, vehicleId: string) => {
    if (!vehicleId) {
      updateRow(key, { vehicle_id: null })
      return
    }
    const found = (vehicleOptionsQuery.data ?? []).find((v) => v.id === vehicleId)
    updateRow(key, {
      vehicle_id: vehicleId,
      vehicle_model: found ? `${found.make} ${found.model}`.trim() : '',
    })
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()

    const cleanCurrency = currency.trim().toUpperCase() || organization.default_currency
    const nextErrors: Record<string, string> = {}

    if (isEdit && !quotationNumber.trim()) {
      nextErrors.quotation_number = t('workspace.extra.quotations.numberRequired')
    }

    const normalizedItems = items.map((row, idx) => {
      const minor = parseMoneyToMinor(row.price_input, cleanCurrency)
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

    const parsed = quotationFormSchema.safeParse({
      quotation_number: quotationNumber,
      quote_date: quoteDate,
      customer_id: customerId,
      recipient_name: recipientName,
      recipient_name_ar: recipientNameAr.trim() ? recipientNameAr.trim() : null,
      currency: cleanCurrency,
      items: normalizedItems,
      terms: terms.trim() ? terms : null,
      notes: notes.trim() ? notes : null,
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
      if (isEdit && quotationId) {
        await updateQuotation.mutateAsync({
          id: quotationId,
          input: {
            quotation_number: quotationNumber.trim(),
            quote_date: parsed.data.quote_date,
            customer_id: parsed.data.customer_id ?? null,
            recipient_name: parsed.data.recipient_name,
            recipient_name_ar: parsed.data.recipient_name_ar ?? null,
            currency: parsed.data.currency,
            items: parsed.data.items.map((item) => ({
              vehicle_id: item.vehicle_id ?? null,
              vehicle_model: item.vehicle_model,
              unit: item.unit,
              price_minor: item.price_minor,
            })),
            terms: parsed.data.terms ?? null,
            notes: parsed.data.notes ?? null,
          },
        })
        toast.success(t('workspace.extra.quotations.updatedToast'))
      } else {
        await createQuotation.mutateAsync({
          quotation_number: parsed.data.quotation_number || undefined,
          quote_date: parsed.data.quote_date,
          customer_id: parsed.data.customer_id ?? null,
          recipient_name: parsed.data.recipient_name,
          recipient_name_ar: parsed.data.recipient_name_ar ?? null,
          currency: parsed.data.currency,
          items: parsed.data.items.map((item) => ({
            vehicle_id: item.vehicle_id ?? null,
            vehicle_model: item.vehicle_model,
            unit: item.unit,
            price_minor: item.price_minor,
          })),
          terms: parsed.data.terms ?? null,
          notes: parsed.data.notes ?? null,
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
    <div className="space-y-6">
      <PageHeader
        eyebrow={t('workspace.extra.quotations.title')}
        title={
          isEdit
            ? t('workspace.extra.quotations.editTitle')
            : t('workspace.extra.quotations.newQuotation')
        }
        actions={
          <ButtonLink to={paths.quotations} variant="secondary" size="sm">
            <ArrowLeft className="size-4" />
            {t('workspace.extra.quotations.backToList')}
          </ButtonLink>
        }
      />

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6">
        <Card>
          <CardHeader title={t('workspace.extra.quotations.detailsHeading')} />
          <CardBody className="grid gap-4 sm:grid-cols-3">
            <Field
              label={t('workspace.extra.quotations.numberLabel')}
              error={errors.quotation_number}
              hint={
                isEdit
                  ? undefined
                  : t('workspace.extra.quotations.numberAutoHint', {
                      sample: autoNumberPlaceholder,
                    })
              }
              required={isEdit}
            >
              <Input
                value={quotationNumber}
                placeholder={isEdit ? '' : autoNumberPlaceholder}
                onChange={(e) => setQuotationNumber(e.target.value)}
              />
            </Field>

            <Field
              label={t('workspace.extra.quotations.dateLabel')}
              error={errors.quote_date}
              required
            >
              <Input type="date" value={quoteDate} onChange={(e) => setQuoteDate(e.target.value)} />
            </Field>

            <Field
              label={t('workspace.extra.quotations.currencyLabel')}
              error={errors.currency}
              required
            >
              <Input
                value={currency}
                maxLength={3}
                placeholder={organization.default_currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
              />
            </Field>
          </CardBody>
        </Card>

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

            <div className="grid gap-4 sm:grid-cols-2">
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
            {items.map((row, idx) => (
              <div key={row.key} className="border-line rounded-md border p-3.5 sm:p-4">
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

                <div className="grid gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-4">
                    <Field label={t('workspace.extra.quotations.fleetVehicleLabel')}>
                      <Select
                        options={vehicleSelectOptions}
                        value={row.vehicle_id ?? ''}
                        onChange={(e) => handleSelectVehicleForRow(row.key, e.target.value)}
                      />
                    </Field>
                  </div>

                  <div className="sm:col-span-3">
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

                  <div className="sm:col-span-3">
                    <Field
                      label={t('workspace.extra.quotations.unitLabel')}
                      error={errors[`item_unit_${idx}`]}
                      required
                    >
                      <div className="space-y-1.5">
                        <Input
                          value={row.unit}
                          placeholder="1 Month"
                          onChange={(e) => updateRow(row.key, { unit: e.target.value })}
                        />
                        <div className="flex flex-wrap gap-1">
                          {QUICK_UNIT_SUGGESTIONS.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => updateRow(row.key, { unit: preset })}
                              className="border-line text-ink-muted hover:border-brand hover:text-brand rounded border px-1.5 py-0.5 text-[11px] transition-colors"
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                      </div>
                    </Field>
                  </div>

                  <div className="sm:col-span-2">
                    <Field
                      label={t('workspace.extra.quotations.priceLabel', { currency })}
                      error={errors[`item_price_${idx}`]}
                      required
                    >
                      <Input
                        inputMode="decimal"
                        value={row.price_input}
                        placeholder="140.000"
                        onChange={(e) => updateRow(row.key, { price_input: e.target.value })}
                      />
                    </Field>
                  </div>
                </div>
              </div>
            ))}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t('workspace.extra.quotations.termsHeading')} />
          <CardBody className="space-y-4">
            <Field
              label={t('workspace.extra.quotations.termsFieldLabel')}
              error={errors.terms}
              hint={t('workspace.extra.quotations.termsFieldHint')}
            >
              <Textarea
                rows={4}
                value={terms}
                placeholder={DEFAULT_QUOTATION_TERMS}
                onChange={(e) => setTerms(e.target.value)}
              />
            </Field>

            <Field label={t('workspace.extra.quotations.notesLabel')} error={errors.notes}>
              <Textarea
                rows={2}
                value={notes}
                placeholder={t('workspace.extra.quotations.notesPlaceholder')}
                onChange={(e) => setNotes(e.target.value)}
              />
            </Field>
          </CardBody>
          <CardFooter className="flex items-center justify-end gap-2">
            <ButtonLink to={paths.quotations} variant="secondary">
              {t('common.cancel')}
            </ButtonLink>
            <Button type="submit" variant="primary" isLoading={isSaving}>
              {isEdit ? t('common.saveChanges') : t('workspace.extra.quotations.createSubmit')}
            </Button>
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
  const settingsPrefix = settingsQuery.data?.quotation_prefix ?? DEFAULT_QUOTATION_PREFIX
  const settingsNextNumber = settingsQuery.data?.quotation_next_number ?? 1

  return (
    <QuotationFormContent
      key={isEdit ? quotationQuery.data!.id : `new-${settingsQuery.dataUpdatedAt}`}
      isEdit={isEdit}
      quotationId={quotationId}
      initialQuotation={isEdit ? (quotationQuery.data ?? null) : null}
      defaultTerms={defaultTerms}
      settingsPrefix={settingsPrefix}
      settingsNextNumber={settingsNextNumber}
    />
  )
}
