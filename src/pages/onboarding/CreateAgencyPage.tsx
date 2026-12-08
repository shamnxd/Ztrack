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
  formatTimeZoneLabel,
  getCurrencyForCountry,
  guessRegionalDefaults,
  listCountries,
  listCurrencies,
} from '@/lib/i18n/regions'
import { useDocumentSeo } from '@/lib/seo/useDocumentSeo'
import { toErrorMessage } from '@/lib/supabase/errors'

/**
 * Post-sign-up onboarding for a signed-in user who has not created or joined an
 * agency yet. Country, currency, and time zone default dynamically from the
 * visitor's browser region and time zone.
 */
export function CreateAgencyPage() {
  useDocumentSeo({ title: 'Set up your agency', noIndex: true })
  const navigate = useNavigate()
  const { refresh } = useWorkspace()
  const { signOut } = useAuth()
  const [formError, setFormError] = useState<string | null>(null)

  const countries = useMemo(() => listCountries(), [])
  const currencies = useMemo(() => listCurrencies(), [])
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
    },
  })

  const countryField = register('countryCode', {
    onChange: (event: React.ChangeEvent<HTMLSelectElement>) => {
      if (dirtyFields.defaultCurrency) return
      const suggestedCurrency = getCurrencyForCountry(event.target.value)
      if (suggestedCurrency) {
        setValue('defaultCurrency', suggestedCurrency, { shouldValidate: true })
      }
    },
  })

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      await createOrganization(values)
      await refresh()
      void navigate(paths.selectPlan, { replace: true })
    } catch (error) {
      setFormError(toErrorMessage(error))
    }
  })

  return (
    <AuthLayout
      title="Set up your agency"
      description="Step 2 of 3 · Add your workspace name and regional defaults. Next you will choose a plan."
      fullScreenOnMobile
      footer={
        <div className="space-y-2">
          <p className="text-ink-subtle text-[0.75rem]">
            Were you invited to join an existing agency? Open the invite link from your email
            instead.
          </p>
          <button
            type="button"
            onClick={() => void signOut()}
            className="text-ink-muted hover:text-ink font-medium"
          >
            Sign out
          </button>
        </div>
      }
    >
      <form onSubmit={(event) => void onSubmit(event)} className="space-y-4" noValidate>
        {formError ? <Alert tone="critical">{formError}</Alert> : null}

        <Field label="Agency name" error={errors.organizationName?.message} required>
          <Input
            autoComplete="organization"
            autoFocus
            placeholder="Deccan Fleet Rentals"
            {...register('organizationName')}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Country" error={errors.countryCode?.message} required>
            <Select options={countries} placeholder="Choose a country" {...countryField} />
          </Field>

          <Field
            label="Currency"
            error={errors.defaultCurrency?.message}
            hint="Default for contracts and fees."
            required
          >
            <Select options={currencies} {...register('defaultCurrency')} />
          </Field>
        </div>

        <Field
          label="Time zone"
          error={errors.timeZone?.message}
          hint="Pick-up and return times use this zone."
          required
        >
          <Select options={timeZones} {...register('timeZone')} />
        </Field>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          isLoading={isSubmitting}
          className="rounded-full font-semibold"
        >
          Continue to choose a plan
        </Button>
      </form>
    </AuthLayout>
  )
}
