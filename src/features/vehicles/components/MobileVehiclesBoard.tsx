import { ArrowLeft, CarFront, ChevronRight, Plus, Search, SearchX, Upload, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { paths, vehicleDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Button, Skeleton } from '@/components/ui'
import type { FleetFilters } from '@/features/vehicles/components/FleetToolbar'
import { evaluateVehicleCompliance, type ComplianceOptions } from '@/lib/compliance/expiry'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import { cn } from '@/lib/utils/cn'
import type { VehicleFleetEntry, VehicleStatus } from '@/types/database'

export interface MobileVehiclesBoardProps {
  vehicles: readonly VehicleFleetEntry[]
  counts?: {
    total: number
    available: number
    rented: number
    reserved: number
    maintenance: number
    unavailable: number
  }
  thumbnails: Map<string, string>
  compliance: ComplianceOptions
  locale: string
  isLoading: boolean
  isError: boolean
  error: unknown
  onRetry: () => void
  filters: FleetFilters
  statuses: readonly VehicleStatus[]
  onToggleStatus: (status: VehicleStatus) => void
  onClearStatuses: () => void
  onFilterChange: (patch: Partial<FleetFilters>) => void
  onClearAll: () => void
  isFiltered: boolean
  canCreate: boolean
  onOpenImport: () => void
}

function statusPillConfig(status: VehicleStatus) {
  switch (status) {
    case 'available':
      return {
        label: 'Free',
        cls: 'bg-[#e6f5ee] text-[#127a55] dark:bg-success-500/20 dark:text-success-200',
        dotCls: 'bg-[#127a55]',
      }
    case 'rented':
      return {
        label: 'On rent',
        cls: 'bg-[#ebf0fc] text-[#1e46b0] dark:bg-brand-500/20 dark:text-brand-200',
        dotCls: 'bg-[#2a5bd7]',
      }
    case 'reserved':
      return {
        label: 'Reserved',
        cls: 'bg-[#ebf0fc] text-[#1e46b0] dark:bg-brand-500/20 dark:text-brand-200',
        dotCls: 'bg-[#2a5bd7]',
      }
    case 'maintenance':
      return {
        label: 'Service',
        cls: 'bg-[#fcf2e1] text-[#a9620a] dark:bg-caution-500/20 dark:text-caution-200',
        dotCls: 'bg-[#a9620a]',
      }
    case 'unavailable':
      return {
        label: 'Unavailable',
        cls: 'bg-surface-inset text-ink-muted',
        dotCls: 'bg-ink-subtle',
      }
  }
}

export function MobileVehiclesBoard({
  vehicles,
  counts,
  thumbnails,
  compliance,
  locale,
  isLoading,
  isError,
  error,
  onRetry,
  filters,
  statuses,
  onToggleStatus,
  onClearStatuses,
  onFilterChange,
  onClearAll,
  isFiltered,
  canCreate,
  onOpenImport,
}: MobileVehiclesBoardProps) {
  const { t } = useAppTranslation()
  const [searchDraft, setSearchDraft] = useState(filters.search)
  const [syncedSearch, setSyncedSearch] = useState(filters.search)

  if (filters.search !== syncedSearch) {
    setSyncedSearch(filters.search)
    setSearchDraft(filters.search)
  }

  useEffect(() => {
    if (searchDraft === filters.search) return
    const timer = setTimeout(() => onFilterChange({ search: searchDraft }), 250)
    return () => clearTimeout(timer)
  }, [searchDraft, filters.search, onFilterChange])

  const chips: ReadonlyArray<{
    id: 'all' | VehicleStatus
    label: string
    count?: number
  }> = [
    { id: 'all', label: 'All', count: counts?.total },
    { id: 'available', label: 'Free', count: counts?.available },
    { id: 'rented', label: 'On rent', count: counts?.rented },
    { id: 'maintenance', label: 'Service', count: counts?.maintenance },
    { id: 'reserved', label: 'Reserved', count: counts?.reserved },
  ]

  return (
    <div className="space-y-4">
      {/* Top Row */}
      <div className="flex items-center justify-between pt-1">
        <Link
          to={paths.more}
          className="text-brand-600 inline-flex items-center gap-1.5 text-[16px] font-medium"
        >
          <ArrowLeft className="size-[18px] rtl:rotate-180" aria-hidden="true" />
          <span>{t('common.more')}</span>
        </Link>

        {canCreate ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenImport}
              aria-label={t('workspace.extra.financeUi.importLabel')}
              className="bg-surface border-line/60 text-ink flex size-10 items-center justify-center rounded-full border shadow-sm"
            >
              <Upload className="size-[18px]" aria-hidden="true" />
            </button>
            <Link
              to={paths.vehicleNew}
              aria-label={t('workspace.extra.fleetOpsUi.addVehicle')}
              className="bg-surface border-line/60 text-ink flex size-10 items-center justify-center rounded-full border shadow-sm"
            >
              <Plus className="size-[20px]" aria-hidden="true" />
            </Link>
          </div>
        ) : null}
      </div>

      {/* Large Title */}
      <div className="px-1">
        <h1 className="text-ink text-[32px] leading-[1.15] font-bold tracking-[-0.025em]">
          {t('workspace.pages.vehiclesTitle')}
        </h1>
      </div>

      {/* Search bar */}
      <div className="bg-surface-inset flex h-10 items-center gap-2 rounded-[12px] px-3">
        <Search className="text-ink-subtle size-[18px] shrink-0" aria-hidden="true" />
        <input
          type="search"
          value={searchDraft}
          onChange={(e) => setSearchDraft(e.target.value)}
          placeholder="Make, model or plate"
          className="text-ink placeholder:text-ink-subtle min-w-0 flex-1 bg-transparent text-[16px] focus:outline-none"
        />
        {searchDraft ? (
          <button
            type="button"
            onClick={() => setSearchDraft('')}
            aria-label="Clear search"
            className="text-ink-subtle p-1"
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>

      {/* Filter pills */}
      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
        {chips.map((chip) => {
          const active = chip.id === 'all' ? statuses.length === 0 : statuses.includes(chip.id)
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => {
                if (chip.id === 'all') onClearStatuses()
                else onToggleStatus(chip.id)
              }}
              className={cn(
                'inline-flex h-[34px] shrink-0 items-center gap-1 rounded-full border px-3.5 text-[14px] font-medium transition-colors',
                active ? 'border-ink bg-ink text-surface' : 'border-line bg-surface text-ink-muted',
              )}
            >
              <span>{chip.label}</span>
              {chip.count !== undefined ? <span className="opacity-75">{chip.count}</span> : null}
            </button>
          )
        })}
      </div>

      {/* Fleet Card List */}
      {isError ? (
        <div className="mobile-v2-card rounded-[18px] p-4">
          <ErrorState error={error} onRetry={onRetry} />
        </div>
      ) : isLoading ? (
        <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[18px]">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-3.5">
              <Skeleton className="h-[46px] w-16 rounded-[12px]" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-3.5 w-44" />
              </div>
              <Skeleton className="h-5 w-16 rounded-full" />
            </div>
          ))}
        </div>
      ) : vehicles.length === 0 ? (
        <div className="mobile-v2-card flex flex-col items-center rounded-[18px] px-6 py-10 text-center">
          {isFiltered ? (
            <>
              <SearchX className="text-ink-subtle size-9" aria-hidden="true" />
              <p className="text-ink mt-3 text-[16px] font-semibold">
                {t('workspace.extra.fleetOpsUi.noMatchingVehiclesTitle')}
              </p>
              <Button variant="secondary" size="sm" onClick={onClearAll} className="mt-4">
                {t('workspace.ui.clearFilters')}
              </Button>
            </>
          ) : (
            <>
              <CarFront className="text-ink-subtle size-9" aria-hidden="true" />
              <p className="text-ink mt-3 text-[16px] font-semibold">
                {t('workspace.extra.fleetOpsUi.addFirstVehicleTitle')}
              </p>
              {canCreate ? (
                <Link
                  to={paths.vehicleNew}
                  className="bg-brand-600 mt-4 inline-flex h-10 items-center rounded-[12px] px-4 text-[14px] font-semibold text-white"
                >
                  {t('workspace.extra.fleetOpsUi.addVehicle')}
                </Link>
              ) : null}
            </>
          )}
        </div>
      ) : (
        <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[18px]">
          {vehicles.map((vehicle) => {
            const thumbUrl = thumbnails.get(vehicle.vehicle_id)
            const pill = statusPillConfig(vehicle.effective_status)
            const compState = evaluateVehicleCompliance(vehicle, compliance)

            return (
              <Link
                key={vehicle.vehicle_id}
                to={vehicleDetailPath(vehicle.vehicle_id)}
                className="active:bg-surface-muted flex min-h-[70px] items-center gap-3 px-4 py-3 transition-colors"
              >
                <div className="bg-surface-inset flex h-[46px] w-16 shrink-0 items-center justify-center overflow-hidden rounded-[12px]">
                  {thumbUrl ? (
                    <img
                      src={thumbUrl}
                      alt=""
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <CarFront className="text-ink-subtle size-6" aria-hidden="true" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-ink truncate text-[16px] leading-5 font-semibold">
                    {vehicle.make} {vehicle.model}
                  </p>
                  <p className="text-ink-muted mt-0.5 truncate text-[13.5px]">
                    <span className="identifier">{vehicle.registration_plate}</span> ·{' '}
                    {formatMoney(vehicle.daily_rate_minor, vehicle.currency, { locale })}/d
                  </p>
                  {compState.needsAttention ? (
                    <p className="text-critical-600 dark:text-critical-400 mt-0.5 text-[12px] font-medium">
                      {compState.overall === 'expired' ? 'Doc expired' : 'Doc due soon'}
                    </p>
                  ) : null}
                </div>

                <span
                  className={cn(
                    'inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-semibold',
                    pill.cls,
                  )}
                >
                  <span className={cn('size-1.5 rounded-full', pill.dotCls)} />
                  {pill.label}
                </span>

                <ChevronRight className="text-ink-subtle size-4 shrink-0 rtl:rotate-180" />
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
