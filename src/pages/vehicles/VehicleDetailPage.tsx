import {
  ArchiveRestore,
  ArrowLeft,
  Archive as ArchiveIcon,
  FileSignature,
  Gauge,
  MoreHorizontal,
  Pencil,
  Route,
  Trash2,
} from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { paths, rentalDetailPath, vehicleEditPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  useToast,
} from '@/components/ui'
import { VehicleCostPanel } from '@/features/expenses/components/VehicleCostPanel'
import { VehicleFinancingPanel } from '@/features/financing/components/VehicleFinancingPanel'
import { MAINTENANCE_STATUS_LABELS, MAINTENANCE_STATUS_TONES } from '@/features/fleet-ops/domain'
import { useMaintenanceRecords } from '@/features/fleet-ops/queries'
import { VehicleGpsPanel } from '@/features/gps/components/VehicleGpsPanel'
import { TOLL_STATUS_LABELS, TOLL_STATUS_TONES } from '@/features/tolls/domain'
import { useTollsAndFines } from '@/features/tolls/queries'
import { VehicleCompliancePanel } from '@/features/vehicles/components/VehicleCompliancePanel'
import { VehicleDocuments } from '@/features/vehicles/components/VehicleDocuments'
import { VehiclePhotos } from '@/features/vehicles/components/VehiclePhotos'
import { VehicleStatusBadge } from '@/features/vehicles/components/VehicleStatusBadge'
import { vehicleStatusHint } from '@/features/vehicles/components/vehicle-status'
import { VehicleThumbnail } from '@/features/vehicles/components/VehicleThumbnail'
import {
  useArchiveVehicle,
  useDeleteVehicle,
  useRestoreVehicle,
  useSetVehicleStatus,
  useUpdateOdometer,
  useVehicle,
  useVehicleImages,
  useVehiclePhotoUrls,
  useVehicleUsage,
} from '@/features/vehicles/queries'
import { VEHICLE_STATUS_OPTIONS } from '@/features/vehicles/schemas'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { useComplianceOptions, useDistanceUnit } from '@/features/workspace/useOrganizationSettings'
import {
  useOrganization,
  usePermission,
  usePlanFeature,
} from '@/features/workspace/workspace-context'
import { formatDate, formatDateTime } from '@/lib/datetime/format'
import { formatMoney } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import { useIsMobileV2 } from '@/lib/utils/use-is-desktop'
import type { VehicleOperationalStatus } from '@/types/database'

/**
 * Everything about one vehicle.
 *
 * Ordered by how often it is needed: what state the car is in and what it is
 * doing sit at the top, then its facts, then paperwork. Editing happens in a
 * dialog rather than on a separate page so the surrounding context does not
 * disappear while a plate is corrected.
 */
