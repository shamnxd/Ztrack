import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  SaveBar,
  Switch,
  Textarea,
  useToast,
} from '@/components/ui'
import {
  DEFAULT_ARABIC_TERMS_TEXT,
  DEFAULT_ENGLISH_TERMS_TEXT,
} from '@/features/rentals/bilingual-terms'
import { updateOrganizationSettings } from '@/features/workspace/api'
import { useOrganizationSettings } from '@/features/workspace/useOrganizationSettings'
import { useOrganization } from '@/features/workspace/workspace-context'
import { isAgencyTaxEnabled, resolveDefaultTaxLabel, shouldSplitIndiaGst } from '@/lib/money/tax'
import { minorToDecimalString, parseMoneyToMinor } from '@/lib/money/money'
import { queryKeys } from '@/lib/query/keys'
import { toErrorMessage } from '@/lib/supabase/errors'

import { formatTaxRate, parseTaxRatePercent } from '../pricing'

export interface ContractTermsSectionProps {
  canEdit: boolean
  /** Lets Settings mark the section as holding unsaved edits. */
  onDirtyChange?: (isDirty: boolean) => void
}

/**
 * The five clauses that are printed as their own headed paragraphs.
 *
 * Each gets the full width of the card. Two columns of short textareas fitted
 * more onto the screen and made every one of them harder to write in, which is
 * the wrong trade for a field that holds a paragraph somebody's lawyer wrote.
 */
const POLICIES = [
  {
    key: 'fuel_policy',
    label: 'Fuel',
    hint: 'What state the tank must come back in, and what is charged if it does not.',
    placeholder: 'Return with the same fuel level as at collection.',
  },
  {
    key: 'mileage_policy',
    label: 'Mileage',
    hint: 'Any distance included, and the rate beyond it.',
    placeholder: '',
  },
  {
    key: 'late_return_policy',
    label: 'Late return',
    hint: 'What happens when a vehicle comes back after its return time.',
    placeholder: '',
  },
  {
    key: 'damage_policy',
    label: 'Damage',
    hint: 'Who bears what, and the excess the renter is liable for.',
    placeholder: '',
  },
  {
    key: 'deposit_policy',
    label: 'Deposit',
    hint: 'When it is taken, what it covers and when it is returned.',
    placeholder: '',
  },
] as const

/**
 * The agency's contract wording and its tax rate.
 *
 * Every clause here is the agency's own text. The product ships no legal
 * wording, because a sentence that is standard in one country is unenforceable
 * in the next, and generated boilerplate presented as valid terms would be
 * worse than presenting none at all.
 *
 * Changing any of it moves the terms to a new version. Contracts already issued
 * keep the wording they were issued under, so amending these fields cannot
 * retroactively change what somebody signed.
 */
