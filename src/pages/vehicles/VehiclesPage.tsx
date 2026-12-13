import { CarFront, Plus, SearchX, Upload } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'

import { paths, rentalDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Button,
  ButtonLink,
  Card,
  EmptyState,
  ListPagination,
  PageHeader,
  useToast,
} from '@/components/ui'
import { VEHICLE_SORTS, type ComplianceFilter, type VehicleSort } from '@/features/vehicles/api'
import { openVehicleRentalAgreement } from '@/features/vehicles/shortcuts'
import { FleetSummary } from '@/features/vehicles/components/FleetSummary'
import { FleetToolbar, type FleetFilters } from '@/features/vehicles/components/FleetToolbar'
import { VehicleCardList } from '@/features/vehicles/components/VehicleCardList'
import { VehicleImportDialog } from '@/features/vehicles/components/VehicleImportDialog'
import { VehicleTable } from '@/features/vehicles/components/VehicleTable'
import {
  useFleetCounts,
  useVehicleList,
  useVehicleMakes,
  useVehicleThumbnails,
} from '@/features/vehicles/queries'
import { useComplianceOptions, useDistanceUnit } from '@/features/workspace/useOrganizationSettings'
import {
  useOrganization,
  usePermission,
  usePlanFeature,
} from '@/features/workspace/workspace-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { VehicleFleetEntry, VehicleStatus } from '@/types/database'

const STATUS_VALUES: readonly VehicleStatus[] = [
  'available',
  'rented',
  'reserved',
  'maintenance',
  'unavailable',
]

function isVehicleStatus(value: string): value is VehicleStatus {
  return (STATUS_VALUES as readonly string[]).includes(value)
}

function isVehicleSort(value: string): value is VehicleSort {
  return value in VEHICLE_SORTS
}

/**
 * Fleet list.
 *
 * Filters live in the URL rather than in component state, so a filtered view can
 * be bookmarked, reloaded and sent to a colleague — which is what people do with
 * "every car whose insurance has expired".
 */