export function VehicleDetailPage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const isMobileV2 = useIsMobileV2()
  const { vehicleId } = useParams<{ vehicleId: string }>()
  const organization = useOrganization()
  const locale = activeLocale || organization.locale
  const compliance = useComplianceOptions()
  const distanceUnit = useDistanceUnit()
  const navigate = useNavigate()
  const toast = useToast()

  const canEdit = usePermission('vehicles.update')
  const canDelete = usePermission('vehicles.delete')
  const canViewExpenses = usePermission('expenses.view')
  const canRecordExpense = usePermission('expenses.create')
  const canViewFinancing = usePermission('financing.view')
  const canCreateFinancing = usePermission('financing.create')
  const canViewMaintenance = usePermission('maintenance.view')
  const canCreateMaintenance = usePermission('maintenance.create')
  const canViewTolls = usePermission('tolls.view')
  const canCreateTolls = usePermission('tolls.create')
  const canViewRentals = usePermission('rentals.view')
  const canViewMovements = usePermission('movements.view')

  const hasGps = usePlanFeature('gps_tracking')
  const hasExpenses = usePlanFeature('expenses')
  const hasFinancing = usePlanFeature('financing')
  const hasMaintenance = usePlanFeature('maintenance')
  const hasCompliance = usePlanFeature('compliance')
  const hasTolls = usePlanFeature('tolls_and_fines')
  const hasMovements = usePlanFeature('non_revenue_movements')

  const maintenanceQuery = useMaintenanceRecords()
  const tollsQuery = useTollsAndFines()

  const [isArchiving, setIsArchiving] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [isOdometerOpen, setIsOdometerOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const vehicleQuery = useVehicle(vehicleId)
  const usageQuery = useVehicleUsage(vehicleId)
  const imagesQuery = useVehicleImages(vehicleId)
  const photoUrls = useVehiclePhotoUrls(imagesQuery.data ?? [])

  const setStatus = useSetVehicleStatus(vehicleId ?? '')
  const setOdometer = useUpdateOdometer(vehicleId ?? '')
  const archive = useArchiveVehicle(vehicleId ?? '')
  const restore = useRestoreVehicle(vehicleId ?? '')
  const remove = useDeleteVehicle(vehicleId ?? '')

  if (vehicleQuery.isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-72" />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    )
  }

  if (vehicleQuery.isError || !vehicleQuery.data) {
    // An id from another agency and an id that never existed land here
    // identically — the interface must not confirm that a record exists
    // somewhere it cannot be seen.
    return (
      <div className="space-y-6">
        <BackLink />
        <Card className="mx-auto max-w-lg">
          <ErrorState
            title={t('workspace.extra.fleetPeopleDeep.vehicleNotFoundTitle')}
            error={
              vehicleQuery.error ?? new Error(t('workspace.extra.fleetPeopleDeep.notFoundLabel'))
            }
          />
          <div className="flex justify-center pb-6">
            <Button variant="secondary" onClick={() => void navigate(paths.vehicles)}>
              {t('workspace.extra.fleetPeopleDeep.backToFleet')}
            </Button>
          </div>
        </Card>
      </div>
    )
  }

  const vehicle = vehicleQuery.data
  const usage = usageQuery.data
  const isArchived = vehicle.archived_at !== null
  const primaryPhoto = (imagesQuery.data ?? []).find((image) => image.is_primary)
  const primaryUrl = primaryPhoto ? photoUrls.get(primaryPhoto.id) : undefined

  return (
    <div className="space-y-6">
      <BackLink />

      {error ? <Alert tone="critical">{error}</Alert> : null}

      {isArchived ? (
        <Alert
          tone="info"
          title={t('workspace.extra.fleetPeopleDeep.vehicleRetiredTitle')}
          actions={
            canEdit ? (
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={<ArchiveRestore />}
                isLoading={restore.isPending}
                onClick={() =>
                  restore.mutate(undefined, {
                    onSuccess: () =>
                      toast.success(t('workspace.extra.fleetPeopleDeep.vehicleReturnedFleetToast')),
                    onError: (cause) => setError(toErrorMessage(cause)),
                  })
                }
              >
                {t('workspace.extra.fleetPeopleDeep.returnToFleetBtn')}
              </Button>
            ) : null
          }
        >
          {t('workspace.extra.fleetPeopleDeep.vehicleRetiredDesc', {
            when: formatDate(new Date(vehicle.archived_at!), {
              locale,
              timeZone: compliance.timeZone,
            }),
          })}
        </Alert>
      ) : null}

      <PageHeader
        title={`${vehicle.make} ${vehicle.model}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="identifier text-ink">{vehicle.registration_plate}</span>
            {vehicle.model_year ? <span>· {vehicle.model_year}</span> : null}
            {vehicle.color ? <span>· {vehicle.color}</span> : null}
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canEdit ? (
              <ButtonLink
                variant="secondary"
                leadingIcon={<Pencil />}
                to={vehicleEditPath(vehicle.vehicle_id)}
              >
                {t('workspace.extra.fleetPeopleDeep.editBtn')}
              </ButtonLink>
            ) : null}

            {canEdit || canViewRentals || (hasMovements && canViewMovements) ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  className="border-line-strong bg-surface text-ink-muted hover:bg-surface-muted hover:text-ink flex size-9 items-center justify-center rounded-md border shadow-raised transition-colors"
                  aria-label={t('workspace.extra.rentalsUi.moreActions')}
                >
                  <MoreHorizontal className="size-4" aria-hidden="true" />
                </DropdownMenuTrigger>

                <DropdownMenuContent align="end">
                  {canViewRentals ? (
                    <DropdownMenuItem
                      onSelect={() =>
                        void navigate(
                          `${paths.agreements}?vehicleId=${encodeURIComponent(vehicle.vehicle_id)}`,
                        )
                      }
                    >
                      <FileSignature aria-hidden="true" />
                      {t('nav.items.agreements')}
                    </DropdownMenuItem>
                  ) : null}
                  {canViewRentals || (hasMovements && canViewMovements) ? (
                    <DropdownMenuItem
                      onSelect={() =>
                        void navigate(
                          `${paths.vehicleMovements}?vehicleId=${encodeURIComponent(vehicle.vehicle_id)}`,
                        )
                      }
                    >
                      <Route aria-hidden="true" />
                      {t('nav.items.vehicleMovements')}
                    </DropdownMenuItem>
                  ) : null}
                  {(canViewRentals || (hasMovements && canViewMovements)) && canEdit ? (
                    <DropdownMenuSeparator />
                  ) : null}
                  {canEdit ? (
                    <>
                      <DropdownMenuItem onSelect={() => setIsOdometerOpen(true)}>
                        <Gauge aria-hidden="true" />
                        {t('workspace.extra.fleetPeopleDeep.recordOdometerBtn')}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      {!isArchived ? (
                        <DropdownMenuItem onSelect={() => setIsArchiving(true)}>
                          <ArchiveIcon aria-hidden="true" />
                          {t('workspace.extra.fleetPeopleDeep.retireFromFleetBtn')}
                        </DropdownMenuItem>
                      ) : null}
                      {canDelete && usage?.can_delete ? (
                        <DropdownMenuItem tone="critical" onSelect={() => setIsDeleting(true)}>
                          <Trash2 aria-hidden="true" />
                          {t('workspace.extra.fleetPeopleDeep.deletePermanentlyBtn')}
                        </DropdownMenuItem>
                      ) : null}
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        }
      />

      {/* min-w-0 on both columns: a grid item defaults to min-width:auto, so a
          single wide descendant stretches the track past the viewport. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          {/* Header: photo, state, and what it is doing now */}
          <Card>
            <div className="flex flex-col gap-5 p-5 sm:flex-row">
              <div className="sm:w-64">
                <div
                  className={
                    isMobileV2
                      ? 'border-line bg-surface-inset aspect-[4/3] overflow-hidden rounded-[14px] border lg:rounded-md'
                      : 'border-line bg-surface-inset aspect-[4/3] overflow-hidden rounded-md border'
                  }
                >
                  <VehicleThumbnail
                    url={primaryUrl}
                    make={vehicle.make}
                    model={vehicle.model}
                    size="lg"
                  />
                </div>
              </div>

              <div className="min-w-0 flex-1 space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <VehicleStatusBadge status={vehicle.effective_status} />
                  {vehicle.is_available_now ? (
                    <Badge tone="neutral">
                      {t('workspace.extra.fleetPeopleDeep.bookableNowTitle')}
                    </Badge>
                  ) : null}
                </div>

                <p className="text-ink-muted text-[0.8125rem] leading-5">
                  {vehicleStatusHint(vehicle.effective_status)}
                </p>

                <RentalContext vehicle={vehicle} locale={locale} timeZone={compliance.timeZone} />

                {canEdit && !isArchived ? (
                  <div className="border-line max-w-xs border-t pt-4">
                    <Field
                      label={t('workspace.extra.fleetPeopleDeep.operationalStatusTitle')}
                      hint={t('workspace.extra.fleetPeopleDeep.operationalStatusDesc')}
                    >
                      <Select
                        options={VEHICLE_STATUS_OPTIONS}
                        value={vehicle.operational_status}
                        disabled={setStatus.isPending}
                        onChange={(event) =>
                          setStatus.mutate(event.target.value as VehicleOperationalStatus, {
                            onSuccess: () =>
                              toast.success(
                                t('workspace.extra.fleetPeopleDeep.statusUpdatedToast'),
                              ),
                            onError: (cause) => setError(toErrorMessage(cause)),
                          })
                        }
                      />
                    </Field>
                  </div>
                ) : null}
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader title={t('workspace.extra.fleetPeopleDeep.detailsTitle')} />
            <CardBody className="p-0">
              <dl className="divide-line grid grid-cols-1 divide-y sm:grid-cols-2 sm:divide-x">
                <DetailRow label={t('workspace.extra.fleetPeopleDeep.odometerLabel')}>
                  {new Intl.NumberFormat(locale).format(vehicle.odometer)} {distanceUnit}
                </DetailRow>
                <DetailRow label={t('workspace.extra.fleetPeopleDeep.dailyRateLabel')}>
                  {formatMoney(vehicle.daily_rate_minor, vehicle.currency, {
                    locale,
                  })}
                </DetailRow>
                <DetailRow label={t('workspace.extra.fleetPeopleDeep.monthlyRateLabel')}>
                  {vehicle.monthly_rate_minor !== null && vehicle.monthly_rate_minor !== undefined
                    ? formatMoney(vehicle.monthly_rate_minor, vehicle.currency, {
                        locale,
                      })
                    : '—'}
                </DetailRow>
                <DetailRow label={t('workspace.extra.fleetPeopleDeep.vinChassisShort')}>
                  {vehicle.vin ? <span className="identifier">{vehicle.vin}</span> : '—'}
                </DetailRow>
                <DetailRow label={t('workspace.extra.fleetOpsUi.category')}>
                  {vehicle.category ?? '—'}
                </DetailRow>
                <DetailRow label={t('workspace.extra.fleetOpsUi.fuel')}>
                  {vehicle.fuel_type ||
                  (vehicle.fuel_percent !== null && vehicle.fuel_percent !== undefined)
                    ? `${vehicle.fuel_type ? formatEnum(vehicle.fuel_type) : '—'}${
                        vehicle.fuel_percent !== null && vehicle.fuel_percent !== undefined
                          ? ` · ${vehicle.fuel_percent}%`
                          : ''
                      }`
                    : '—'}
                </DetailRow>
                <DetailRow label={t('workspace.extra.fleetOpsUi.transmission')}>
                  {formatEnum(vehicle.transmission)}
                </DetailRow>
                <DetailRow label={t('workspace.extra.fleetPeopleDeep.seatsLabel')}>
                  {vehicle.seats ?? '—'}
                </DetailRow>
                <DetailRow label={t('workspace.extra.fleetPeopleDeep.addedLabel')}>
                  {formatDate(new Date(vehicle.created_at), {
                    locale,
                    timeZone: compliance.timeZone,
                  })}
                </DetailRow>
              </dl>

              {vehicle.notes ? (
                <div className="border-line border-t px-5 py-4">
                  <p className="eyebrow mb-1.5">
                    {t('workspace.extra.fleetPeopleDeep.notesLabel')}
                  </p>
                  <p className="text-ink-muted text-[0.8125rem] leading-6 whitespace-pre-line">
                    {vehicle.notes}
                  </p>
                </div>
              ) : null}
            </CardBody>
          </Card>

          {/* Where it is now, if a tracker is fitted. Directly beneath the
              recorded facts because the two odometers sit next to each other on
              purpose: one is what the device reports, the other is what a person
              wrote down, and tracking never overwrites the second. */}
          {hasGps ? (
            <VehicleGpsPanel
              vehicleId={vehicle.vehicle_id}
              locale={locale}
              timeZone={compliance.timeZone}
            />
          ) : null}

          {/* Economics. Placed under the facts rather than beside the photo:
              it is the question an owner asks second, not first. */}
          {canViewExpenses && hasExpenses ? (
            <VehicleCostPanel
              vehicleId={vehicle.vehicle_id}
              locale={locale}
              timeZone={compliance.timeZone}
              canRecord={canRecordExpense && !isArchived}
            />
          ) : null}

          {/* Financing sits below the running costs on purpose: what the car
              earns and costs to run is the operating question, and what is owed
              on it is a separate one. Merging them would produce a number that
              is neither. */}
          {canViewFinancing && hasFinancing ? (
            <VehicleFinancingPanel
              vehicleId={vehicle.vehicle_id}
              defaultCurrency={vehicle.currency}
              acquisitionMethod={vehicle.acquisition_method}
              acquiredOn={vehicle.acquired_on}
              acquisitionPriceMinor={vehicle.acquisition_price_minor}
              acquisitionCurrency={vehicle.acquisition_currency}
              acquisitionSupplier={vehicle.acquisition_supplier}
              acquisitionNotes={vehicle.acquisition_notes}
              locale={locale}
              timeZone={compliance.timeZone}
              canCreate={canCreateFinancing && !isArchived}
              canEditAcquisition={canEdit}
              canViewOperating={canViewExpenses && hasExpenses}
            />
          ) : null}

          {(hasMaintenance && canViewMaintenance) || (hasTolls && canViewTolls) ? (
            <Card>
              <CardHeader
                title={t('workspace.extra.fleetPeopleDeep.serviceRoadRecoveryTitle')}
                description={t('workspace.extra.fleetPeopleDeep.serviceRoadRecoveryDesc')}
                actions={
                  <div className="flex flex-wrap items-center gap-2">
                    {hasCompliance ? (
                      <Link
                        to={paths.compliance}
                        className="text-brand-700 text-xs font-medium hover:underline"
                      >
                        {t('workspace.extra.fleetPeopleDeep.complianceLabel')}
                      </Link>
                    ) : null}
                    {hasMaintenance && canCreateMaintenance && !isArchived ? (
                      <Link
                        to={`${paths.maintenanceNew}?vehicleId=${vehicle.vehicle_id}`}
                        className="text-brand-700 text-xs font-medium hover:underline"
                      >
                        {t('workspace.extra.fleetPeopleDeep.logServiceBtn')}
                      </Link>
                    ) : null}
                    {hasTolls && canCreateTolls && !isArchived ? (
                      <Link
                        to={`${paths.tollsFinesNew}?vehicleId=${vehicle.vehicle_id}`}
                        className="text-brand-700 text-xs font-medium hover:underline"
                      >
                        {t('workspace.extra.fleetPeopleDeep.logTollFineBtn')}
                      </Link>
                    ) : null}
                  </div>
                }
              />
              <CardBody className="space-y-4">
                {hasMaintenance && canViewMaintenance ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-ink-subtle font-medium uppercase">
                        {t('workspace.extra.fleetPeopleDeep.maintenanceHeading')}
                      </span>
                      <Link
                        to={`${paths.maintenance}?vehicleId=${vehicle.vehicle_id}`}
                        className="text-brand-700 hover:underline"
                      >
                        {t('workspace.extra.fleetPeopleDeep.viewAllLink')}
                      </Link>
                    </div>
                    {(() => {
                      const jobs = (maintenanceQuery.data ?? []).filter(
                        (r) => r.vehicle_id === vehicle.vehicle_id,
                      )
                      if (jobs.length === 0) {
                        return (
                          <p className="text-ink-subtle text-xs">
                            {t('workspace.extra.fleetPeopleDeep.noMaintenanceYet')}
                          </p>
                        )
                      }
                      return (
                        <ul className="divide-line divide-y rounded-md border">
                          {jobs.slice(0, 3).map((job) => (
                            <li
                              key={job.id}
                              className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                            >
                              <span className="text-ink truncate font-medium">{job.title}</span>
                              <div className="flex shrink-0 items-center gap-2">
                                <span className="numeric text-ink-muted">
                                  {formatMoney(
                                    job.actual_cost_minor > 0
                                      ? job.actual_cost_minor
                                      : job.estimated_cost_minor,
                                    job.currency,
                                    { locale },
                                  )}
                                </span>
                                <Badge tone={MAINTENANCE_STATUS_TONES[job.status]}>
                                  {MAINTENANCE_STATUS_LABELS[job.status]}
                                </Badge>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )
                    })()}
                  </div>
                ) : null}

                {hasTolls && canViewTolls ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-ink-subtle font-medium uppercase">
                        {t('workspace.extra.fleetPeopleDeep.tollsFinesHeading')}
                      </span>
                      <Link to={paths.tollsFines} className="text-brand-700 hover:underline">
                        {t('workspace.extra.fleetPeopleDeep.openLedgerLink')}
                      </Link>
                    </div>
                    {(() => {
                      const vehicleTolls = (tollsQuery.data ?? []).filter(
                        (t) => t.vehicle_id === vehicle.vehicle_id,
                      )
                      if (vehicleTolls.length === 0) {
                        return (
                          <p className="text-ink-subtle text-xs">
                            {t('workspace.extra.fleetPeopleDeep.noVehicleTollsYet')}
                          </p>
                        )
                      }
                      return (
                        <ul className="divide-line divide-y rounded-md border">
                          {vehicleTolls.slice(0, 3).map((item) => (
                            <li
                              key={item.id}
                              className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                            >
                              <span className="text-ink truncate font-medium">
                                {item.description}
                              </span>
                              <div className="flex shrink-0 items-center gap-2">
                                <span className="numeric text-ink-muted">
                                  {formatMoney(item.amount_minor, item.currency, {
                                    locale,
                                  })}
                                </span>
                                <Badge tone={TOLL_STATUS_TONES[item.status]}>
                                  {TOLL_STATUS_LABELS[item.status]}
                                </Badge>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )
                    })()}
                  </div>
                ) : null}
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <VehiclePhotos vehicleId={vehicle.vehicle_id} canEdit={canEdit && !isArchived} />
          </Card>
        </div>

        <div className="min-w-0 space-y-6">
          <Card>
            <VehicleCompliancePanel vehicle={vehicle} compliance={compliance} locale={locale} />
          </Card>

          <Card>
            <VehicleDocuments
              organizationId={organization.id}
              vehicleId={vehicle.vehicle_id}
              canEdit={canEdit && !isArchived}
              compliance={compliance}
              locale={locale}
            />
          </Card>

          {usage ? (
            <Card>
              <CardHeader
                title={t('workspace.extra.fleetPeopleDeep.historyTitle')}
                description={t('workspace.extra.fleetPeopleDeep.historyVehicleDesc')}
              />
              <CardBody className="p-0">
                <dl className="divide-line divide-y">
                  <UsageRow
                    label={t('workspace.extra.fleetPeopleDeep.contractsLabel')}
                    value={usage.rentals_count}
                  />
                  <UsageRow
                    label={t('workspace.extra.fleetPeopleDeep.expensesLabel')}
                    value={usage.expenses_count}
                  />
                  <UsageRow
                    label={t('workspace.extra.fleetPeopleDeep.financingPlansLabel')}
                    value={usage.financing_count}
                  />
                </dl>
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>

      {/* Odometer */}
      <OdometerDialog
        open={isOdometerOpen}
        onOpenChange={setIsOdometerOpen}
        current={vehicle.odometer}
        unit={distanceUnit}
        isPending={setOdometer.isPending}
        onSubmit={(value) =>
          setOdometer.mutate(value, {
            onSuccess: () => {
              setIsOdometerOpen(false)
              toast.success(t('workspace.extra.fleetPeopleDeep.odometerUpdatedToast'))
            },
            onError: (cause) => setError(toErrorMessage(cause)),
          })
        }
      />

      {/* Archive */}
      <ConfirmDialog
        open={isArchiving}
        onOpenChange={setIsArchiving}
        title={t('workspace.extra.fleetPeopleDeep.retireVehicleTitle')}
        confirmLabel={t('workspace.extra.fleetPeopleDeep.retireVehicleBtn')}
        isPending={archive.isPending}
        onConfirm={() =>
          archive.mutate(undefined, {
            onSuccess: () => {
              setIsArchiving(false)
              toast.success(t('workspace.extra.fleetPeopleDeep.vehicleRetiredToast'))
            },
            onError: (cause) => {
              setIsArchiving(false)
              setError(toErrorMessage(cause))
            },
          })
        }
      >
        <p className="text-ink-muted text-[0.8125rem] leading-6">
          {t('workspace.extra.fleetPeopleDeep.retireVehicleDesc')}
        </p>
      </ConfirmDialog>

      {/* Permanent delete — only offered when nothing financial refers to it */}
      <ConfirmDialog
        open={isDeleting}
        onOpenChange={setIsDeleting}
        title={t('workspace.extra.fleetPeopleDeep.deleteVehicleTitle')}
        confirmLabel={t('workspace.extra.fleetPeopleDeep.deletePermanentlyBtn')}
        isPending={remove.isPending}
        onConfirm={() =>
          remove.mutate(undefined, {
            onSuccess: () => {
              toast.success(t('workspace.extra.fleetPeopleDeep.vehicleDeletedToast'))
              void navigate(paths.vehicles, { replace: true })
            },
            onError: (cause) => {
              setIsDeleting(false)
              setError(toErrorMessage(cause))
            },
          })
        }
      >
        <p className="text-ink-muted text-[0.8125rem] leading-6">
          {t('workspace.extra.fleetPeopleDeep.deleteVehicleDesc')}
        </p>
      </ConfirmDialog>
    </div>
  )
}

function BackLink() {
  const { t } = useAppTranslation()
  const isMobileV2 = useIsMobileV2()
  return (
    <Link
      to={paths.vehicles}
      className={
        isMobileV2
          ? 'text-brand-800 lg:text-ink-muted lg:hover:text-ink inline-flex items-center gap-1.5 text-[14px] font-medium lg:text-[0.8125rem] lg:font-normal'
          : 'text-ink-muted hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem]'
      }
    >
      <ArrowLeft
        className={isMobileV2 ? 'size-4 lg:size-3.5 rtl:rotate-180' : 'size-3.5 rtl:rotate-180'}
        aria-hidden="true"
      />
      {t('nav.items.vehicles')}
    </Link>
  )
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  const isMobileV2 = useIsMobileV2()
  return (
    <div className={isMobileV2 ? 'px-4 py-3 sm:px-5' : 'px-5 py-3'}>
      <dt className="eyebrow">{label}</dt>
      <dd data-numeric="" className="text-ink mt-1 text-[0.8125rem]">
        {children}
      </dd>
    </div>
  )
}

function UsageRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between px-5 py-2.5">
      <dt className="text-ink-muted text-[0.8125rem]">{label}</dt>
      <dd data-numeric="" className="text-ink text-[0.8125rem] font-medium">
        {value}
      </dd>
    </div>
  )
}

function formatEnum(value: string | null): string {
  if (!value) return '—'
  return value.replace(/_/g, ' ').replace(/^./, (character) => character.toUpperCase())
}

/** Contract context, built only from contracts that exist. */
function RentalContext({
  vehicle,
  locale,
  timeZone,
}: {
  vehicle: {
    current_rental_id: string | null
    current_rental_reference: string | null
    current_rental_ends_at: string | null
    next_rental_id: string | null
    next_rental_reference: string | null
    next_rental_starts_at: string | null
  }
  locale: string
  timeZone: string
}) {
  const { t } = useAppTranslation()
  if (!vehicle.current_rental_reference && !vehicle.next_rental_reference) {
    return (
      <p className="text-ink-subtle text-[0.8125rem]">
        {t('workspace.extra.fleetPeopleDeep.noVehicleContracts')}
      </p>
    )
  }

  return (
    <dl className="border-line space-y-2 rounded-md border p-3">
      {vehicle.current_rental_reference && vehicle.current_rental_ends_at ? (
        <div className="flex flex-wrap items-baseline gap-x-2">
          <dt className="text-ink-subtle text-[0.75rem]">
            {t('workspace.extra.fleetPeopleDeep.outOnLabel')}
          </dt>
          <dd className="text-[0.75rem]">
            {vehicle.current_rental_id ? (
              <Link
                to={rentalDetailPath(vehicle.current_rental_id)}
                className="identifier text-ink hover:underline"
              >
                {vehicle.current_rental_reference}
              </Link>
            ) : (
              <span className="identifier text-ink">{vehicle.current_rental_reference}</span>
            )}
          </dd>
          <dd className="text-ink-muted text-[0.75rem]">
            {t('workspace.extra.fleetPeopleDeep.dueBackPrefix')}
            {formatDateTime(new Date(vehicle.current_rental_ends_at), { locale, timeZone })}
          </dd>
        </div>
      ) : null}

      {vehicle.next_rental_reference && vehicle.next_rental_starts_at ? (
        <div className="flex flex-wrap items-baseline gap-x-2">
          <dt className="text-ink-subtle text-[0.75rem]">
            {t('workspace.extra.fleetPeopleDeep.nextBookingLabel')}
          </dt>
          <dd className="text-[0.75rem]">
            {vehicle.next_rental_id ? (
              <Link
                to={rentalDetailPath(vehicle.next_rental_id)}
                className="identifier text-ink hover:underline"
              >
                {vehicle.next_rental_reference}
              </Link>
            ) : (
              <span className="identifier text-ink">{vehicle.next_rental_reference}</span>
            )}
          </dd>
          <dd className="text-ink-muted text-[0.75rem]">
            {t('workspace.extra.fleetPeopleDeep.fromPrefix')}
            {formatDateTime(new Date(vehicle.next_rental_starts_at), { locale, timeZone })}
          </dd>
        </div>
      ) : null}
    </dl>
  )
}

interface OdometerDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  current: number
  unit: 'km' | 'mi'
  isPending: boolean
  onSubmit: (value: number) => void
}

function OdometerDialog({
  open,
  onOpenChange,
  current,
  unit,
  isPending,
  onSubmit,
}: OdometerDialogProps) {
  const { t } = useAppTranslation()
  const [value, setValue] = useState(String(current))
  const [error, setError] = useState<string | undefined>(undefined)

  const submit = () => {
    if (!/^\d+$/.test(value.trim())) {
      setError(t('workspace.extra.fleetPeopleDeep.wholeNumberError'))
      return
    }
    const next = Number(value)
    if (next < current) {
      setError(
        t('workspace.extra.fleetPeopleDeep.odometerBackwardsError', {
          current,
          unit,
        }),
      )
      return
    }
    setError(undefined)
    onSubmit(next)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t('workspace.extra.fleetPeopleDeep.recordOdometerTitle')}
        description={t('workspace.extra.fleetPeopleDeep.recordOdometerDesc')}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={isPending}>
              {t('workspace.extra.fleetPeopleDeep.cancelBtn')}
            </Button>
            <Button variant="primary" onClick={submit} isLoading={isPending}>
              {t('workspace.extra.fleetPeopleDeep.saveReadingBtn')}
            </Button>
          </>
        }
      >
        <Field label={t('workspace.extra.fleetPeopleDeep.odometerLabel')} error={error} required>
          <Input
            inputMode="numeric"
            numeric
            suffix={unit}
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
        </Field>
      </DialogContent>
    </Dialog>
  )
}