export function ContractTermsSection({ canEdit, onDirtyChange }: ContractTermsSectionProps) {
  const organization = useOrganization()
  const settingsQuery = useOrganizationSettings()
  const client = useQueryClient()
  const toast = useToast()

  const settings = settingsQuery.data

  const [draft, setDraft] = useState<Record<string, string> | null>(null)
  const [excessAmount, setExcessAmount] = useState<string | null>(null)
  const [dailyKmDraft, setDailyKmDraft] = useState<string | null>(null)
  const [monthlyKmDraft, setMonthlyKmDraft] = useState<string | null>(null)
  const [monthlyDaysDraft, setMonthlyDaysDraft] = useState<string | null>(null)
  const [excessKmRateDraft, setExcessKmRateDraft] = useState<string | null>(null)
  const [taxPercent, setTaxPercent] = useState<string | null>(null)
  const [taxEnabledDraft, setTaxEnabledDraft] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)

  const taxEnabled = taxEnabledDraft ?? isAgencyTaxEnabled(settings)

  const values = draft ?? {
    contract_terms: settings?.contract_terms ?? '',
    contract_terms_ar: settings?.contract_terms_ar ?? '',
    fuel_policy: settings?.fuel_policy ?? '',
    mileage_policy: settings?.mileage_policy ?? '',
    late_return_policy: settings?.late_return_policy ?? '',
    damage_policy: settings?.damage_policy ?? '',
    deposit_policy: settings?.deposit_policy ?? '',
    contract_footer: settings?.contract_footer ?? '',
    tax_label: settings?.tax_label ?? '',
  }

  const savedExcessMinor = settings?.contract_accident_excess_minor ?? 150_000
  const excessInput =
    excessAmount ?? minorToDecimalString(savedExcessMinor, organization.default_currency)

  const savedDailyKm = settings?.default_daily_km_limit ?? 200
  const savedMonthlyKm = settings?.default_monthly_km_limit ?? 4000
  const savedMonthlyDays = settings?.default_monthly_km_days ?? 30
  const savedExcessKmRateMinor = settings?.default_excess_km_rate_minor ?? 0
  const dailyKmInput = dailyKmDraft ?? String(savedDailyKm)
  const monthlyKmInput = monthlyKmDraft ?? String(savedMonthlyKm)
  const monthlyDaysInput = monthlyDaysDraft ?? String(savedMonthlyDays)
  const excessKmRateInput =
    excessKmRateDraft ??
    (savedExcessKmRateMinor > 0
      ? minorToDecimalString(savedExcessKmRateMinor, organization.default_currency)
      : '')

  const rate = taxPercent ?? (settings ? String(settings.tax_rate_bps / 100) : '0')
  const previewBps = parseTaxRatePercent(rate) ?? 0
  const isIndiaGst = shouldSplitIndiaGst({
    countryCode: organization.country_code,
    taxLabel: values.tax_label || resolveDefaultTaxLabel(organization.country_code),
  })

  const save = useMutation({
    mutationFn: async () => {
      const bps = parseTaxRatePercent(rate)
      if (bps === null) throw new Error('Enter the tax rate as a percentage, such as 18.')
      if (taxEnabled && bps <= 0) {
        throw new Error('Enter a tax rate greater than 0%, or disable tax.')
      }

      const resolvedLabel =
        (values.tax_label ?? '').trim() ||
        (taxEnabled ? resolveDefaultTaxLabel(organization.country_code) : null)

      const resolvedExcessMinor =
        excessAmount !== null
          ? (parseMoneyToMinor(excessAmount, organization.default_currency) ?? savedExcessMinor)
          : savedExcessMinor

      const parsedDailyKm = Number.parseInt(dailyKmInput.trim(), 10)
      if (!Number.isFinite(parsedDailyKm) || parsedDailyKm < 0) {
        throw new Error('Daily / weekly KM limit must be zero or a whole number.')
      }
      const parsedMonthlyKm = Number.parseInt(monthlyKmInput.trim(), 10)
      if (!Number.isFinite(parsedMonthlyKm) || parsedMonthlyKm < 0) {
        throw new Error('Monthly KM limit must be zero or a whole number.')
      }
      const parsedMonthlyDays = Number.parseInt(monthlyDaysInput.trim(), 10)
      if (!Number.isFinite(parsedMonthlyDays) || parsedMonthlyDays < 1 || parsedMonthlyDays > 31) {
        throw new Error('Monthly period days must be between 1 and 31.')
      }
      const resolvedExcessKmRateMinor =
        excessKmRateInput.trim() === ''
          ? 0
          : parseMoneyToMinor(excessKmRateInput.trim(), organization.default_currency)
      if (resolvedExcessKmRateMinor === null || resolvedExcessKmRateMinor < 0) {
        throw new Error('Enter a valid excess KM rate, or leave blank for zero.')
      }

      return updateOrganizationSettings(organization.id, {
        contract_terms: values.contract_terms?.trim() || null,
        contract_terms_ar: values.contract_terms_ar?.trim() || null,
        contract_accident_excess_minor: Math.max(0, resolvedExcessMinor),
        default_daily_km_limit: parsedDailyKm,
        default_monthly_km_limit: parsedMonthlyKm,
        default_monthly_km_days: parsedMonthlyDays,
        default_excess_km_rate_minor: resolvedExcessKmRateMinor,
        fuel_policy: values.fuel_policy?.trim() || null,
        mileage_policy: values.mileage_policy?.trim() || null,
        late_return_policy: values.late_return_policy?.trim() || null,
        damage_policy: values.damage_policy?.trim() || null,
        deposit_policy: values.deposit_policy?.trim() || null,
        contract_footer: values.contract_footer?.trim() || null,
        tax_enabled: taxEnabled,
        tax_label: resolvedLabel,
        tax_rate_bps: bps,
      })
    },
    onSuccess: async () => {
      setDraft(null)
      setExcessAmount(null)
      setDailyKmDraft(null)
      setMonthlyKmDraft(null)
      setMonthlyDaysDraft(null)
      setExcessKmRateDraft(null)
      setTaxPercent(null)
      setTaxEnabledDraft(null)
      setError(null)
      await client.invalidateQueries({ queryKey: queryKeys.organizationSettings(organization.id) })
      toast.success('Contract terms saved', 'New contracts will carry this wording.')
    },
    onError: (failure) => {
      const message = toErrorMessage(failure)
      setError(message)
      toast.error('Could not save the terms', message)
    },
  })

  const set = (key: string, value: string) =>
    setDraft((current) => ({ ...(current ?? values), [key]: value }))

  const handleToggleTax = (enabled: boolean) => {
    setTaxEnabledDraft(enabled)
    if (enabled && !(values.tax_label ?? '').trim()) {
      set('tax_label', resolveDefaultTaxLabel(organization.country_code))
    }
    if (enabled && (parseTaxRatePercent(rate) ?? 0) === 0) {
      const code = organization.country_code
      setTaxPercent(code === 'IN' ? '18' : code === 'OM' ? '5' : '0')
    }
  }

  const isDirty =
    draft !== null ||
    excessAmount !== null ||
    dailyKmDraft !== null ||
    monthlyKmDraft !== null ||
    monthlyDaysDraft !== null ||
    excessKmRateDraft !== null ||
    taxPercent !== null ||
    taxEnabledDraft !== null

  useEffect(() => {
    onDirtyChange?.(isDirty)
  }, [isDirty, onDirtyChange])

  return (
    <div className="space-y-5">
      <Alert tone="info" title="Contracts already issued do not change">
        Each contract records the version of these terms it was issued under. Editing here affects
        contracts issued from now on.
        {settings ? ` Currently on version ${settings.terms_version}.` : ''}
      </Alert>

      <Card>
        <CardHeader
          title="Tax (GST / VAT)"
          description="Control whether tax is enabled on new contracts, invoices, and expenses."
        />
        <CardBody className="divide-line divide-y">
          <div className="flex items-start justify-between gap-4 pb-5">
            <div className="min-w-0 space-y-0.5">
              <label
                htmlFor="settings-tax-enabled"
                className="text-ink block text-[0.8125rem] leading-5 font-medium"
              >
                Enable tax on bookings &amp; invoices
              </label>
              <p className="text-ink-subtle text-[0.75rem]">
                {taxEnabled
                  ? 'Tax is active across new rental quotes, invoices, and expense entries.'
                  : 'Tax is disabled — new quotes and invoices start with 0% tax.'}
              </p>
            </div>
            <Switch
              id="settings-tax-enabled"
              checked={taxEnabled}
              disabled={!canEdit}
              onChange={(event) => handleToggleTax(event.target.checked)}
            />
          </div>

          {taxEnabled ? (
            <>
              <Field
                layout="row"
                label="Tax rate"
                hint={
                  isIndiaGst && previewBps > 0
                    ? `Applied as ${formatTaxRate(previewBps)} (CGST ${formatTaxRate(previewBps / 2)} + SGST ${formatTaxRate(previewBps / 2)} in India).`
                    : `Entered as a percentage. Applied to new contracts as ${formatTaxRate(previewBps)}.`
                }
                className="py-5"
              >
                <Input
                  value={rate}
                  inputMode="decimal"
                  suffix="%"
                  disabled={!canEdit}
                  onChange={(event) => setTaxPercent(event.target.value)}
                />
              </Field>

              <Field
                layout="row"
                label="What the tax is called"
                hint={
                  organization.country_code === 'IN'
                    ? 'Use GST for automatic CGST + SGST split, or enter VAT / IGST / custom name.'
                    : 'Printed beside the figure, for example VAT, GST, TVA, or Sales Tax.'
                }
                className="pt-5"
              >
                <Input
                  value={values.tax_label ?? ''}
                  maxLength={40}
                  disabled={!canEdit}
                  placeholder={organization.country_code === 'IN' ? 'GST' : 'VAT / GST / Tax'}
                  onChange={(event) => set('tax_label', event.target.value)}
                />
              </Field>
            </>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Mileage allowance & excess KM defaults"
          description="Default allowed KM for Daily, Weekly, and Monthly rentals and the automatic excess KM charge rate on return."
        />
        <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field
            label="Daily / Weekly limit (KM / day)"
            hint="Multiplied by days (e.g. 200 × 7 = 1,400 KM)."
          >
            <Input
              type="number"
              min={0}
              disabled={!canEdit}
              value={dailyKmInput}
              onChange={(event) => setDailyKmDraft(event.target.value)}
            />
          </Field>
          <Field label="Monthly allowance (KM)" hint="Standard monthly KM before pro-rating.">
            <Input
              type="number"
              min={0}
              disabled={!canEdit}
              value={monthlyKmInput}
              onChange={(event) => setMonthlyKmDraft(event.target.value)}
            />
          </Field>
          <Field label="Monthly base days" hint="Default 30 days (4,000 ÷ 30 × days).">
            <Input
              type="number"
              min={1}
              max={31}
              disabled={!canEdit}
              value={monthlyDaysInput}
              onChange={(event) => setMonthlyDaysDraft(event.target.value)}
            />
          </Field>
          <Field
            label={`Excess KM rate (${organization.default_currency} / KM)`}
            hint="e.g. 0.050 per excess KM."
          >
            <Input
              inputMode="decimal"
              disabled={!canEdit}
              value={excessKmRateInput}
              placeholder="0.000"
              onChange={(event) => setExcessKmRateDraft(event.target.value)}
            />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Policies"
          description="Each is printed as its own clause, in this order. Leave one empty and it is left out."
        />
        <CardBody className="divide-line divide-y">
          {POLICIES.map((policy, index) => (
            <Field
              key={policy.key}
              label={policy.label}
              hint={policy.hint}
              className={index === 0 ? 'pb-5' : index === POLICIES.length - 1 ? 'pt-5' : 'py-5'}
            >
              <Textarea
                value={values[policy.key]}
                rows={3}
                maxLength={2000}
                disabled={!canEdit}
                placeholder={policy.placeholder || undefined}
                onChange={(event) => set(policy.key, event.target.value)}
              />
            </Field>
          ))}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Arabic terms & accident excess"
          description="Edit bilingual Arabic & English clauses and accident excess printed on agreements."
          actions={
            canEdit ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setDraft((current) => ({
                    ...(current ?? values),
                    contract_terms: values.contract_terms?.trim()
                      ? values.contract_terms
                      : DEFAULT_ENGLISH_TERMS_TEXT,
                    contract_terms_ar: DEFAULT_ARABIC_TERMS_TEXT,
                  }))
                  toast.success(
                    'Bilingual clauses loaded',
                    'Review or edit the Arabic and English clauses, then save.',
                  )
                }}
              >
                Load standard 16 bilingual clauses
              </Button>
            ) : undefined
          }
        />
        <CardBody className="space-y-4">
          <Field
            label={`Accident excess indemnity (${organization.default_currency})`}
            hint="Printed inside the renter excess clause (default 150.000)."
          >
            <Input
              inputMode="decimal"
              disabled={!canEdit}
              value={excessInput}
              onChange={(event) => setExcessAmount(event.target.value)}
            />
          </Field>

          <Field
            label="Terms and conditions in Arabic (الشروط والأحكام)"
            hint="Printed opposite the English terms on Page 2 of bilingual agreements."
          >
            <Textarea
              dir="rtl"
              value={values.contract_terms_ar}
              rows={10}
              maxLength={20000}
              disabled={!canEdit}
              placeholder="أدخل الشروط والأحكام بالعربية..."
              onChange={(event) => set('contract_terms_ar', event.target.value)}
            />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Full terms and conditions"
          description="Printed after the policies above. Written by you or your lawyer — this product supplies no legal text."
        />
        <CardBody className="space-y-5">
          <Field label="Terms and conditions" hideLabel>
            <Textarea
              value={values.contract_terms}
              rows={12}
              maxLength={20000}
              disabled={!canEdit}
              aria-label="Full terms and conditions"
              onChange={(event) => set('contract_terms', event.target.value)}
            />
          </Field>

          <Field label="Contract footer" hint="One line at the foot of every page.">
            <Textarea
              value={values.contract_footer}
              rows={2}
              maxLength={1000}
              disabled={!canEdit}
              onChange={(event) => set('contract_footer', event.target.value)}
            />
          </Field>
        </CardBody>
      </Card>

      {error ? <Alert tone="critical">{error}</Alert> : null}

      {canEdit ? (
        <SaveBar
          isDirty={isDirty}
          isSaving={save.isPending}
          onDiscard={() => {
            setDraft(null)
            setExcessAmount(null)
            setDailyKmDraft(null)
            setMonthlyKmDraft(null)
            setMonthlyDaysDraft(null)
            setExcessKmRateDraft(null)
            setTaxPercent(null)
            setTaxEnabledDraft(null)
            setError(null)
          }}
          onSave={() => save.mutate()}
          saveLabel="Save terms"
          message="Unsaved changes to your contract terms."
        />
      ) : null}
    </div>
  )
}
