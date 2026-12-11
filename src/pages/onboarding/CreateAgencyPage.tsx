import { zodResolver } from '@hookform/resolvers/zod'
import { useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useNavigate } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { Alert, Button, Field, Input, Select } from '@/components/ui'
import { createOrganization } from '@/features/auth/api'
import { useAuth } from '@/features/auth/auth-context'
import { AuthLayout } from '@/features/auth/components/AuthLayout'
import { type CreateOrganizationInput, createOrganizationSchema } from '@/features/auth/schemas'
import { useWorkspace } from '@/features/workspace/workspace-context'
import { listTimeZones } from '@/lib/datetime/timezone'
import {
  SUPPORTED_LOCALES,
  formatTimeZoneLabel,
  getCurrencyForCountry,
  getLocaleForCountry,
  guessRegionalDefaults,
  isSupportedLocale,
  listCountries,
  listCurrencies,
} from '@/lib/i18n/regions'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { getEffectiveLocale, setLocalePreference } from '@/lib/i18n/locale-preference'
import { useDocumentSeo } from '@/lib/seo/useDocumentSeo'
import { toErrorMessage } from '@/lib/supabase/errors'

/**
 * Post-sign-up onboarding for a signed-in user who has not created or joined an
 * agency yet. Country, currency, and time zone default dynamically from the
 * visitor's browser region and time zone.
 */
export function CreateAgencyPage() {
  const { t } = useAppTranslation()
  useDocumentSeo({ title: t('auth.createAgency.seoTitle'), noIndex: true })
  const navigate = useNavigate()
  const { refresh } = useWorkspace()
  const { signOut } = useAuth()
  const [formError, setFormError] = useState<string | null>(null)
  const activeLocale = getEffectiveLocale()

  const countries = useMemo(() => listCountries(activeLocale), [activeLocale])
  const currencies = useMemo(() => listCurrencies(activeLocale), [activeLocale])
  const rawTimeZones = useMemo(() => listTimeZones(), [])
  const timeZones = useMemo(
    () => rawTimeZones.map((zone) => ({ value: zone, label: formatTimeZoneLabel(zone) })),
    [rawTimeZones],
  )
  const defaults = useMemo(
    () => guessRegionalDefaults({ supportedTimeZones: rawTimeZones }),
    [rawTimeZones],
  )

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm<CreateOrganizationInput>({
    resolver: zodResolver(createOrganizationSchema),
    defaultValues: {
      organizationName: '',
      countryCode: defaults.countryCode,
      defaultCurrency: defaults.defaultCurrency,
      timeZone: defaults.timeZone,
      locale: activeLocale || defaults.locale,
    },
  })

  const countryField = register('countryCode', {
    onChange: (event: React.ChangeEvent<HTMLSelectElement>) => {
      if (!dirtyFields.defaultCurrency) {
        const suggestedCurrency = getCurrencyForCountry(event.target.value)
        if (suggestedCurrency) {
          setValue('defaultCurrency', suggestedCurrency, { shouldValidate: true })
        }
      }
      if (!dirtyFields.locale) {
        const suggestedLocale = getLocaleForCountry(event.target.value)
        if (suggestedLocale) {
          setValue('locale', suggestedLocale, { shouldValidate: true })
        }
      }
    },
  })

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      await createOrganization(values)
      if (values.locale && isSupportedLocale(values.locale)) {
        await setLocalePreference(values.locale)
      }
      await refresh()
      void navigate(paths.selectPlan, { replace: true })
    } catch (error) {
      setFormError(toErrorMessage(error))
    }
  })

  return (
    <AuthLayout
      title={t('auth.createAgency.title')}
      description={t('auth.createAgency.description')}
      fullScreenOnMobile
      footer={
        <div className="space-y-2">
          <p className="text-ink-subtle text-[0.75rem]">{t('auth.createAgency.invitedHint')}</p>
          <button
            type="button"
            onClick={() => void signOut()}
            className="text-ink-muted hover:text-ink font-medium"
          >
            {t('common.signOut')}
          </button>
        </div>
      }
    >
      <form onSubmit={(event) => void onSubmit(event)} className="space-y-4" noValidate>
        {formError ? <Alert tone="critical">{formError}</Alert> : null}

        <Field
          label={t('auth.createAgency.agencyNameLabel')}
          error={errors.organizationName?.message}
          required
        >
          <Input
            autoComplete="organization"
            autoFocus
            placeholder={t('auth.createAgency.agencyNamePlaceholder')}
            {...register('organizationName')}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={t('auth.createAgency.countryLabel')}
            error={errors.countryCode?.message}
            required
          >
            <Select
              options={countries}
              placeholder={t('auth.createAgency.countryPlaceholder')}
              {...countryField}
            />
          </Field>

          <Field
            label={t('auth.createAgency.currencyLabel')}
            error={errors.defaultCurrency?.message}
            hint={t('auth.createAgency.currencyHint')}
            required
          >
            <Select options={currencies} {...register('defaultCurrency')} />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={t('auth.createAgency.timeZoneLabel')}
            error={errors.timeZone?.message}
            required
          >
            <Select options={timeZones} {...register('timeZone')} />
          </Field>

          <Field
            label={t('auth.createAgency.languageLabel')}
            error={errors.locale?.message}
            hint={t('auth.createAgency.languageHint')}
          >
            <Select
              options={SUPPORTED_LOCALES.map((opt) => ({ value: opt.value, label: opt.label }))}
              {...register('locale')}
            />
          </Field>
        </div>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          isLoading={isSubmitting}
          className="rounded-full font-semibold"
        >
          {t('auth.createAgency.submit')}
        </Button>
      </form>
    </AuthLayout>
  )
}