export function VehiclesPage() {
  const { t } = useAppTranslation()
  const organization = useOrganization()
  const canCreate = usePermission('vehicles.create')
  const canViewRentals = usePermission('rentals.view')
  const canUpdateRentals = usePermission('rentals.update')
  const canViewMovements = usePermission('movements.view')
  const hasMovementsFeature = usePlanFeature('non_revenue_movements')
  const compliance = useComplianceOptions()
  const distanceUnit = useDistanceUnit()
  const navigate = useNavigate()
  const toast = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const [isImportOpen, setIsImportOpen] = useState(false)
  const [loadingAgreementVehicleId, setLoadingAgreementVehicleId] = useState<string | null>(null)

  const filters: FleetFilters = useMemo(() => {
    const sort = searchParams.get('sort') ?? 'newest'
    const compliance = searchParams.get('compliance') ?? 'any'

    return {
      search: searchParams.get('q') ?? '',
      sort: isVehicleSort(sort) ? sort : 'newest',
      makes: searchParams.getAll('make'),
      modelYear: searchParams.get('year') ? Number(searchParams.get('year')) : null,
      compliance: ['any', 'expired', 'unrecorded'].includes(compliance)
        ? (compliance as ComplianceFilter)
        : 'any',
      includeArchived: searchParams.get('archived') === '1',
    }
  }, [searchParams])

  const statuses = useMemo(
    () => searchParams.getAll('status').filter(isVehicleStatus),
    [searchParams],
  )

  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1)

  const updateParams = useCallback(
    (mutate: (params: URLSearchParams) => void, { resetPage = true } = {}) => {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current)
          mutate(next)
          if (resetPage) next.delete('page')
          return next
        },
        { replace: true },
      )
    },
    [setSearchParams],
  )

  const handleFilterChange = useCallback(
    (patch: Partial<FleetFilters>) => {
      updateParams((params) => {
        if (patch.search !== undefined) {
          if (patch.search === '') params.delete('q')
          else params.set('q', patch.search)
        }
        if (patch.sort !== undefined) {
          if (patch.sort === 'newest') params.delete('sort')
          else params.set('sort', patch.sort)
        }
        if (patch.makes !== undefined) {
          params.delete('make')
          for (const make of patch.makes) params.append('make', make)
        }
        if (patch.modelYear !== undefined) {
          if (patch.modelYear === null) params.delete('year')
          else params.set('year', String(patch.modelYear))
        }
        if (patch.compliance !== undefined) {
          if (patch.compliance === 'any') params.delete('compliance')
          else params.set('compliance', patch.compliance)
        }
        if (patch.includeArchived !== undefined) {
          if (patch.includeArchived) params.set('archived', '1')
          else params.delete('archived')
        }
      })
    },
    [updateParams],
  )

  const toggleStatus = useCallback(
    (status: VehicleStatus) => {
      updateParams((params) => {
        params.delete('status')
        params.append('status', status)
      })
    },
    [updateParams],
  )

  const clearStatuses = useCallback(() => {
    updateParams((params) => params.delete('status'))
  }, [updateParams])

  const clearAll = useCallback(() => {
    setSearchParams(new URLSearchParams(), { replace: true })
  }, [setSearchParams])

  const countsQuery = useFleetCounts()
  const makesQuery = useVehicleMakes()

  const listQuery = useVehicleList({
    search: filters.search,
    statuses,
    makes: filters.makes,
    modelYear: filters.modelYear,
    compliance: filters.compliance,
    includeArchived: filters.includeArchived,
    sort: filters.sort,
    page,
  })

  const vehicles = useMemo(() => listQuery.data?.rows ?? [], [listQuery.data])
  const thumbnails = useVehicleThumbnails(
    useMemo(() => vehicles.map((vehicle) => vehicle.vehicle_id), [vehicles]),
  )

  const availableYears = useMemo(() => {
    const current = new Date().getUTCFullYear()
    return Array.from({ length: 30 }, (_, index) => current + 1 - index)
  }, [])

  const activeFilterCount =
    (filters.makes.length > 0 ? 1 : 0) +
    (filters.modelYear !== null ? 1 : 0) +
    (filters.compliance !== 'any' ? 1 : 0) +
    (filters.includeArchived ? 1 : 0) +
    (statuses.length > 0 ? 1 : 0)

  const hasAnyVehicles = (countsQuery.data?.total ?? 0) > 0 || (countsQuery.data?.archived ?? 0) > 0
  const isFiltered = activeFilterCount > 0 || filters.search.length > 0
  const total = listQuery.data?.total ?? 0
  const pageCount = listQuery.data?.pageCount ?? 1
  const serialStart = (page - 1) * (listQuery.data?.pageSize ?? 25) + 1

  const handleOpenAgreement = useCallback(
    async (vehicle: VehicleFleetEntry) => {
      setLoadingAgreementVehicleId(vehicle.vehicle_id)
      try {
        const result = await openVehicleRentalAgreement({
          organizationId: organization.id,
          logoPath: organization.logo_path,
          vehicleId: vehicle.vehicle_id,
          preferredRentalId: vehicle.current_rental_id,
          canIssue: canUpdateRentals,
        })
        if (result.kind === 'navigate_rental' && result.rentalId) {
          toast.success(result.message ?? 'Opening rental contract')
          void navigate(rentalDetailPath(result.rentalId))
        } else if (result.kind === 'no_rental') {
          toast.success(result.message ?? 'No rental agreement found for this vehicle.')
        }
      } catch (error) {
        toast.error('Could not open rental agreement', toErrorMessage(error))
      } finally {
        setLoadingAgreementVehicleId(null)
      }
    },
    [canUpdateRentals, navigate, organization.id, organization.logo_path, toast],
  )

  const addAction = canCreate ? (
    <div className="flex items-center gap-2">
      <Button variant="secondary" leadingIcon={<Upload />} onClick={() => setIsImportOpen(true)}>
        Import
      </Button>
      <ButtonLink variant="primary" leadingIcon={<Plus />} to={paths.vehicleNew}>
        Add vehicle
      </ButtonLink>
    </div>
  ) : null

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('workspace.pages.vehiclesTitle')}
        description={t('workspace.pages.vehiclesDesc')}
        actions={addAction}
      />

      {/* Six zeros describe nothing. The strip appears with the first vehicle. */}
      {countsQuery.isPending || hasAnyVehicles || isFiltered ? (
        <FleetSummary
          counts={countsQuery.data}
          isLoading={countsQuery.isPending}
          activeStatuses={statuses}
          onToggleStatus={toggleStatus}
          onClear={clearStatuses}
        />
      ) : null}

      {countsQuery.isError ? (
        <Card>
          <ErrorState error={countsQuery.error} onRetry={() => void countsQuery.refetch()} />
        </Card>
      ) : null}

      {/* The toolbar is pointless before there is anything to search. */}
      {hasAnyVehicles || isFiltered ? (
        <FleetToolbar
          filters={filters}
          onChange={handleFilterChange}
          availableMakes={makesQuery.data ?? []}
          availableYears={availableYears}
          activeFilterCount={activeFilterCount}
          onClearAll={clearAll}
        />
      ) : null}

      <Card className="overflow-hidden">
        {listQuery.isError ? (
          <ErrorState error={listQuery.error} onRetry={() => void listQuery.refetch()} />
        ) : listQuery.isPending ? (
          <>
            <VehicleTable
              vehicles={[]}
              thumbnails={thumbnails}
              compliance={compliance}
              locale={organization.locale}
              distanceUnit={distanceUnit}
              isLoading
            />
            <VehicleCardList
              vehicles={[]}
              thumbnails={thumbnails}
              compliance={compliance}
              locale={organization.locale}
              distanceUnit={distanceUnit}
              isLoading
            />
          </>
        ) : vehicles.length === 0 ? (
          isFiltered ? (
            <EmptyState
              icon={SearchX}
              title="No vehicles match these filters"
              description="Try a different search term, or clear the filters to see the whole fleet."
              action={
                <Button variant="secondary" size="sm" onClick={clearAll}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={CarFront}
              title="Add your first vehicle"
              description="Once a vehicle is in the fleet you can track its mileage, rate, compliance dates and availability, and put it on a contract."
              action={
                canCreate ? (
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <ButtonLink variant="primary" to={paths.vehicleNew}>
                      Add vehicle
                    </ButtonLink>
                    <Button variant="secondary" onClick={() => setIsImportOpen(true)}>
                      Import from a spreadsheet
                    </Button>
                  </div>
                ) : (
                  <p className="text-ink-subtle text-[0.8125rem]">
                    Ask a manager or administrator to add vehicles to this fleet.
                  </p>
                )
              }
            />
          )
        ) : (
          <>
            <VehicleTable
              vehicles={vehicles}
              thumbnails={thumbnails}
              compliance={compliance}
              locale={organization.locale}
              distanceUnit={distanceUnit}
              serialStart={serialStart}
              onOpenAgreement={canViewRentals ? (v) => void handleOpenAgreement(v) : undefined}
              loadingAgreementVehicleId={loadingAgreementVehicleId}
              showMovementsShortcut={hasMovementsFeature && canViewMovements}
            />
            <VehicleCardList
              vehicles={vehicles}
              thumbnails={thumbnails}
              compliance={compliance}
              locale={organization.locale}
              distanceUnit={distanceUnit}
              onOpenAgreement={canViewRentals ? (v) => void handleOpenAgreement(v) : undefined}
              loadingAgreementVehicleId={loadingAgreementVehicleId}
              showMovementsShortcut={hasMovementsFeature && canViewMovements}
            />
          </>
        )}

        <ListPagination
          page={page}
          pageCount={pageCount}
          total={total}
          noun="vehicle"
          onPageChange={(next) =>
            updateParams((params) => params.set('page', String(next)), { resetPage: false })
          }
        />
      </Card>

      <VehicleImportDialog open={isImportOpen} onOpenChange={setIsImportOpen} />
    </div>
  )
}
