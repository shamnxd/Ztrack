import {
  Archive,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'

import { driverEditPath, paths } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  CardBody,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  ListPagination,
  ListToolbar,
  PageHeader,
  Select,
  SkeletonTable,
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
  useDeleteDriver,
  useDriverPage,
  useDrivers,
  useSetDriverArchived,
} from '@/features/drivers/queries'
import { useVehicleOptions } from '@/features/expenses/queries'
import { KpiStrip } from '@/features/finance/components/KpiStrip'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { DEFAULT_COMPLIANCE_LEAD_DAYS } from '@/lib/compliance/expiry'
import { formatDate } from '@/lib/datetime/format'
import { addDaysInTimeZone, toIsoDateInTimeZone } from '@/lib/datetime/timezone'
import { formatMoney } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import { useNow } from '@/lib/utils/useNow'
import type { Driver, DriverStatus, DriverType } from '@/types/database'

export function DriversPage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const navigate = useNavigate()
  const toast = useToast()
  const nowMs = useNow()
  const [searchParams, setSearchParams] = useSearchParams()
  const canCreate = usePermission('drivers.create')
  const canUpdate = usePermission('drivers.update')
  const canDelete = usePermission('drivers.delete')

  const [includeArchived, setIncludeArchived] = useState(false)
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<'' | DriverType>('')
  const [statusFilter, setStatusFilter] = useState<'' | DriverStatus | 'expiring'>('')
  const [deleteTarget, setDeleteTarget] = useState<Driver | null>(null)

  const page = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1)
  const setPage = (nextPage: number) => {
    const next = new URLSearchParams(searchParams)
    if (nextPage <= 1) next.delete('page')
    else next.set('page', String(nextPage))
    setSearchParams(next)
  }

  const expiringOnOrBefore = useMemo(
    () =>
      toIsoDateInTimeZone(
        addDaysInTimeZone(new Date(nowMs), organization.time_zone, DEFAULT_COMPLIANCE_LEAD_DAYS),
        organization.time_zone,
      ),
    [nowMs, organization.time_zone],
  )

  const driversQuery = useDrivers(false)
  const pagedQuery = useDriverPage({
    includeArchived,
    search,
    driverType: typeFilter,
    status: statusFilter,
    ...(statusFilter === 'expiring' ? { expiringOnOrBefore } : {}),
    page,
  })
  const vehiclesQuery = useVehicleOptions()
  const setArchived = useSetDriverArchived()
  const deleteDriver = useDeleteDriver()

  const allActiveDrivers = useMemo(() => driversQuery.data ?? [], [driversQuery.data])
  const rows = pagedQuery.data?.rows ?? []
  const total = pagedQuery.data?.total ?? 0
  const pageCount = pagedQuery.data?.pageCount ?? 1
  const pageSize = pagedQuery.data?.pageSize ?? 25
  const serialStart = (page - 1) * pageSize + 1

  const vehicleById = useMemo(
    () => new Map((vehiclesQuery.data ?? []).map((v) => [v.id, v])),
    [vehiclesQuery.data],
  )

  const summary = useMemo(() => {
    let available = 0
    let dueSoon = 0
    let expired = 0
    for (const d of allActiveDrivers) {
      const badge = driverLicenseBadge(d, organization.time_zone)
      if (badge.state === 'due-soon') dueSoon += 1
      if (badge.state === 'expired') expired += 1
      if (d.status === 'active' && badge.state !== 'expired') available += 1
    }
    return { total: allActiveDrivers.length, available, dueSoon, expired }
  }, [allActiveDrivers, organization.time_zone])

  const activeFilterCount =
    (typeFilter ? 1 : 0) + (statusFilter ? 1 : 0) + (includeArchived ? 1 : 0)
  const clearAllFilters = () => {
    setTypeFilter('')
    setStatusFilter('')
    setIncludeArchived(false)
    if (page !== 1) setPage(1)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('workspace.pages.driversTitle')}
        description={t('workspace.pages.driversDesc')}
        actions={
          canCreate ? (
            <ButtonLink variant="primary" leadingIcon={<Plus />} to={paths.driverNew}>
              {t('workspace.extra.peopleAndSettingsUi.addDriver')}
            </ButtonLink>
          ) : undefined
        }
      />

      <KpiStrip
        isLoading={driversQuery.isLoading}
        items={[
          {
            label: t('workspace.extra.peopleAndSettingsUi.activeDrivers'),
            value: String(summary.total),
            icon: Users,
          },
          {
            label: t('workspace.extra.peopleAndSettingsUi.availableNow'),
            value: String(summary.available),
            tone: 'positive',
            icon: UserCheck,
          },
          {
            label: t('workspace.extra.peopleAndSettingsUi.expiringWithin30d'),
            value: String(summary.dueSoon),
            tone: summary.dueSoon > 0 ? 'caution' : 'default',
            icon: ShieldAlert,
          },
          {
            label: t('workspace.extra.peopleAndSettingsUi.expiredLicences'),
            value: String(summary.expired),
            tone: summary.expired > 0 ? 'critical' : 'default',
            icon: ShieldCheck,
          },
        ]}
      />

      <ListToolbar
        search={search}
        onSearchChange={(value) => {
          setSearch(value)
          if (page !== 1) setPage(1)
        }}
        searchPlaceholder={t('workspace.extra.peopleAndSettingsUi.searchDriversPlaceholder')}
        searchAriaLabel={t('workspace.extra.peopleAndSettingsUi.searchDriversPlaceholder')}
        activeFilterCount={activeFilterCount}
        onClearAll={clearAllFilters}
      >
        <Field label={t('workspace.extra.peopleAndSettingsUi.driverTypeLabel')}>
          <Select
            aria-label={t('workspace.extra.peopleAndSettingsUi.driverTypeLabel')}
            value={typeFilter}
            options={[
              { value: '', label: t('workspace.extra.peopleAndSettingsUi.allDriverTypes') },
              ...DRIVER_TYPE_OPTIONS,
            ]}
            onChange={(e) => {
              setTypeFilter(e.target.value as '' | DriverType)
              if (page !== 1) setPage(1)
            }}
          />
        </Field>
        <Field label={t('workspace.extra.fleetPeopleDeep.statusLabel')}>
          <Select
            aria-label={t('workspace.extra.fleetPeopleDeep.filterStatusAria')}
            value={statusFilter}
            options={[
              { value: '', label: t('workspace.extra.fleetPeopleDeep.allStatuses') },
              ...DRIVER_STATUS_OPTIONS,
              {
                value: 'expiring',
                label: t('workspace.extra.fleetPeopleDeep.expiringExpiredFilter'),
              },
            ]}
            onChange={(e) => {
              setStatusFilter(e.target.value as '' | DriverStatus | 'expiring')
              if (page !== 1) setPage(1)
            }}
          />
        </Field>
        <Field label={t('workspace.extra.fleetPeopleDeep.visibilityLabel')}>
          <Select
            aria-label={t('workspace.extra.fleetPeopleDeep.archivedDriversAria')}
            value={includeArchived ? 'all' : 'active'}
            options={[
              { value: 'active', label: t('workspace.extra.fleetPeopleDeep.activeDriversOnly') },
              { value: 'all', label: t('workspace.extra.fleetPeopleDeep.includeArchivedOption') },
            ]}
            onChange={(e) => {
              setIncludeArchived(e.target.value === 'all')
              if (page !== 1) setPage(1)
            }}
          />
        </Field>
      </ListToolbar>

      {pagedQuery.isPending ? (
        <SkeletonTable rows={5} columns={7} />
      ) : pagedQuery.isError ? (
        <Card>
          <CardBody>
            <ErrorState
              error={pagedQuery.error}
              title={t('workspace.extra.fleetPeopleDeep.driversLoadError')}
              onRetry={() => void pagedQuery.refetch()}
            />
          </CardBody>
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={UserCheck}
              title={
                allActiveDrivers.length === 0 && !includeArchived
                  ? t('workspace.extra.fleetPeopleDeep.noDriversAddedTitle')
                  : t('workspace.extra.fleetPeopleDeep.noDriversMatchTitle')
              }
              description={
                allActiveDrivers.length === 0 && !includeArchived
                  ? t('workspace.extra.fleetPeopleDeep.noDriversAddedDesc')
                  : t('workspace.extra.fleetPeopleDeep.noDriversMatchDesc')
              }
              action={
                allActiveDrivers.length === 0 && !includeArchived && canCreate ? (
                  <ButtonLink variant="primary" size="sm" to={paths.driverNew}>
                    {t('workspace.extra.fleetPeopleDeep.addFirstDriverBtn')}
                  </ButtonLink>
                ) : undefined
              }
            />
          </CardBody>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-[0.8125rem]">
              <thead>
                <tr className="border-line text-ink-subtle border-b text-xs tracking-wide uppercase">
                  <th
                    scope="col"
                    className="w-10 py-2.5 ps-4 pe-2 text-start font-medium whitespace-nowrap"
                  >
                    #
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    {t('workspace.ui.driver')}
                  </th>
                  <th
                    scope="col"
                    className="hidden px-3 py-2.5 text-start font-medium whitespace-nowrap lg:table-cell"
                  >
                    {t('workspace.extra.fleetPeopleDeep.typeAndVehicleCol')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    {t('workspace.extra.fleetPeopleDeep.licenceAndExpiryCol')}
                  </th>
                  <th
                    scope="col"
                    className="hidden px-3 py-2.5 text-end font-medium whitespace-nowrap xl:table-cell"
                  >
                    {t('workspace.extra.fleetPeopleDeep.dailyAllowanceCol')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    {t('common.status')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-end font-medium whitespace-nowrap">
                    <span className="sr-only">{t('common.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-line divide-y">
                {rows.map((driver, index) => {
                  const vehicle = driver.default_vehicle_id
                    ? vehicleById.get(driver.default_vehicle_id)
                    : undefined
                  const licence = driverLicenseBadge(driver, organization.time_zone)

                  return (
                    <tr key={driver.id} className="hover:bg-surface-muted/50">
                      <td
                        data-numeric=""
                        className="text-ink-subtle py-2.5 ps-4 pe-2 whitespace-nowrap tabular-nums"
                      >
                        {serialStart + index}
                      </td>
                      <td className="max-w-[14rem] px-3 py-2.5">
                        <p className="text-ink truncate font-medium">
                          {driver.full_name}
                          {driver.archived_at ? (
                            <span className="text-ink-subtle ms-1.5 text-xs">
                              {t('workspace.extra.fleetPeopleDeep.archivedTag')}
                            </span>
                          ) : null}
                        </p>
                        <p className="text-ink-subtle truncate text-xs">
                          {[driver.phone, driver.email].filter(Boolean).join(' · ') ||
                            t('workspace.extra.fleetPeopleDeep.noContactLabel')}
                        </p>
                      </td>
                      <td className="hidden px-3 py-2.5 lg:table-cell">
                        <Badge tone="neutral">{DRIVER_TYPE_LABELS[driver.driver_type]}</Badge>
                        {vehicle ? (
                          <p className="text-ink-subtle mt-1 text-xs whitespace-nowrap">
                            <span className="identifier">{vehicle.registration_plate}</span> ·{' '}
                            {vehicle.make} {vehicle.model}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="identifier text-ink">
                            {driver.license_number ??
                              t('workspace.extra.fleetPeopleDeep.noLicenceNumber')}
                          </span>
                          <Badge tone={licence.tone}>{licence.label}</Badge>
                        </div>
                        {driver.license_expires_on ? (
                          <p className="text-ink-subtle mt-0.5 text-xs">
                            {t('workspace.extra.fleetPeopleDeep.expiresPrefix', {
                              date: formatDate(new Date(`${driver.license_expires_on}T00:00:00Z`), {
                                locale: activeLocale,
                                timeZone: 'UTC',
                              }),
                            })}
                          </p>
                        ) : null}
                      </td>
                      <td className="numeric hidden px-3 py-2.5 text-end whitespace-nowrap xl:table-cell">
                        {driver.daily_allowance_minor > 0
                          ? formatMoney(driver.daily_allowance_minor, driver.currency, {
                              locale: activeLocale,
                            })
                          : '—'}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {driver.status === 'active' && licence.state === 'expired' ? (
                          <Badge tone="critical" withDot>
                            {t('workspace.extra.fleetPeopleDeep.licenceExpired')}
                          </Badge>
                        ) : (
                          <Badge tone={DRIVER_STATUS_TONES[driver.status]} withDot>
                            {DRIVER_STATUS_LABELS[driver.status]}
                          </Badge>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-end whitespace-nowrap">
                        {canUpdate || canDelete ? (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label={t('workspace.extra.fleetPeopleDeep.actionsForNamed', {
                                  name: driver.full_name,
                                })}
                                className="size-8 p-0"
                              >
                                <MoreHorizontal className="size-4" aria-hidden="true" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {canUpdate ? (
                                <DropdownMenuItem
                                  onSelect={() => void navigate(driverEditPath(driver.id))}
                                >
                                  <Pencil aria-hidden="true" />
                                  {t('workspace.extra.fleetPeopleDeep.editBtn')}
                                </DropdownMenuItem>
                              ) : null}
                              {canUpdate ? (
                                <DropdownMenuItem
                                  onSelect={() =>
                                    void setArchived
                                      .mutateAsync({
                                        driverId: driver.id,
                                        archived: !driver.archived_at,
                                      })
                                      .then(() =>
                                        toast.success(
                                          driver.archived_at
                                            ? t(
                                                'workspace.extra.fleetPeopleDeep.driverRestoredToast',
                                              )
                                            : t(
                                                'workspace.extra.fleetPeopleDeep.driverArchivedToast',
                                              ),
                                        ),
                                      )
                                  }
                                >
                                  {driver.archived_at ? (
                                    <RotateCcw aria-hidden="true" />
                                  ) : (
                                    <Archive aria-hidden="true" />
                                  )}
                                  {driver.archived_at
                                    ? t('workspace.extra.fleetPeopleDeep.restoreBtn')
                                    : t('workspace.extra.fleetPeopleDeep.archiveBtn')}
                                </DropdownMenuItem>
                              ) : null}
                              {canDelete ? (
                                <>
                                  {canUpdate ? <DropdownMenuSeparator /> : null}
                                  <DropdownMenuItem
                                    tone="critical"
                                    onSelect={() => setDeleteTarget(driver)}
                                  >
                                    <Trash2 aria-hidden="true" />
                                    {t('workspace.extra.fleetPeopleDeep.deleteBtn')}
                                  </DropdownMenuItem>
                                </>
                              ) : null}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        ) : null}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <ul className="divide-line divide-y md:hidden">
            {rows.map((driver) => {
              const vehicle = driver.default_vehicle_id
                ? vehicleById.get(driver.default_vehicle_id)
                : undefined
              const licence = driverLicenseBadge(driver, organization.time_zone)

              return (
                <li key={driver.id} className="space-y-2 px-4 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-ink truncate text-[0.875rem] font-semibold">
                        {driver.full_name}
                        {driver.archived_at ? (
                          <span className="text-ink-subtle ms-1.5 text-xs font-normal">
                            {t('workspace.extra.fleetPeopleDeep.archivedTag')}
                          </span>
                        ) : null}
                      </p>
                      <p className="text-ink-subtle truncate text-xs">
                        {[driver.phone, driver.email].filter(Boolean).join(' · ') ||
                          t('workspace.extra.fleetPeopleDeep.noContactLabel')}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {driver.status === 'active' && licence.state === 'expired' ? (
                        <Badge tone="critical" withDot>
                          {t('workspace.extra.fleetPeopleDeep.licenceExpired')}
                        </Badge>
                      ) : (
                        <Badge tone={DRIVER_STATUS_TONES[driver.status]} withDot>
                          {DRIVER_STATUS_LABELS[driver.status]}
                        </Badge>
                      )}
                      {canUpdate || canDelete ? (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={t('workspace.extra.fleetPeopleDeep.actionsForNamed', {
                                name: driver.full_name,
                              })}
                              className="size-8 p-0"
                            >
                              <MoreHorizontal className="size-4" aria-hidden="true" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {canUpdate ? (
                              <DropdownMenuItem
                                onSelect={() => void navigate(driverEditPath(driver.id))}
                              >
                                <Pencil aria-hidden="true" />
                                {t('workspace.extra.fleetPeopleDeep.editBtn')}
                              </DropdownMenuItem>
                            ) : null}
                            {canUpdate ? (
                              <DropdownMenuItem
                                onSelect={() =>
                                  void setArchived
                                    .mutateAsync({
                                      driverId: driver.id,
                                      archived: !driver.archived_at,
                                    })
                                    .then(() =>
                                      toast.success(
                                        driver.archived_at
                                          ? t('workspace.extra.fleetPeopleDeep.driverRestoredToast')
                                          : t(
                                              'workspace.extra.fleetPeopleDeep.driverArchivedToast',
                                            ),
                                      ),
                                    )
                                }
                              >
                                {driver.archived_at ? (
                                  <RotateCcw aria-hidden="true" />
                                ) : (
                                  <Archive aria-hidden="true" />
                                )}
                                {driver.archived_at
                                  ? t('workspace.extra.fleetPeopleDeep.restoreBtn')
                                  : t('workspace.extra.fleetPeopleDeep.archiveBtn')}
                              </DropdownMenuItem>
                            ) : null}
                            {canDelete ? (
                              <>
                                {canUpdate ? <DropdownMenuSeparator /> : null}
                                <DropdownMenuItem
                                  tone="critical"
                                  onSelect={() => setDeleteTarget(driver)}
                                >
                                  <Trash2 aria-hidden="true" />
                                  {t('workspace.extra.fleetPeopleDeep.deleteBtn')}
                                </DropdownMenuItem>
                              </>
                            ) : null}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <Badge tone="neutral">{DRIVER_TYPE_LABELS[driver.driver_type]}</Badge>
                    <Badge tone={licence.tone}>{licence.label}</Badge>
                    {driver.daily_allowance_minor > 0 ? (
                      <span className="text-ink-muted">
                        ·{' '}
                        {formatMoney(driver.daily_allowance_minor, driver.currency, {
                          locale: activeLocale,
                        })}
                        {t('workspace.extra.fleetPeopleDeep.perDayUnit')}
                      </span>
                    ) : null}
                  </div>

                  <p className="text-ink-subtle text-xs">
                    <span className="identifier text-ink">
                      {driver.license_number ??
                        t('workspace.extra.fleetPeopleDeep.noLicenceNumber')}
                    </span>
                    {driver.license_expires_on
                      ? ` · ${t('workspace.extra.fleetPeopleDeep.expiresPrefix', {
                          date: formatDate(new Date(`${driver.license_expires_on}T00:00:00Z`), {
                            locale: activeLocale,
                            timeZone: 'UTC',
                          }),
                        })}`
                      : ''}
                    {vehicle ? ` · ${vehicle.registration_plate}` : ''}
                  </p>
                </li>
              )
            })}
          </ul>
          <ListPagination
            page={page}
            pageCount={pageCount}
            total={total}
            noun="driver"
            onPageChange={setPage}
          />
        </Card>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title={
          deleteTarget
            ? t('workspace.extra.fleetPeopleDeep.deleteDriverConfirmTitle', {
                name: deleteTarget.full_name,
              })
            : t('workspace.extra.fleetPeopleDeep.deleteDriverBtn')
        }
        description={t('workspace.extra.fleetPeopleDeep.deleteDriverConfirmDesc')}
        confirmLabel={t('workspace.extra.fleetPeopleDeep.deleteDriverBtn')}
        tone="danger"
        isPending={deleteDriver.isPending}
        onConfirm={() => {
          if (!deleteTarget) return
          void deleteDriver
            .mutateAsync(deleteTarget.id)
            .then(() => {
              toast.success(t('workspace.extra.fleetPeopleDeep.driverDeletedToast'))
              setDeleteTarget(null)
            })
            .catch((cause) =>
              toast.error(
                t('workspace.extra.fleetPeopleDeep.couldNotDeleteDriver'),
                toErrorMessage(cause),
              ),
            )
        }}
      />
    </div>
  )
}
