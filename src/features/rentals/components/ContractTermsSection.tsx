import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import {
  Alert,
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
import { updateOrganizationSettings } from '@/features/workspace/api'
import {
  useOrganizationSettings,
  useShowArabicFields,
} from '@/features/workspace/useOrganizationSettings'
import { useOrganization } from '@/features/workspace/workspace-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { isAgencyTaxEnabled, resolveDefaultTaxLabel, shouldSplitIndiaGst } from '@/lib/money/tax'
import {
  formatCurrencyZeroPlaceholder,
  getCurrencySymbol,
  minorToDecimalString,
  parseMoneyToMinor,
} from '@/lib/money/money'
import { queryKeys } from '@/lib/query/keys'
import { toErrorMessage } from '@/lib/supabase/errors'

import { formatTaxRate, parseTaxRatePercent } from '../pricing'
import { GracePeriodField } from './GracePeriodField'

export interface ContractTermsSectionProps {
  canEdit: boolean
  /** Lets Settings mark the section as holding unsaved edits. */
  onDirtyChange?: (isDirty: boolean) => void
}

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
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const locale = activeLocale || organization.locale
  const settingsQuery = useOrganizationSettings()
  const showArabicFields = useShowArabicFields()
  const client = useQueryClient()
  const toast = useToast()

  const settings = settingsQuery.data

  const [draft, setDraft] = useState<Record<string, string> | null>(null)
  const [excessAmount, setExcessAmount] = useState<string | null>(null)
  const [dailyKmDraft, setDailyKmDraft] = useState<string | null>(null)
  const [monthlyKmDraft, setMonthlyKmDraft] = useState<string | null>(null)
  const [monthlyDaysDraft, setMonthlyDaysDraft] = useState<string | null>(null)
  const [excessKmRateDraft, setExcessKmRateDraft] = useState<string | null>(null)
  const [graceMinutesDraft, setGraceMinutesDraft] = useState<number | null>(null)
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

  const showArabicTerms = showArabicFields

  const savedExcessMinor = settings?.contract_accident_excess_minor ?? 150_000
  const excessInput =
    excessAmount ?? minorToDecimalString(savedExcessMinor, organization.default_currency)

  const savedDailyKm = settings?.default_daily_km_limit ?? 200
  const savedMonthlyKm = settings?.default_monthly_km_limit ?? 4000
  const savedMonthlyDays = settings?.default_monthly_km_days ?? 30
  const savedExcessKmRateMinor = settings?.default_excess_km_rate_minor ?? 0
  const savedGraceMinutes = settings?.return_grace_minutes ?? 0
  const dailyKmInput = dailyKmDraft ?? String(savedDailyKm)
  const monthlyKmInput = monthlyKmDraft ?? String(savedMonthlyKm)
  const monthlyDaysInput = monthlyDaysDraft ?? String(savedMonthlyDays)
  const graceMinutesInput = graceMinutesDraft ?? savedGraceMinutes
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

  const policies = [
    {
      key: 'fuel_policy',
      label: t('workspace.extra.rentalOps.policyFuelLabel'),
      hint: t('workspace.extra.rentalOps.policyFuelHint'),
      placeholder: t('workspace.extra.rentalOps.policyFuelPlaceholder'),
    },
    {
      key: 'mileage_policy',
      label: t('workspace.extra.rentalOps.policyMileageLabel'),
      hint: t('workspace.extra.rentalOps.policyMileageHint'),
      placeholder: '',
    },
    {
      key: 'late_return_policy',
      label: t('workspace.extra.rentalOps.policyLateReturnLabel'),
      hint: t('workspace.extra.rentalOps.policyLateReturnHint'),
      placeholder: '',
    },
    {
      key: 'damage_policy',
      label: t('workspace.extra.rentalOps.policyDamageLabel'),
      hint: t('workspace.extra.rentalOps.policyDamageHint'),
      placeholder: '',
    },
    {
      key: 'deposit_policy',
      label: t('workspace.extra.rentalOps.policyDepositLabel'),
      hint: t('workspace.extra.rentalOps.policyDepositHint'),
      placeholder: '',
    },
  ] as const

  const save = useMutation({
    mutationFn: async () => {
      const bps = parseTaxRatePercent(rate)
      if (bps === null) throw new Error(t('workspace.extra.rentalOps.taxPercentError'))
      if (taxEnabled && bps <= 0) {
        throw new Error(t('workspace.extra.rentalOps.taxGreaterThanZeroError'))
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
        throw new Error(t('workspace.extra.rentalOps.dailyKmWholeError'))
      }
      const parsedMonthlyKm = Number.parseInt(monthlyKmInput.trim(), 10)
      if (!Number.isFinite(parsedMonthlyKm) || parsedMonthlyKm < 0) {
        throw new Error(t('workspace.extra.rentalOps.monthlyKmWholeError'))
      }
      const parsedMonthlyDays = Number.parseInt(monthlyDaysInput.trim(), 10)
      if (!Number.isFinite(parsedMonthlyDays) || parsedMonthlyDays < 1 || parsedMonthlyDays > 31) {
        throw new Error(t('workspace.extra.rentalOps.monthlyDaysRangeError'))
      }
      const resolvedExcessKmRateMinor =
        excessKmRateInput.trim() === ''
          ? 0
          : parseMoneyToMinor(excessKmRateInput.trim(), organization.default_currency)
      if (resolvedExcessKmRateMinor === null || resolvedExcessKmRateMinor < 0) {
        throw new Error(t('workspace.extra.rentalOps.excessKmSettingValidError'))
      }

      return updateOrganizationSettings(organization.id, {
        contract_terms: values.contract_terms?.trim() || null,
        contract_terms_ar: values.contract_terms_ar?.trim() || null,
        contract_accident_excess_minor: Math.max(0, resolvedExcessMinor),
        default_daily_km_limit: parsedDailyKm,
        default_monthly_km_limit: parsedMonthlyKm,
        default_monthly_km_days: parsedMonthlyDays,
        default_excess_km_rate_minor: resolvedExcessKmRateMinor,
        return_grace_minutes: graceMinutesInput,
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
      setGraceMinutesDraft(null)
      setTaxPercent(null)
      setTaxEnabledDraft(null)
      setError(null)
      await client.invalidateQueries({ queryKey: queryKeys.organizationSettings(organization.id) })
      toast.success(
        t('workspace.extra.rentalOps.termsSavedToast'),
        t('workspace.extra.rentalOps.termsSavedDesc'),
      )
    },
    onError: (failure) => {
      const message = toErrorMessage(failure)
      setError(message)
      toast.error(t('workspace.extra.rentalOps.couldNotSaveTerms'), message)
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
    graceMinutesDraft !== null ||
    taxPercent !== null ||
    taxEnabledDraft !== null

  useEffect(() => {
    onDirtyChange?.(isDirty)
  }, [isDirty, onDirtyChange])

  return (
    <div className="space-y-5">
      <Alert tone="info" title={t('workspace.extra.rentalOps.contractsUnchangedTitle')}>
        {t('workspace.extra.rentalOps.contractsUnchangedBody')}
        {settings
          ? t('workspace.extra.rentalOps.currentlyOnVersion', { version: settings.terms_version })
          : ''}
      </Alert>

      <Card>
        <CardHeader
          title={t('workspace.extra.rentalOps.taxCardTitle')}
          description={t('workspace.extra.rentalOps.taxCardDesc')}
        />
        <CardBody className="divide-line divide-y">
          <div className="flex items-start justify-between gap-4 pb-5">
            <div className="min-w-0 space-y-0.5">
              <label
                htmlFor="settings-tax-enabled"
                className="text-ink block text-[0.8125rem] leading-5 font-medium"
              >
                {t('workspace.extra.rentalOps.enableTaxLabel')}
              </label>
              <p className="text-ink-subtle text-[0.75rem]">
                {taxEnabled
                  ? t('workspace.extra.rentalOps.taxEnabledHint')
                  : t('workspace.extra.rentalOps.taxDisabledHint')}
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
                label={t('workspace.extra.rentalOps.taxRateFieldLabel')}
                hint={
                  isIndiaGst && previewBps > 0
                    ? t('workspace.extra.rentalOps.taxRateHintIndia', {
                        rate: formatTaxRate(previewBps),
                        halfRate: formatTaxRate(previewBps / 2),
                      })
                    : t('workspace.extra.rentalOps.taxRateHintDefault', {
                        rate: formatTaxRate(previewBps),
                      })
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
                label={t('workspace.extra.rentalOps.taxLabelField')}
                hint={
                  organization.country_code === 'IN'
                    ? t('workspace.extra.rentalOps.taxLabelHintIndia')
                    : t('workspace.extra.rentalOps.taxLabelHintDefault')
                }
                className="pt-5"
              >
                <Input
                  value={values.tax_label ?? ''}
                  maxLength={40}
                  disabled={!canEdit}
                  placeholder={
                    organization.country_code === 'IN'
                      ? 'GST'
                      : t('workspace.extra.rentalOps.taxLabelPlaceholderDefault')
                  }
                  onChange={(event) => set('tax_label', event.target.value)}
                />
              </Field>
            </>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={t('workspace.extra.rentalOps.mileageDefaultsTitle')}
          description={t('workspace.extra.rentalOps.mileageDefaultsDesc')}
        />
        <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field
            label={t('workspace.extra.rentalOps.dailyWeeklyLimitLabel')}
            hint={t('workspace.extra.rentalOps.dailyWeeklyLimitHint')}
          >
            <Input
              type="number"
              min={0}
              disabled={!canEdit}
              value={dailyKmInput}
              onChange={(event) => setDailyKmDraft(event.target.value)}
            />
          </Field>
          <Field
            label={t('workspace.extra.rentalOps.monthlyAllowanceLabel')}
            hint={t('workspace.extra.rentalOps.monthlyAllowanceHint')}
          >
            <Input
              type="number"
              min={0}
              disabled={!canEdit}
              value={monthlyKmInput}
              onChange={(event) => setMonthlyKmDraft(event.target.value)}
            />
          </Field>
          <Field
            label={t('workspace.extra.rentalOps.monthlyBaseDaysLabel')}
            hint={t('workspace.extra.rentalOps.monthlyBaseDaysHint')}
          >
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
            label={t('workspace.extra.rentalOps.excessKmRateSettingLabel', {
              currency: organization.default_currency,
            })}
            hint={t('workspace.extra.rentalOps.excessKmRateSettingHint')}
          >
            <Input
              inputMode="decimal"
              prefix={getCurrencySymbol(organization.default_currency, locale)}
              disabled={!canEdit}
              value={excessKmRateInput}
              placeholder={formatCurrencyZeroPlaceholder(organization.default_currency)}
              onChange={(event) => setExcessKmRateDraft(event.target.value)}
            />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={t('workspace.extra.rentalOps.gracePeriodCardTitle')}
          description={t('workspace.extra.rentalOps.gracePeriodCardDesc')}
        />
        <CardBody className="max-w-md">
          <GracePeriodField
            label={t('workspace.extra.rentalOps.gracePeriodLabel')}
            hint={t('workspace.extra.rentalOps.gracePeriodSettingHint')}
            disabled={!canEdit}
            value={graceMinutesInput}
            onChange={setGraceMinutesDraft}
          />
        </CardBody>
      </Card>

      {!showArabicTerms ? (
        <Card>
          <CardHeader
            title={t('workspace.extra.rentalOps.policiesTitle')}
            description={t('workspace.extra.rentalOps.policiesDesc')}
          />
          <CardBody className="divide-line divide-y">
            {policies.map((policy, index) => (
              <Field
                key={policy.key}
                label={policy.label}
                hint={policy.hint}
                className={index === 0 ? 'pb-5' : index === policies.length - 1 ? 'pt-5' : 'py-5'}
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
      ) : (
        <Card>
          <CardHeader
            title={t('workspace.extra.rentalOps.arabicTermsTitle')}
            description={t('workspace.extra.rentalOps.arabicTermsDesc')}
          />
          <CardBody className="space-y-4">
            <Field
              label={t('workspace.extra.rentalOps.accidentExcessLabel', {
                currency: organization.default_currency,
              })}
              hint={t('workspace.extra.rentalOps.accidentExcessHint')}
            >
              <Input
                inputMode="decimal"
                prefix={getCurrencySymbol(organization.default_currency, locale)}
                placeholder={formatCurrencyZeroPlaceholder(organization.default_currency)}
                disabled={!canEdit}
                value={excessInput}
                onChange={(event) => setExcessAmount(event.target.value)}
              />
            </Field>

            <Field
              label={t('workspace.extra.rentalOps.arabicClausesLabel')}
              hint={t('workspace.extra.rentalOps.arabicClausesHint')}
            >
              <Textarea
                dir="rtl"
                value={values.contract_terms_ar}
                rows={10}
                maxLength={20000}
                disabled={!canEdit}
                placeholder={t('workspace.extra.rentalOps.arabicTermsPlaceholder')}
                onChange={(event) => set('contract_terms_ar', event.target.value)}
              />
            </Field>
          </CardBody>
        </Card>
      )}

      <Card>
        <CardHeader
          title={t('workspace.extra.rentalOps.fullTermsTitle')}
          description={t('workspace.extra.rentalOps.fullTermsDesc')}
        />
        <CardBody className="space-y-5">
          <Field label={t('workspace.extra.rentalOps.fullTermsFieldLabel')} hideLabel>
            <Textarea
              value={values.contract_terms}
              rows={12}
              maxLength={20000}
              disabled={!canEdit}
              aria-label={t('workspace.extra.rentalOps.fullTermsTitle')}
              onChange={(event) => set('contract_terms', event.target.value)}
            />
          </Field>

          <Field
            label={t('workspace.extra.rentalOps.contractFooterLabel')}
            hint={t('workspace.extra.rentalOps.contractFooterHint')}
          >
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
          saveLabel={t('workspace.extra.rentalOps.saveTermsBtn')}
          message={t('workspace.extra.rentalOps.unsavedTermsMsg')}
        />
      ) : null}
    </div>
  )
}
