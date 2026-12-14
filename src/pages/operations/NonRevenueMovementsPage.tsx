import { CheckCircle2, MoreHorizontal, Pencil, Plus, Route, Trash2 } from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { vehicleDetailPath } from '@/app/routes/paths'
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  Input,
  ListPagination,
  ListToolbar,
  PageHeader,
  Select,
  SkeletonTable,
  Textarea,
  useToast,
} from '@/components/ui'
import { useDrivers } from '@/features/drivers/queries'
import { useVehicleOptions } from '@/features/expenses/queries'
import {
  MOVEMENT_STATUS_LABELS,
  MOVEMENT_STATUS_TONES,
  MOVEMENT_TYPE_LABELS,
  MOVEMENT_TYPE_OPTIONS,
} from '@/features/movements/domain'
import {
  useCreateVehicleMovement,
  useDeleteVehicleMovement,
  useUpdateVehicleMovement,
  useVehicleMovementsPage,
} from '@/features/movements/queries'
import { useDistanceUnit } from '@/features/workspace/useOrganizationSettings'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatDateTime } from '@/lib/datetime/format'
import { fromDateTimeLocalValue, toDateTimeLocalValue } from '@/lib/datetime/timezone'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { VehicleMovement, VehicleMovementStatus, VehicleMovementType } from '@/types/database'

interface MovementFormState {
  vehicleId: string
  movementType: VehicleMovementType
  driverId: string
  operatorName: string
  operatorPhone: string
  status: VehicleMovementStatus
  startedAtLocal: string
  endedAtLocal: string
  odometerOut: string
  odometerIn: string
  fuelOut: string
  fuelIn: string
  purpose: string
  notes: string
}

function emptyMovementForm(defaultVehicleId: string, timeZone: string): MovementFormState {
  return {
    vehicleId: defaultVehicleId,
    movementType: 'personal',
    driverId: '',
    operatorName: '',
    operatorPhone: '',
    status: 'out',
    startedAtLocal: toDateTimeLocalValue(new Date(), timeZone),
    endedAtLocal: '',
    odometerOut: '',
    odometerIn: '',
    fuelOut: '',
    fuelIn: '',
    purpose: '',
    notes: '',
  }
}

function movementToForm(m: VehicleMovement, timeZone: string): MovementFormState {
  return {
    vehicleId: m.vehicle_id,
    movementType: m.movement_type,
    driverId: m.driver_id ?? '',
    operatorName: m.operator_name,
    operatorPhone: m.operator_phone ?? '',
    status: m.status,
    startedAtLocal: toDateTimeLocalValue(new Date(m.started_at), timeZone),
    endedAtLocal: m.ended_at ? toDateTimeLocalValue(new Date(m.ended_at), timeZone) : '',
    odometerOut: m.odometer_out !== null ? String(m.odometer_out) : '',
    odometerIn: m.odometer_in !== null ? String(m.odometer_in) : '',
    fuelOut: m.fuel_out !== null ? String(m.fuel_out) : '',
    fuelIn: m.fuel_in !== null ? String(m.fuel_in) : '',
    purpose: m.purpose ?? '',
    notes: m.notes ?? '',
  }
}

