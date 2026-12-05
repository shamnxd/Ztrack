import {
  Archive,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'

import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  SkeletonTable,
  Textarea,
  useToast,
} from '@/components/ui'
import {
  DRIVER_STATUS_LABELS,
  DRIVER_STATUS_OPTIONS,
  DRIVER_STATUS_TONES,
  DRIVER_TYPE_LABELS,
  DRIVER_TYPE_OPTIONS,
  driverLicenseBadge,
} from '@/features/drivers/domain'
import {
  useCreateDriver,
  useDeleteDriver,
  useDrivers,
  useSetDriverArchived,
  useUpdateDriver,
} from '@/features/drivers/queries'
import { useVehicleOptions } from '@/features/expenses/queries'
import { KpiStrip } from '@/features/finance/components/KpiStrip'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { formatDate } from '@/lib/datetime/format'
import { listCountries } from '@/lib/i18n/regions'
import { formatMoney, minorToDecimalString, parseMoneyToMinor } from '@/lib/money/money'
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

function DriverFormDialog({
  driver,
  onClose,
}: {
  driver: Driver | 'new' | null
  onClose: () => void
}) {
  const organization = useOrganization()
  const toast = useToast()
  const createDriver = useCreateDriver()
  const updateDriver = useUpdateDriver()
  const vehiclesQuery = useVehicleOptions(driver !== null)
  const countries = useMemo(() => listCountries(organization.locale), [organization.locale])

  const existing = driver !== 'new' && driver !== null ? driver : null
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
      form.dailyAllowance.trim() === ''
        ? 0
        : parseMoneyToMinor(form.dailyAllowance, organization.default_currency)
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
      currency: existing?.currency ?? organization.default_currency,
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
      onClose()
    } catch (cause) {
      setError(toErrorMessage(cause))
    }
  }

  return (
    <Dialog open={driver !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title={existing ? `Edit ${existing.full_name}` : 'Add driver'}
        description="Maintain chauffeur, freelance, or commercial driver profiles and licence compliance."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={onClose} disabled={isSaving}>
              Cancel
            </Button>
            <Button type="submit" form="driver-form" variant="primary" isLoading={isSaving}>
              {existing ? 'Save driver' : 'Add driver'}
            </Button>
          </>
        }
      >
        <form id="driver-form" onSubmit={(e) => void submit(e)} className="space-y-4">
          {error ? <Alert tone="critical">{error}</Alert> : null}

          <div className="grid gap-3 sm:grid-cols-2">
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

          <div className="grid gap-3 sm:grid-cols-3">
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

          <div className="grid gap-3 sm:grid-cols-2">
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
            <Field
              label={`Daily trip allowance (${existing?.currency ?? organization.default_currency})`}
            >
              <Input
                inputMode="decimal"
                placeholder="0.00"
                value={form.dailyAllowance}
                onChange={(e) => setForm((f) => ({ ...f, dailyAllowance: e.target.value }))}
              />
            </Field>
          </div>

          <div className="border-line space-y-3 rounded-md border p-3">
            <p className="text-ink text-[0.75rem] font-semibold">Licence & permit details</p>
            <div className="grid gap-3 sm:grid-cols-3">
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
            <div className="grid gap-3 sm:grid-cols-3">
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
                  onChange={(e) =>
                    setForm((f) => ({ ...f, commercialPermitNumber: e.target.value }))
                  }
                />
              </Field>
            </div>
          </div>

          <Field label="Notes">
            <Textarea
              rows={2}
              maxLength={2000}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
            />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function DriversPage() {
  const organization = useOrganization()
  const toast = useToast()
  const canCreate = usePermission('drivers.create')
  const canUpdate = usePermission('drivers.update')
  const canDelete = usePermission('drivers.delete')

  const [includeArchived, setIncludeArchived] = useState(false)
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<'' | DriverType>('')
  const [statusFilter, setStatusFilter] = useState<'' | DriverStatus | 'expiring'>('')
  const [editing, setEditing] = useState<Driver | 'new' | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Driver | null>(null)

  const driversQuery = useDrivers(includeArchived)
  const vehiclesQuery = useVehicleOptions()
  const setArchived = useSetDriverArchived()
  const deleteDriver = useDeleteDriver()

  const drivers = useMemo(() => driversQuery.data ?? [], [driversQuery.data])
  const vehicleById = useMemo(
    () => new Map((vehiclesQuery.data ?? []).map((v) => [v.id, v])),
    [vehiclesQuery.data],
  )

  const summary = useMemo(() => {
    const active = drivers.filter((d) => !d.archived_at)
    let available = 0
    let dueSoon = 0
    let expired = 0
    for (const d of active) {
      if (d.status === 'active') available += 1
      const badge = driverLicenseBadge(d, organization.time_zone)
      if (badge.state === 'due-soon') dueSoon += 1
      if (badge.state === 'expired') expired += 1
    }
    return { total: active.length, available, dueSoon, expired }
  }, [drivers, organization.time_zone])

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return drivers.filter((driver) => {
      if (typeFilter && driver.driver_type !== typeFilter) return false
      const licence = driverLicenseBadge(driver, organization.time_zone)
      if (statusFilter === 'expiring') {
        if (licence.state !== 'due-soon' && licence.state !== 'expired') return false
      } else if (statusFilter && driver.status !== statusFilter) {
        return false
      }
      if (!needle) return true
      return (
        driver.full_name.toLowerCase().includes(needle) ||
        (driver.phone ?? '').toLowerCase().includes(needle) ||
        (driver.license_number ?? '').toLowerCase().includes(needle)
      )
    })
  }, [drivers, search, typeFilter, statusFilter, organization.time_zone])

  return (
    <div className="space-y-6">
      <PageHeader
        title="Drivers"
        description={`Chauffeurs, freelance, and fleet drivers for ${organization.name} with licence expiry tracking.`}
        actions={
          canCreate ? (
            <Button variant="primary" leadingIcon={<Plus />} onClick={() => setEditing('new')}>
              Add driver
            </Button>
          ) : undefined
        }
      />

      <KpiStrip
        isLoading={driversQuery.isLoading}
        items={[
          { label: 'Active drivers', value: String(summary.total), icon: Users },
          {
            label: 'Available now',
            value: String(summary.available),
            tone: 'positive',
            icon: UserCheck,
          },
          {
            label: 'Expiring within 30d',
            value: String(summary.dueSoon),
            tone: summary.dueSoon > 0 ? 'caution' : 'default',
            icon: ShieldAlert,
          },
          {
            label: 'Expired licences',
            value: String(summary.expired),
            tone: summary.expired > 0 ? 'critical' : 'default',
            icon: ShieldCheck,
          },
        ]}
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search
            className="text-ink-subtle pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2"
            aria-hidden="true"
          />
          <Input
            aria-label="Search drivers"
            placeholder="Search name, phone, or licence…"
            className="ps-8"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="w-44">
          <Select
            aria-label="Filter by driver type"
            value={typeFilter}
            options={[{ value: '', label: 'All driver types' }, ...DRIVER_TYPE_OPTIONS]}
            onChange={(e) => setTypeFilter(e.target.value as '' | DriverType)}
          />
        </div>
        <div className="w-44">
          <Select
            aria-label="Filter by status"
            value={statusFilter}
            options={[
              { value: '', label: 'All statuses' },
              ...DRIVER_STATUS_OPTIONS,
              { value: 'expiring', label: 'Expiring / expired licence' },
            ]}
            onChange={(e) => setStatusFilter(e.target.value as '' | DriverStatus | 'expiring')}
          />
        </div>
        <Button
          variant={includeArchived ? 'secondary' : 'ghost'}
          size="sm"
          onClick={() => setIncludeArchived((v) => !v)}
        >
          {includeArchived ? 'Hiding archived: Off' : 'Show archived'}
        </Button>
      </div>

      {driversQuery.isLoading ? (
        <SkeletonTable rows={5} columns={5} />
      ) : driversQuery.isError ? (
        <Card>
          <CardBody>
            <ErrorState
              error={driversQuery.error}
              title="Drivers could not be loaded"
              onRetry={() => void driversQuery.refetch()}
            />
          </CardBody>
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={UserCheck}
              title={drivers.length === 0 ? 'No drivers added yet' : 'No drivers match this filter'}
              description={
                drivers.length === 0
                  ? 'Add company chauffeurs or verified drivers to track licences, expiries, and trip allowances.'
                  : 'Clear the search or status filters to see more drivers.'
              }
              action={
                drivers.length === 0 && canCreate ? (
                  <Button variant="primary" size="sm" onClick={() => setEditing('new')}>
                    Add your first driver
                  </Button>
                ) : undefined
              }
            />
          </CardBody>
        </Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[46rem] text-[0.8125rem]">
              <thead>
                <tr className="border-line text-ink-subtle text-2xs border-b tracking-wide uppercase">
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Driver
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Type & vehicle
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Licence & expiry
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-end font-medium">
                    Daily allowance
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-end font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-line divide-y">
                {filtered.map((driver) => {
                  const vehicle = driver.default_vehicle_id
                    ? vehicleById.get(driver.default_vehicle_id)
                    : undefined
                  const licence = driverLicenseBadge(driver, organization.time_zone)

                  return (
                    <tr key={driver.id} className="hover:bg-surface-muted/50">
                      <td className="px-4 py-2.5">
                        <p className="text-ink font-medium">
                          {driver.full_name}
                          {driver.archived_at ? (
                            <span className="text-ink-subtle ms-1.5 text-[0.75rem]">
                              (archived)
                            </span>
                          ) : null}
                        </p>
                        <p className="text-ink-subtle text-[0.75rem]">
                          {[driver.phone, driver.email].filter(Boolean).join(' · ') || 'No contact'}
                        </p>
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge tone="neutral">{DRIVER_TYPE_LABELS[driver.driver_type]}</Badge>
                        {vehicle ? (
                          <p className="text-ink-subtle mt-1 text-[0.75rem]">
                            <span className="identifier">{vehicle.registration_plate}</span> ·{' '}
                            {vehicle.make} {vehicle.model}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="identifier text-ink">
                            {driver.license_number ?? 'No licence #'}
                          </span>
                          <Badge tone={licence.tone}>{licence.label}</Badge>
                        </div>
                        {driver.license_expires_on ? (
                          <p className="text-ink-subtle mt-0.5 text-[0.75rem]">
                            Expires{' '}
                            {formatDate(new Date(`${driver.license_expires_on}T00:00:00Z`), {
                              locale: organization.locale,
                              timeZone: 'UTC',
                            })}
                          </p>
                        ) : null}
                      </td>
                      <td className="numeric px-4 py-2.5 text-end">
                        {driver.daily_allowance_minor > 0
                          ? formatMoney(driver.daily_allowance_minor, driver.currency, {
                              locale: organization.locale,
                            })
                          : '—'}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge tone={DRIVER_STATUS_TONES[driver.status]} withDot>
                          {DRIVER_STATUS_LABELS[driver.status]}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-end whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {canUpdate ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={`Edit ${driver.full_name}`}
                              onClick={() => setEditing(driver)}
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                            </Button>
                          ) : null}
                          {canUpdate ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={
                                driver.archived_at
                                  ? `Restore ${driver.full_name}`
                                  : `Archive ${driver.full_name}`
                              }
                              onClick={() =>
                                void setArchived
                                  .mutateAsync({
                                    driverId: driver.id,
                                    archived: !driver.archived_at,
                                  })
                                  .then(() =>
                                    toast.success(
                                      driver.archived_at ? 'Driver restored' : 'Driver archived',
                                    ),
                                  )
                              }
                            >
                              {driver.archived_at ? (
                                <RotateCcw className="size-3.5" aria-hidden="true" />
                              ) : (
                                <Archive className="size-3.5" aria-hidden="true" />
                              )}
                            </Button>
                          ) : null}
                          {canDelete ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={`Delete ${driver.full_name}`}
                              onClick={() => setDeleteTarget(driver)}
                            >
                              <Trash2 className="text-critical-600 size-3.5" aria-hidden="true" />
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <DriverFormDialog
        key={editing === null ? 'closed' : editing === 'new' ? 'new' : editing.id}
        driver={editing}
        onClose={() => setEditing(null)}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title={deleteTarget ? `Delete ${deleteTarget.full_name}?` : 'Delete driver'}
        description="Removes this driver record permanently. Any payable bills linked to them remain intact."
        confirmLabel="Delete driver"
        tone="danger"
        isPending={deleteDriver.isPending}
        onConfirm={() => {
          if (!deleteTarget) return
          void deleteDriver
            .mutateAsync(deleteTarget.id)
            .then(() => {
              toast.success('Driver deleted')
              setDeleteTarget(null)
            })
            .catch((cause) => toast.error('Could not delete driver', toErrorMessage(cause)))
        }}
      />
    </div>
  )
}
