import { ArrowLeft } from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'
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
import { DRIVER_STATUS_OPTIONS, DRIVER_TYPE_OPTIONS } from '@/features/drivers/domain'
import { useCreateDriver, useDriver, useUpdateDriver } from '@/features/drivers/queries'
import { useVehicleOptions } from '@/features/expenses/queries'
import { useOrganization } from '@/features/workspace/workspace-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { listCountries } from '@/lib/i18n/regions'
import {
  formatCurrencyZeroPlaceholder,
  getCurrencySymbol,
  minorToDecimalString,
  parseMoneyToMinor,
} from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { Driver, DriverStatus, DriverType } from '@/types/database'

interface DriverFormValues {
  fullName: string
  dateOfBirth: string
  phone: string
  email: string
  driverType: DriverType
  status: DriverStatus
  defaultVehicleId: string
  licenseNumber: string
  licenseClass: string
  licenseCountry: string
  licenseIssuedOn: string
  licenseExpiresOn: string
  commercialPermitNumber: string
  commercialPermitExpiresOn: string
  dailyAllowance: string
  notes: string
}

function emptyDriverForm(defaultCountry: string): DriverFormValues {
  return {
    fullName: '',
    dateOfBirth: '',
    phone: '',
    email: '',
    driverType: 'chauffeur',
    status: 'active',
    defaultVehicleId: '',
    licenseNumber: '',
    licenseClass: '',
    licenseCountry: defaultCountry,
    licenseIssuedOn: '',
    licenseExpiresOn: '',
    commercialPermitNumber: '',
    commercialPermitExpiresOn: '',
    dailyAllowance: '',
    notes: '',
  }
}

function driverToForm(driver: Driver, currency: string): DriverFormValues {
  return {
    fullName: driver.full_name,
    dateOfBirth: driver.date_of_birth ?? '',
    phone: driver.phone ?? '',
    email: driver.email ?? '',
    driverType: driver.driver_type,
    status: driver.status,
    defaultVehicleId: driver.default_vehicle_id ?? '',
    licenseNumber: driver.license_number ?? '',
    licenseClass: driver.license_class ?? '',
    licenseCountry: driver.license_country ?? '',
    licenseIssuedOn: driver.license_issued_on ?? '',
    licenseExpiresOn: driver.license_expires_on ?? '',
    commercialPermitNumber: driver.commercial_permit_number ?? '',
    commercialPermitExpiresOn: driver.commercial_permit_expires_on ?? '',
    dailyAllowance:
      driver.daily_allowance_minor > 0
        ? minorToDecimalString(driver.daily_allowance_minor, currency)
        : '',
    notes: driver.notes ?? '',
  }
}