export function NonRevenueMovementsPage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const locale = activeLocale || organization.locale
  const distanceUnit = useDistanceUnit()
  const toast = useToast()
  const [searchParams, setSearchParams] = useSearchParams()

  const canCreate = usePermission('movements.create')
  const canUpdate = usePermission('movements.update')
  const canDelete = usePermission('movements.delete')

  const vehicleFilter = searchParams.get('vehicleId') ?? ''
  const [statusFilter, setStatusFilter] = useState<VehicleMovementStatus | 'all'>('all')
  const [typeFilter, setTypeFilter] = useState<VehicleMovementType | 'all'>('all')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)

  const vehiclesQuery = useVehicleOptions(true)
  const driversQuery = useDrivers()
  const movementsQuery = useVehicleMovementsPage({
    vehicleId: vehicleFilter || undefined,
    status: statusFilter,
    movementType: typeFilter,
    search,
    page,
    pageSize: 25,
  })

  const createMovement = useCreateVehicleMovement()
  const updateMovement = useUpdateVehicleMovement()
  const deleteMovement = useDeleteVehicleMovement()

  const [editing, setEditing] = useState<
    { mode: 'create' } | { mode: 'edit'; row: VehicleMovement } | null
  >(null)
  const [returningRow, setReturningRow] = useState<VehicleMovement | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<VehicleMovement | null>(null)

  const vehicles = useMemo(() => vehiclesQuery.data ?? [], [vehiclesQuery.data])
  const drivers = useMemo(() => driversQuery.data ?? [], [driversQuery.data])
  const vehicleById = useMemo(() => new Map(vehicles.map((v) => [v.id, v])), [vehicles])

  const filteredVehicle = vehicleFilter ? vehicleById.get(vehicleFilter) : undefined

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('workspace.pages.movementsTitle')}
        description={t('workspace.pages.movementsDesc')}
        actions={
          canCreate ? (
            <Button
              variant="primary"
              leadingIcon={<Plus />}
              onClick={() => setEditing({ mode: 'create' })}
            >
              {t('workspace.extra.opsFinancingDeep.logMovementBtn')}
            </Button>
          ) : undefined
        }
      />

      <Alert tone="info">{t('workspace.extra.opsFinancingDeep.movementsUsageAlert')}</Alert>

      {filteredVehicle ? (
        <div className="border-line bg-surface-muted flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-2.5 text-sm">
          <span>
            {t('workspace.extra.fleetOpsUi.showingMovementsFor')}{' '}
            <strong>
              {filteredVehicle.make} {filteredVehicle.model} ({filteredVehicle.registration_plate})
            </strong>
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              const next = new URLSearchParams(searchParams)
              next.delete('vehicleId')
              setSearchParams(next)
              setPage(1)
            }}
          >
            {t('workspace.extra.fleetOpsUi.showAllVehicles')}
          </Button>
        </div>
      ) : null}

      <ListToolbar
        search={search}
        onSearchChange={(value) => {
          setSearch(value)
          setPage(1)
        }}
        searchPlaceholder={t('workspace.extra.fleetOpsUi.searchMovementsPlaceholder')}
        searchAriaLabel={t('workspace.extra.fleetOpsUi.searchMovementsPlaceholder')}
        activeFilterCount={(statusFilter !== 'all' ? 1 : 0) + (typeFilter !== 'all' ? 1 : 0)}
        onClearAll={() => {
          setStatusFilter('all')
          setTypeFilter('all')
          setPage(1)
        }}
      >
        <Field label={t('common.status')}>
          <Select
            aria-label={t('common.status')}
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as VehicleMovementStatus | 'all')
              setPage(1)
            }}
            options={[
              { value: 'all', label: t('workspace.ui.allStatuses') },
              { value: 'out', label: t('workspace.extra.fleetOpsUi.statusOutNow') },
              { value: 'returned', label: t('workspace.extra.rentalsUi.badgeReturned') },
              { value: 'cancelled', label: t('workspace.ui.statusCancelled') },
            ]}
          />
        </Field>
        <Field label={t('workspace.extra.fleetOpsUi.typeLabel')}>
          <Select
            aria-label={t('workspace.extra.fleetOpsUi.typeLabel')}
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value as VehicleMovementType | 'all')
              setPage(1)
            }}
            options={[
              { value: 'all', label: t('workspace.extra.fleetOpsUi.allTripTypes') },
              ...MOVEMENT_TYPE_OPTIONS.map((opt) => ({
                value: opt.value,
                label: opt.label,
              })),
            ]}
          />
        </Field>
      </ListToolbar>

      {movementsQuery.isError ? (
        <ErrorState error={movementsQuery.error} onRetry={() => void movementsQuery.refetch()} />
      ) : movementsQuery.isLoading ? (
        <Card>
          <CardBody>
            <SkeletonTable rows={5} columns={8} />
          </CardBody>
        </Card>
      ) : (movementsQuery.data?.rows ?? []).length === 0 ? (
        <EmptyState
          icon={Route}
          title={t('workspace.extra.fleetOpsUi.noMovementsTitle')}
          description={t('workspace.extra.fleetOpsUi.noMovementsDesc')}
          action={
            canCreate ? (
              <Button
                variant="primary"
                leadingIcon={<Plus />}
                onClick={() => setEditing({ mode: 'create' })}
              >
                {t('workspace.extra.fleetOpsUi.logFirstMovement')}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[48rem] text-start text-[0.8125rem]">
              <thead className="bg-surface-inset text-ink-subtle border-line border-b text-[0.75rem]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">
                    {t('workspace.extra.opsFinancingDeep.vehicleLabel')}
                  </th>
                  <th className="px-4 py-2.5 font-medium">
                    {t('workspace.extra.opsFinancingDeep.colOperatorUser')}
                  </th>
                  <th className="px-4 py-2.5 font-medium">
                    {t('workspace.extra.opsFinancingDeep.colType')}
                  </th>
                  <th className="px-4 py-2.5 font-medium">
                    {t('workspace.extra.opsFinancingDeep.colOut')}
                  </th>
                  <th className="px-4 py-2.5 font-medium">
                    {t('workspace.extra.opsFinancingDeep.colReturned')}
                  </th>
                  <th className="px-4 py-2.5 font-medium">
                    {t('workspace.extra.opsFinancingDeep.colOdometer')}
                  </th>
                  <th className="px-4 py-2.5 font-medium">
                    {t('workspace.extra.opsFinancingDeep.statusLabel')}
                  </th>
                  <th className="px-4 py-2.5 text-end font-medium">
                    {t('workspace.extra.opsFinancingDeep.actionsSrOnly')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-line divide-y">
                {(movementsQuery.data?.rows ?? []).map((row) => {
                  const vehicle = vehicleById.get(row.vehicle_id)
                  return (
                    <tr key={row.id} className="hover:bg-surface-muted/40">
                      <td className="px-4 py-3">
                        {vehicle ? (
                          <Link
                            to={vehicleDetailPath(vehicle.id)}
                            className="text-ink font-medium hover:underline"
                          >
                            {vehicle.registration_plate}
                            <span className="text-ink-subtle block text-xs font-normal">
                              {vehicle.make} {vehicle.model}
                            </span>
                          </Link>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-ink font-medium">{row.operator_name}</p>
                        {row.operator_phone ? (
                          <p className="text-ink-subtle text-xs">{row.operator_phone}</p>
                        ) : null}
                        {row.purpose ? (
                          <p className="text-ink-muted text-xs">{row.purpose}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">{MOVEMENT_TYPE_LABELS[row.movement_type]}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {formatDateTime(new Date(row.started_at), {
                          locale,
                          timeZone: organization.time_zone,
                        })}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {row.ended_at
                          ? formatDateTime(new Date(row.ended_at), {
                              locale,
                              timeZone: organization.time_zone,
                            })
                          : '—'}
                      </td>
                      <td className="numeric px-4 py-3 whitespace-nowrap">
                        {row.odometer_out !== null
                          ? `${row.odometer_out.toLocaleString(locale)}`
                          : '—'}
                        {row.odometer_in !== null
                          ? ` → ${row.odometer_in.toLocaleString(locale)} ${distanceUnit}`
                          : row.odometer_out !== null
                            ? ` ${distanceUnit}`
                            : ''}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={MOVEMENT_STATUS_TONES[row.status]}>
                          {MOVEMENT_STATUS_LABELS[row.status]}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-end whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {canUpdate && row.status === 'out' ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              leadingIcon={<CheckCircle2 />}
                              onClick={() => setReturningRow(row)}
                            >
                              {t('workspace.extra.opsFinancingDeep.returnBtn')}
                            </Button>
                          ) : null}
                          {canUpdate || canDelete ? (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  aria-label={t(
                                    'workspace.extra.opsFinancingDeep.actionsForMovementAria',
                                    { name: row.operator_name },
                                  )}
                                  className="size-8 p-0"
                                >
                                  <MoreHorizontal className="size-4" aria-hidden="true" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {canUpdate ? (
                                  <DropdownMenuItem
                                    onSelect={() => setEditing({ mode: 'edit', row })}
                                  >
                                    <Pencil aria-hidden="true" />
                                    {t('workspace.extra.opsFinancingDeep.editBtn')}
                                  </DropdownMenuItem>
                                ) : null}
                                {canDelete ? (
                                  <>
                                    {canUpdate ? <DropdownMenuSeparator /> : null}
                                    <DropdownMenuItem
                                      tone="critical"
                                      onSelect={() => setDeleteTarget(row)}
                                    >
                                      <Trash2 aria-hidden="true" />
                                      {t('workspace.extra.opsFinancingDeep.deleteBtn')}
                                    </DropdownMenuItem>
                                  </>
                                ) : null}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {movementsQuery.data && movementsQuery.data.pageCount > 1 ? (
            <div className="border-line border-t px-4 py-3">
              <ListPagination
                page={page}
                pageCount={movementsQuery.data.pageCount}
                total={movementsQuery.data.total}
                noun="movement"
                onPageChange={setPage}
              />
            </div>
          ) : null}
        </Card>
      )}

      {editing ? (
        <MovementFormDialog
          mode={editing.mode}
          initial={editing.mode === 'edit' ? editing.row : null}
          defaultVehicleId={vehicleFilter}
          vehicles={vehicles}
          drivers={drivers}
          timeZone={organization.time_zone}
          isPending={createMovement.isPending || updateMovement.isPending}
          onClose={() => setEditing(null)}
          onSubmit={async (form) => {
            const startedAt = fromDateTimeLocalValue(form.startedAtLocal, organization.time_zone)
            if (!startedAt) {
              throw new Error(t('workspace.extra.opsFinancingDeep.enterValidStartError'))
            }
            const endedAt = form.endedAtLocal
              ? fromDateTimeLocalValue(form.endedAtLocal, organization.time_zone)
              : null

            const odoOut = form.odometerOut.trim()
              ? Number.parseInt(form.odometerOut.trim(), 10)
              : null
            const odoIn = form.odometerIn.trim()
              ? Number.parseInt(form.odometerIn.trim(), 10)
              : null
            const fuelOut = form.fuelOut.trim() ? Number.parseInt(form.fuelOut.trim(), 10) : null
            const fuelIn = form.fuelIn.trim() ? Number.parseInt(form.fuelIn.trim(), 10) : null

            if (editing.mode === 'create') {
              await createMovement.mutateAsync({
                vehicleId: form.vehicleId,
                driverId: form.driverId || null,
                operatorName: form.operatorName.trim(),
                operatorPhone: form.operatorPhone.trim() || null,
                movementType: form.movementType,
                status: endedAt ? 'returned' : form.status,
                startedAt: startedAt.toISOString(),
                endedAt: endedAt ? endedAt.toISOString() : null,
                odometerOut: Number.isFinite(odoOut) ? odoOut : null,
                odometerIn: Number.isFinite(odoIn) ? odoIn : null,
                fuelOut: Number.isFinite(fuelOut) ? fuelOut : null,
                fuelIn: Number.isFinite(fuelIn) ? fuelIn : null,
                purpose: form.purpose.trim() || null,
                notes: form.notes.trim() || null,
              })
              toast.success(t('workspace.extra.opsFinancingDeep.movementLoggedToast'))
            } else {
              await updateMovement.mutateAsync({
                movementId: editing.row.id,
                vehicleId: form.vehicleId,
                driverId: form.driverId || null,
                operatorName: form.operatorName.trim(),
                operatorPhone: form.operatorPhone.trim() || null,
                movementType: form.movementType,
                status: form.status,
                startedAt: startedAt.toISOString(),
                endedAt: endedAt ? endedAt.toISOString() : null,
                odometerOut: Number.isFinite(odoOut) ? odoOut : null,
                odometerIn: Number.isFinite(odoIn) ? odoIn : null,
                fuelOut: Number.isFinite(fuelOut) ? fuelOut : null,
                fuelIn: Number.isFinite(fuelIn) ? fuelIn : null,
                purpose: form.purpose.trim() || null,
                notes: form.notes.trim() || null,
              })
              toast.success(t('workspace.extra.opsFinancingDeep.movementUpdatedToast'))
            }
            setEditing(null)
          }}
        />
      ) : null}

      {returningRow ? (
        <ReturnMovementDialog
          movement={returningRow}
          timeZone={organization.time_zone}
          isPending={updateMovement.isPending}
          onClose={() => setReturningRow(null)}
          onConfirm={async (payload) => {
            await updateMovement.mutateAsync({
              movementId: returningRow.id,
              status: 'returned',
              endedAt: payload.endedAt,
              odometerIn: payload.odometerIn,
              fuelIn: payload.fuelIn,
              notes: payload.notes,
            })
            toast.success(t('workspace.extra.opsFinancingDeep.movementReturnedToast'))
            setReturningRow(null)
          }}
        />
      ) : null}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title={t('workspace.extra.opsFinancingDeep.deleteMovementTitle')}
        description={t('workspace.extra.opsFinancingDeep.deleteMovementDesc')}
        confirmLabel={t('workspace.extra.opsFinancingDeep.deleteBtn')}
        tone="danger"
        isPending={deleteMovement.isPending}
        onConfirm={async () => {
          if (!deleteTarget) return
          try {
            await deleteMovement.mutateAsync(deleteTarget.id)
            toast.success(t('workspace.extra.opsFinancingDeep.movementDeletedToast'))
            setDeleteTarget(null)
          } catch (error) {
            toast.error(
              t('workspace.extra.opsFinancingDeep.couldNotDeleteMovementToast'),
              toErrorMessage(error),
            )
          }
        }}
      />
    </div>
  )
}

function MovementFormDialog({
  mode,
  initial,
  defaultVehicleId,
  vehicles,
  drivers,
  timeZone,
  isPending,
  onClose,
  onSubmit,
}: {
  mode: 'create' | 'edit'
  initial: VehicleMovement | null
  defaultVehicleId: string
  vehicles: ReadonlyArray<{
    id: string
    make: string
    model: string
    registration_plate: string
    odometer?: number | null
  }>
  drivers: ReadonlyArray<{ id: string; full_name: string; phone: string | null }>
  timeZone: string
  isPending: boolean
  onClose: () => void
  onSubmit: (form: MovementFormState) => Promise<void>
}) {
  const { t } = useAppTranslation()
  const [form, setForm] = useState<MovementFormState>(() =>
    initial
      ? movementToForm(initial, timeZone)
      : emptyMovementForm(defaultVehicleId || vehicles[0]?.id || '', timeZone),
  )
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!form.vehicleId) {
      setError(t('workspace.extra.opsFinancingDeep.selectVehicleErrorShort'))
      return
    }
    if (!form.operatorName.trim()) {
      setError(t('workspace.extra.opsFinancingDeep.enterOperatorNameError'))
      return
    }
    try {
      await onSubmit(form)
    } catch (err) {
      setError(toErrorMessage(err))
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        size="lg"
        title={
          mode === 'create'
            ? t('workspace.extra.opsFinancingDeep.logMovementTitle')
            : t('workspace.extra.opsFinancingDeep.editMovementTitle')
        }
        description={t('workspace.extra.opsFinancingDeep.movementDialogDesc')}
        footer={
          <>
            <Button variant="ghost" onClick={onClose} disabled={isPending}>
              {t('workspace.extra.opsFinancingDeep.cancelBtn')}
            </Button>
            <Button type="submit" form="movement-form" variant="primary" isLoading={isPending}>
              {mode === 'create'
                ? t('workspace.extra.opsFinancingDeep.saveMovementBtn')
                : t('workspace.extra.opsFinancingDeep.updateMovementBtn')}
            </Button>
          </>
        }
      >
        <form id="movement-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {error ? <Alert tone="critical">{error}</Alert> : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('workspace.extra.opsFinancingDeep.vehicleLabel')} required>
              <Select
                value={form.vehicleId}
                onChange={(e) => {
                  const chosen = vehicles.find((v) => v.id === e.target.value)
                  setForm((prev) => ({
                    ...prev,
                    vehicleId: e.target.value,
                    odometerOut:
                      prev.odometerOut === '' &&
                      chosen?.odometer !== null &&
                      chosen?.odometer !== undefined
                        ? String(chosen.odometer)
                        : prev.odometerOut,
                  }))
                }}
                options={[
                  { value: '', label: t('workspace.extra.opsFinancingDeep.selectVehicleOption') },
                  ...vehicles.map((v) => ({
                    value: v.id,
                    label: `${v.registration_plate} · ${v.make} ${v.model}`,
                  })),
                ]}
              />
            </Field>
            <Field label={t('workspace.extra.opsFinancingDeep.movementTypeLabel')} required>
              <Select
                value={form.movementType}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    movementType: e.target.value as VehicleMovementType,
                  }))
                }
                options={MOVEMENT_TYPE_OPTIONS.map((opt) => ({
                  value: opt.value,
                  label: opt.label,
                }))}
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t('workspace.extra.opsFinancingDeep.staffDriverOptionalLabel')}>
              <Select
                value={form.driverId}
                onChange={(e) => {
                  const driver = drivers.find((d) => d.id === e.target.value)
                  setForm((prev) => ({
                    ...prev,
                    driverId: e.target.value,
                    operatorName: driver ? driver.full_name : prev.operatorName,
                    operatorPhone: driver?.phone ? driver.phone : prev.operatorPhone,
                  }))
                }}
                options={[
                  {
                    value: '',
                    label: t('workspace.extra.opsFinancingDeep.customOtherPersonOption'),
                  },
                  ...drivers.map((d) => ({ value: d.id, label: d.full_name })),
                ]}
              />
            </Field>
            <Field label={t('workspace.extra.opsFinancingDeep.operatorNameLabel')} required>
              <Input
                maxLength={160}
                value={form.operatorName}
                placeholder={t('workspace.extra.opsFinancingDeep.operatorNamePlaceholder')}
                onChange={(e) => setForm((prev) => ({ ...prev, operatorName: e.target.value }))}
              />
            </Field>
            <Field label={t('workspace.extra.opsFinancingDeep.phoneLabel')}>
              <Input
                maxLength={40}
                value={form.operatorPhone}
                placeholder="+968 9..."
                onChange={(e) => setForm((prev) => ({ ...prev, operatorPhone: e.target.value }))}
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('workspace.extra.opsFinancingDeep.outDateTimeLabel')} required>
              <Input
                type="datetime-local"
                value={form.startedAtLocal}
                onChange={(e) => setForm((prev) => ({ ...prev, startedAtLocal: e.target.value }))}
              />
            </Field>
            <Field
              label={t('workspace.extra.opsFinancingDeep.returnedDateTimeLabel')}
              hint={t('workspace.extra.opsFinancingDeep.leaveEmptyIfOutHint')}
            >
              <Input
                type="datetime-local"
                value={form.endedAtLocal}
                onChange={(e) => setForm((prev) => ({ ...prev, endedAtLocal: e.target.value }))}
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <Field label={t('workspace.extra.opsFinancingDeep.odometerOutLabel')}>
              <Input
                type="number"
                min={0}
                value={form.odometerOut}
                onChange={(e) => setForm((prev) => ({ ...prev, odometerOut: e.target.value }))}
              />
            </Field>
            <Field label={t('workspace.extra.opsFinancingDeep.fuelOutPercentLabel')}>
              <Input
                type="number"
                min={0}
                max={100}
                value={form.fuelOut}
                onChange={(e) => setForm((prev) => ({ ...prev, fuelOut: e.target.value }))}
              />
            </Field>
            <Field label={t('workspace.extra.opsFinancingDeep.odometerInLabel')}>
              <Input
                type="number"
                min={0}
                value={form.odometerIn}
                onChange={(e) => setForm((prev) => ({ ...prev, odometerIn: e.target.value }))}
              />
            </Field>
            <Field label={t('workspace.extra.opsFinancingDeep.fuelInPercentLabel')}>
              <Input
                type="number"
                min={0}
                max={100}
                value={form.fuelIn}
                onChange={(e) => setForm((prev) => ({ ...prev, fuelIn: e.target.value }))}
              />
            </Field>
          </div>

          <Field label={t('workspace.extra.opsFinancingDeep.purposeLabel')}>
            <Input
              maxLength={300}
              value={form.purpose}
              placeholder={t('workspace.extra.opsFinancingDeep.purposePlaceholder')}
              onChange={(e) => setForm((prev) => ({ ...prev, purpose: e.target.value }))}
            />
          </Field>

          <Field label={t('workspace.extra.opsFinancingDeep.notesLabel')}>
            <Textarea
              rows={2}
              maxLength={2000}
              value={form.notes}
              onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
            />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ReturnMovementDialog({
  movement,
  timeZone,
  isPending,
  onClose,
  onConfirm,
}: {
  movement: VehicleMovement
  timeZone: string
  isPending: boolean
  onClose: () => void
  onConfirm: (payload: {
    endedAt: string
    odometerIn: number | null
    fuelIn: number | null
    notes: string | null
  }) => Promise<void>
}) {
  const { t } = useAppTranslation()
  const [endedAtLocal, setEndedAtLocal] = useState(() => toDateTimeLocalValue(new Date(), timeZone))
  const [odometerIn, setOdometerIn] = useState(
    movement.odometer_out !== null ? String(movement.odometer_out) : '',
  )
  const [fuelIn, setFuelIn] = useState('')
  const [notes, setNotes] = useState(movement.notes ?? '')
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    const parsed = fromDateTimeLocalValue(endedAtLocal, timeZone)
    if (!parsed) {
      setError(t('workspace.extra.opsFinancingDeep.enterValidReturnError'))
      return
    }
    const odoVal = odometerIn.trim() ? Number.parseInt(odometerIn.trim(), 10) : null
    const fuelVal = fuelIn.trim() ? Number.parseInt(fuelIn.trim(), 10) : null
    try {
      await onConfirm({
        endedAt: parsed.toISOString(),
        odometerIn: Number.isFinite(odoVal) ? odoVal : null,
        fuelIn: Number.isFinite(fuelVal) ? fuelVal : null,
        notes: notes.trim() || null,
      })
    } catch (err) {
      setError(toErrorMessage(err))
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        size="sm"
        title={t('workspace.extra.opsFinancingDeep.markMovementReturnedTitle')}
        description={t('workspace.extra.opsFinancingDeep.returningVehicleUsedByDesc', {
          name: movement.operator_name,
        })}
        footer={
          <>
            <Button variant="ghost" onClick={onClose} disabled={isPending}>
              {t('workspace.extra.opsFinancingDeep.cancelBtn')}
            </Button>
            <Button
              type="submit"
              form="return-movement-form"
              variant="primary"
              isLoading={isPending}
            >
              {t('workspace.extra.opsFinancingDeep.confirmReturnBtn')}
            </Button>
          </>
        }
      >
        <form
          id="return-movement-form"
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-4"
        >
          {error ? <Alert tone="critical">{error}</Alert> : null}
          <Field label={t('workspace.extra.opsFinancingDeep.returnedDateTimeLabel')} required>
            <Input
              type="datetime-local"
              value={endedAtLocal}
              onChange={(e) => setEndedAtLocal(e.target.value)}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('workspace.extra.opsFinancingDeep.odometerInLabel')}>
              <Input
                type="number"
                min={movement.odometer_out ?? 0}
                value={odometerIn}
                onChange={(e) => setOdometerIn(e.target.value)}
              />
            </Field>
            <Field label={t('workspace.extra.opsFinancingDeep.fuelInPercentLabel')}>
              <Input
                type="number"
                min={0}
                max={100}
                value={fuelIn}
                onChange={(e) => setFuelIn(e.target.value)}
              />
            </Field>
          </div>
          <Field label={t('workspace.extra.opsFinancingDeep.notesLabel')}>
            <Textarea
              rows={2}
              maxLength={2000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  )
}
