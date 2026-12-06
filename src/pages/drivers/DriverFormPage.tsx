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
import { listCountries } from '@/lib/i18n/regions'
import { minorToDecimalString, parseMoneyToMinor } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { Driver, DriverStatus, DriverType } from '@/types/database'

interface DriverFormValues {
  fullName: string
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
  const organization = useOrganization()
  const navigate = useNavigate()
  const toast = useToast()
  const createDriver = useCreateDriver()
  const updateDriver = useUpdateDriver()
  const vehiclesQuery = useVehicleOptions(true)
  const countries = useMemo(() => listCountries(organization.locale), [organization.locale])

  const currency = existing?.currency ?? organization.default_currency
  const [form, setForm] = useState<DriverFormValues>(() =>
    existing
      ? driverToForm(existing, existing.currency)
      : emptyDriverForm(organization.country_code ?? ''),
  )
  const [error, setError] = useState<string | null>(null)

  const vehicles = vehiclesQuery.data ?? []
  const isSaving = createDriver.isPending || updateDriver.isPending

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)

    const fullName = form.fullName.trim()
    if (!fullName) {
      setError('Enter the driver full name.')
      return
    }

    const allowanceMinor =
      form.dailyAllowance.trim() === '' ? 0 : parseMoneyToMinor(form.dailyAllowance, currency)
    if (allowanceMinor === null || allowanceMinor < 0) {
      setError('Enter a valid non-negative daily allowance.')
      return
    }

    if (
      form.licenseIssuedOn &&
      form.licenseExpiresOn &&
      form.licenseExpiresOn < form.licenseIssuedOn
    ) {
      setError('Licence expiry date cannot be before issue date.')
      return
    }

    const payload = {
      fullName,
      phone: form.phone.trim() || null,
      email: form.email.trim() || null,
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
      dailyAllowanceMinor: allowanceMinor,
      notes: form.notes.trim() || null,
    }

    try {
      if (existing) {
        await updateDriver.mutateAsync({ driverId: existing.id, input: payload })
        toast.success('Driver updated', `${fullName} has been updated.`)
      } else {
        await createDriver.mutateAsync(payload)
        toast.success('Driver added', `${fullName} added to the directory.`)
      }
      void navigate(paths.drivers, { replace: true })
    } catch (cause) {
      setError(toErrorMessage(cause))
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-6">
      {error ? <Alert tone="critical">{error}</Alert> : null}

      <Card>
        <CardHeader
          title="Driver profile"
          description="Contact details, driver classification, and default fleet assignment."
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" required>
              <Input
                autoFocus
                maxLength={160}
                value={form.fullName}
                onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
                placeholder="e.g. Rajesh Kumar"
              />
            </Field>
            <Field label="Driver type">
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
            <Field label="Phone">
              <Input
                maxLength={40}
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                placeholder="+91 98765 43210"
              />
            </Field>
            <Field label="Email">
              <Input
                type="email"
                maxLength={320}
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                placeholder="driver@agency.com"
              />
            </Field>
            <Field label="Status">
              <Select
                value={form.status}
                options={[...DRIVER_STATUS_OPTIONS]}
                onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as DriverStatus }))}
              />
            </Field>
          </div>

          <Field label="Default assigned vehicle">
            <Select
              value={form.defaultVehicleId}
              options={[
                { value: '', label: 'Unassigned' },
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
          title="Licence & commercial permit"
          description="Tracked in Compliance & renewals with expiry reminders."
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Licence number">
              <Input
                maxLength={64}
                value={form.licenseNumber}
                onChange={(e) => setForm((f) => ({ ...f, licenseNumber: e.target.value }))}
              />
            </Field>
            <Field label="Licence class">
              <Input
                maxLength={40}
                placeholder="LMV / HMV"
                value={form.licenseClass}
                onChange={(e) => setForm((f) => ({ ...f, licenseClass: e.target.value }))}
              />
            </Field>
            <Field label="Issuing country">
              <Select
                value={form.licenseCountry}
                options={[{ value: '', label: 'Select country' }, ...countries]}
                onChange={(e) => setForm((f) => ({ ...f, licenseCountry: e.target.value }))}
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Issued on">
              <Input
                type="date"
                value={form.licenseIssuedOn}
                onChange={(e) => setForm((f) => ({ ...f, licenseIssuedOn: e.target.value }))}
              />
            </Field>
            <Field label="Licence expires on">
              <Input
                type="date"
                value={form.licenseExpiresOn}
                onChange={(e) => setForm((f) => ({ ...f, licenseExpiresOn: e.target.value }))}
              />
            </Field>
            <Field label="Commercial badge / permit">
              <Input
                maxLength={64}
                value={form.commercialPermitNumber}
                onChange={(e) => setForm((f) => ({ ...f, commercialPermitNumber: e.target.value }))}
              />
            </Field>
            <Field label="Permit expires on">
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
        <CardHeader title="Allowance & notes" />
        <CardBody className="space-y-4">
          <div className="sm:max-w-xs">
            <Field label={`Daily trip allowance (${currency})`}>
              <Input
                inputMode="decimal"
                placeholder="0.00"
                value={form.dailyAllowance}
                onChange={(e) => setForm((f) => ({ ...f, dailyAllowance: e.target.value }))}
              />
            </Field>
          </div>
          <Field label="Notes">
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
          Cancel
        </Button>
        <Button type="submit" variant="primary" isLoading={isSaving}>
          {existing ? 'Save driver' : 'Add driver'}
        </Button>
      </div>
    </form>
  )
}

export function DriverFormPage() {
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
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Drivers
        </Link>
        <Card>
          <CardBody>
            <ErrorState
              error={driverQuery.error}
              title="Driver could not be loaded"
              onRetry={() => void driverQuery.refetch()}
            />
            <div className="mt-4">
              <Button variant="secondary" onClick={() => void navigate(paths.drivers)}>
                Back to drivers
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
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Drivers
        </Link>
      </div>

      <PageHeader
        title={existing ? `Edit ${existing.full_name}` : 'Add driver'}
        description="Maintain chauffeur, freelance, or commercial driver profiles and licence compliance."
      />

      <DriverFormBody key={existing?.id ?? 'new'} existing={existing} />
    </div>
  )
}