function DriverFormBody({ existing }: { existing: Driver | null }) {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const navigate = useNavigate()
  const toast = useToast()
  const createDriver = useCreateDriver()
  const updateDriver = useUpdateDriver()
  const vehiclesQuery = useVehicleOptions(true)
  const countries = useMemo(() => listCountries(activeLocale), [activeLocale])

  const currency = existing?.currency ?? organization.default_currency
  const [form, setForm] = useState<DriverFormValues>(() =>
    existing
      ? driverToForm(existing, existing.currency)
      : emptyDriverForm(organization.country_code ?? ''),
  )
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [submitError, setSubmitError] = useState<string | null>(null)

  const vehicles = vehiclesQuery.data ?? []
  const isSaving = createDriver.isPending || updateDriver.isPending

  const clearFieldError = (key: string) => {
    setFieldErrors((prev) => {
      if (!(key in prev)) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setSubmitError(null)
    const nextErrors: Record<string, string> = {}

    const fullName = form.fullName.trim()
    if (!fullName) {
      nextErrors.fullName = t('workspace.extra.fleetPeopleDeep.driverNameRequired')
    }

    const trimmedPhone = form.phone.trim()
    if (trimmedPhone) {
      const digits = trimmedPhone.replace(/\D/g, '')
      if (!/^[\d\s+().-]+$/.test(trimmedPhone) || digits.length < 6) {
        nextErrors.phone = t('workspace.extra.fleetPeopleDeep.driverPhoneInvalid')
      }
    }

    const trimmedEmail = form.email.trim()
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      nextErrors.email = t('workspace.extra.fleetPeopleDeep.driverEmailInvalid')
    }

    if (form.dateOfBirth) {
      const todayIso = new Date().toISOString().slice(0, 10)
      if (form.dateOfBirth > todayIso) {
        nextErrors.dateOfBirth = t('workspace.extra.fleetPeopleDeep.dobFutureError')
      } else {
        const dob = new Date(`${form.dateOfBirth}T00:00:00Z`)
        const now = new Date()
        const minBirth = new Date(
          Date.UTC(now.getUTCFullYear() - 18, now.getUTCMonth(), now.getUTCDate()),
        )
        if (!Number.isNaN(dob.getTime()) && dob > minBirth) {
          nextErrors.dateOfBirth = t('workspace.extra.fleetPeopleDeep.driverMinAgeError')
        }
      }
    }

    const allowanceMinor =
      form.dailyAllowance.trim() === '' ? 0 : parseMoneyToMinor(form.dailyAllowance, currency)
    if (allowanceMinor === null || allowanceMinor < 0) {
      nextErrors.dailyAllowance = t('workspace.extra.fleetPeopleDeep.driverRateInvalid')
    }

    if (
      form.licenseIssuedOn &&
      form.licenseExpiresOn &&
      form.licenseExpiresOn < form.licenseIssuedOn
    ) {
      nextErrors.licenseExpiresOn = t('workspace.extra.fleetPeopleDeep.expiryAfterIssueError')
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors)
      setSubmitError(t('workspace.extra.fleetPeopleDeep.checkHighlightedBelow'))
      return
    }
    setFieldErrors({})

    const payload = {
      fullName,
      nameAr: null,
      dateOfBirth: form.dateOfBirth || null,
      phone: trimmedPhone || null,
      email: trimmedEmail || null,
      driverType: form.driverType,
      status: form.status,
      defaultVehicleId: form.defaultVehicleId || null,
      licenseNumber: form.licenseNumber.trim() || null,
      licenseClass: form.licenseClass.trim() || null,
      licenseCountry: form.licenseCountry || null,
      licenseIssuedOn: form.licenseIssuedOn || null,
      licenseExpiresOn: form.licenseExpiresOn || null,
      commercialPermitNumber: form.commercialPermitNumber.trim() || null,
      commercialPermitExpiresOn: form.commercialPermitExpiresOn || null,
      currency,
      dailyAllowanceMinor: allowanceMinor!,
      notes: form.notes.trim() || null,
    }

    try {
      if (existing) {
        await updateDriver.mutateAsync({ driverId: existing.id, input: payload })
        toast.success(
          t('workspace.extra.fleetPeopleDeep.driverUpdatedToast'),
          t('workspace.extra.fleetPeopleDeep.driverUpdatedDesc', { name: fullName }),
        )
      } else {
        await createDriver.mutateAsync(payload)
        toast.success(
          t('workspace.extra.fleetPeopleDeep.driverAddedToast'),
          t('workspace.extra.fleetPeopleDeep.driverAddedDesc', { name: fullName }),
        )
      }
      void navigate(paths.drivers, { replace: true })
    } catch (cause) {
      setSubmitError(toErrorMessage(cause))
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-6" noValidate>
      {submitError ? <Alert tone="critical">{submitError}</Alert> : null}

      <Card>
        <CardHeader
          title={t('workspace.extra.peopleAndSettingsUi.driverProfile')}
          description={t('workspace.extra.peopleAndSettingsUi.driverProfileDesc')}
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field
              label={t('workspace.extra.fleetPeopleDeep.fullNameLabel')}
              required
              {...(fieldErrors.fullName ? { error: fieldErrors.fullName } : {})}
            >
              <Input
                autoFocus
                maxLength={160}
                value={form.fullName}
                onChange={(e) => {
                  clearFieldError('fullName')
                  setForm((f) => ({ ...f, fullName: e.target.value }))
                }}
                placeholder={t('workspace.extra.fleetPeopleDeep.driverNamePlaceholder')}
              />
            </Field>
            <Field
              label={t('workspace.extra.fleetPeopleDeep.dateOfBirthLabel')}
              {...(fieldErrors.dateOfBirth ? { error: fieldErrors.dateOfBirth } : {})}
            >
              <Input
                type="date"
                value={form.dateOfBirth}
                onChange={(e) => {
                  clearFieldError('dateOfBirth')
                  setForm((f) => ({ ...f, dateOfBirth: e.target.value }))
                }}
              />
            </Field>
            <Field label={t('workspace.extra.fleetPeopleDeep.driverTypeLabel')}>
              <Select
                value={form.driverType}
                options={[...DRIVER_TYPE_OPTIONS]}
                onChange={(e) =>
                  setForm((f) => ({ ...f, driverType: e.target.value as DriverType }))
                }
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field
              label={t('workspace.extra.fleetPeopleDeep.phoneLabel')}
              {...(fieldErrors.phone ? { error: fieldErrors.phone } : {})}
            >
              <Input
                maxLength={40}
                value={form.phone}
                onChange={(e) => {
                  clearFieldError('phone')
                  setForm((f) => ({ ...f, phone: e.target.value }))
                }}
                placeholder="+91 98765 43210"
              />
            </Field>
            <Field
              label={t('workspace.extra.fleetPeopleDeep.emailLabel')}
              {...(fieldErrors.email ? { error: fieldErrors.email } : {})}
            >
              <Input
                type="email"
                maxLength={320}
                value={form.email}
                onChange={(e) => {
                  clearFieldError('email')
                  setForm((f) => ({ ...f, email: e.target.value }))
                }}
                placeholder="driver@agency.com"
              />
            </Field>
            <Field label={t('workspace.extra.fleetPeopleDeep.statusLabel')}>
              <Select
                value={form.status}
                options={[...DRIVER_STATUS_OPTIONS]}
                onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as DriverStatus }))}
              />
            </Field>
          </div>

          <Field label={t('workspace.extra.fleetPeopleDeep.defaultAssignedVehicle')}>
            <Select
              value={form.defaultVehicleId}
              options={[
                { value: '', label: t('workspace.extra.fleetPeopleDeep.unassignedOption') },
                ...vehicles.map((v) => ({
                  value: v.id,
                  label: `${v.registration_plate} · ${v.make} ${v.model}`,
                })),
              ]}
              onChange={(e) => setForm((f) => ({ ...f, defaultVehicleId: e.target.value }))}
            />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={t('workspace.extra.fleetPeopleDeep.licencePermitTitle')}
          description={t('workspace.extra.fleetPeopleDeep.licencePermitDesc')}
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t('workspace.extra.fleetPeopleDeep.licenceNumberLabel')}>
              <Input
                maxLength={64}
                value={form.licenseNumber}
                onChange={(e) => setForm((f) => ({ ...f, licenseNumber: e.target.value }))}
              />
            </Field>
            <Field label={t('workspace.extra.fleetPeopleDeep.licenceClassLabel')}>
              <Input
                maxLength={40}
                placeholder={t('workspace.extra.fleetPeopleDeep.licenceClassPlaceholder')}
                value={form.licenseClass}
                onChange={(e) => setForm((f) => ({ ...f, licenseClass: e.target.value }))}
              />
            </Field>
            <Field label={t('workspace.extra.fleetPeopleDeep.issuingCountryLabel')}>
              <Select
                value={form.licenseCountry}
                options={[
                  { value: '', label: t('workspace.extra.fleetPeopleDeep.selectCountryOption') },
                  ...countries,
                ]}
                onChange={(e) => setForm((f) => ({ ...f, licenseCountry: e.target.value }))}
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label={t('workspace.extra.fleetPeopleDeep.issuedOn')}>
              <Input
                type="date"
                value={form.licenseIssuedOn}
                onChange={(e) => {
                  clearFieldError('licenseExpiresOn')
                  setForm((f) => ({ ...f, licenseIssuedOn: e.target.value }))
                }}
              />
            </Field>
            <Field
              label={t('workspace.extra.fleetPeopleDeep.licenceExpiresOnLabel')}
              {...(fieldErrors.licenseExpiresOn ? { error: fieldErrors.licenseExpiresOn } : {})}
            >
              <Input
                type="date"
                value={form.licenseExpiresOn}
                onChange={(e) => {
                  clearFieldError('licenseExpiresOn')
                  setForm((f) => ({ ...f, licenseExpiresOn: e.target.value }))
                }}
              />
            </Field>
            <Field label={t('workspace.extra.fleetPeopleDeep.commercialBadgeLabel')}>
              <Input
                maxLength={64}
                value={form.commercialPermitNumber}
                onChange={(e) => setForm((f) => ({ ...f, commercialPermitNumber: e.target.value }))}
              />
            </Field>
            <Field label={t('workspace.extra.fleetPeopleDeep.permitExpiresOnLabel')}>
              <Input
                type="date"
                value={form.commercialPermitExpiresOn}
                onChange={(e) =>
                  setForm((f) => ({ ...f, commercialPermitExpiresOn: e.target.value }))
                }
              />
            </Field>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={t('workspace.extra.fleetPeopleDeep.dailyDriverChargeTitle')}
          description={t('workspace.extra.fleetPeopleDeep.dailyDriverChargeDesc')}
        />
        <CardBody className="space-y-4">
          <div className="sm:max-w-sm">
            <Field
              label={t('workspace.extra.fleetPeopleDeep.dailyDriverRateLabel', { currency })}
              hint={t('workspace.extra.fleetPeopleDeep.dailyDriverRateHint')}
              {...(fieldErrors.dailyAllowance ? { error: fieldErrors.dailyAllowance } : {})}
            >
              <Input
                inputMode="decimal"
                prefix={getCurrencySymbol(currency, activeLocale || organization.locale)}
                placeholder={formatCurrencyZeroPlaceholder(currency)}
                value={form.dailyAllowance}
                onChange={(e) => {
                  clearFieldError('dailyAllowance')
                  setForm((f) => ({ ...f, dailyAllowance: e.target.value }))
                }}
              />
            </Field>
          </div>
          <Field label={t('workspace.extra.fleetPeopleDeep.notesLabel')}>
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
          onClick={() => void navigate(paths.drivers)}
          disabled={isSaving}
        >
          {t('workspace.extra.fleetPeopleDeep.cancelBtn')}
        </Button>
        <Button type="submit" variant="primary" isLoading={isSaving}>
          {existing
            ? t('workspace.extra.fleetPeopleDeep.saveDriverBtn')
            : t('workspace.extra.fleetPeopleDeep.addDriverBtn')}
        </Button>
      </div>
    </form>
  )
}

export function DriverFormPage() {
  const { t } = useAppTranslation()
  const { driverId } = useParams<{ driverId: string }>()
  const navigate = useNavigate()
  const isEdit = Boolean(driverId)
  const driverQuery = useDriver(driverId)

  if (isEdit && driverQuery.isPending) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-72 w-full" />
      </div>
    )
  }

  if (isEdit && (driverQuery.isError || !driverQuery.data)) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <Link
          to={paths.drivers}
          className="text-ink-muted hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem]"
        >
          <ArrowLeft className="size-3.5 rtl:rotate-180" aria-hidden="true" />
          {t('nav.items.drivers')}
        </Link>
        <Card>
          <CardBody>
            <ErrorState
              error={driverQuery.error}
              title={t('workspace.extra.fleetPeopleDeep.driverNotFoundError')}
              onRetry={() => void driverQuery.refetch()}
            />
            <div className="mt-4">
              <Button variant="secondary" onClick={() => void navigate(paths.drivers)}>
                {t('workspace.extra.fleetPeopleDeep.backToDrivers')}
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>
    )
  }

  const existing = driverQuery.data ?? null

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link
          to={paths.drivers}
          className="text-ink-muted hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem]"
        >
          <ArrowLeft className="size-3.5 rtl:rotate-180" aria-hidden="true" />
          {t('nav.items.drivers')}
        </Link>
      </div>

      <PageHeader
        title={
          existing
            ? t('workspace.pages.editDriverTitle', { name: existing.full_name })
            : t('workspace.pages.newDriverTitle')
        }
        description={t('workspace.pages.driversFormDesc')}
      />

      <DriverFormBody key={existing?.id ?? 'new'} existing={existing} />
    </div>
  )
}
