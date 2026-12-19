import {
  ArrowRight,
  CalendarDays,
  CarFront,
  Check,
  FileSignature,
  Plus,
  Search,
  SearchX,
  SlidersHorizontal,
  UserRound,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { customerDetailPath, paths, rentalDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Button, Skeleton } from '@/components/ui'
import {
  RENTAL_SORTS,
  type RentalDeskView,
  type RentalSort,
  type RentalStatusCounts,
} from '@/features/rentals/api'
import { MobileAgreementsPanel } from '@/features/rentals/components/MobileAgreementsPanel'
import { MobileQuotationsPanel } from '@/features/rentals/components/MobileQuotationsPanel'
import type { RentalFilters } from '@/features/rentals/components/RentalToolbar'
import { useVehicleThumbnails } from '@/features/vehicles/queries'
import { usePlanFeature } from '@/features/workspace/workspace-context'
import { formatDate, formatTime } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import { cn } from '@/lib/utils/cn'
import type { RentalBoardEntry } from '@/types/database'

export interface MobileRentalsBoardProps {
  rentals: readonly RentalBoardEntry[]
  total: number
  statusCounts?: RentalStatusCounts
  isLoading: boolean
  isError: boolean
  error: unknown
  onRetry: () => void
  filters: RentalFilters
  onFilterChange: (patch: Partial<RentalFilters>) => void
  activeFilterCount: number
  activeTile: RentalDeskView | null
  onClearTile: () => void
  onClearAll: () => void
  isFiltered: boolean
  canCreate: boolean
  locale: string
  timeZone: string
  dayStartIso: string
  dayEndIso: string
}

function getDaysLate(endsAtIso: string, now: Date) {
  const diffMs = now.getTime() - new Date(endsAtIso).getTime()
  const days = Math.floor(diffMs / 86_400_000)
  return days
}

interface SwipeRentalRowProps {
  rental: RentalBoardEntry
  thumbUrl?: string
  locale: string
  timeZone: string
  dayStartMs: number
  dayEndMs: number
  isOpen: boolean
  onOpenChange: (id: string | null) => void
}

function SwipeRentalRow({
  rental,
  thumbUrl,
  locale,
  timeZone,
  dayStartMs,
  dayEndMs,
  isOpen,
  onOpenChange,
}: SwipeRentalRowProps) {
  const touchStartX = useRef<number | null>(null)
  const [dragOffset, setDragOffset] = useState(0)
  const [now] = useState(() => new Date())

  const isDueToday =
    rental.status === 'active' &&
    !rental.is_overdue &&
    new Date(rental.ends_at).getTime() >= dayStartMs &&
    new Date(rental.ends_at).getTime() < dayEndMs

  const daysLate = rental.is_overdue ? getDaysLate(rental.ends_at, now) : 0

  const subtitle = (() => {
    const vehicleLabel = `${rental.vehicle_make} ${rental.vehicle_model}`.trim()
    if (rental.is_overdue) {
      return `${vehicleLabel} · due ${formatDate(new Date(rental.ends_at), { locale, timeZone })}`
    }
    if (rental.status === 'active') {
      const returnTime = formatTime(new Date(rental.ends_at), { locale, timeZone })
      return isDueToday
        ? `${vehicleLabel} · back today ${returnTime}`
        : `${vehicleLabel} · back ${formatDate(new Date(rental.ends_at), { locale, timeZone })}`
    }
    if (rental.status === 'reserved' || rental.status === 'draft') {
      return `${vehicleLabel} · ${formatDate(new Date(rental.starts_at), { locale, timeZone })} ${formatTime(new Date(rental.starts_at), { locale, timeZone })}`
    }
    return `${vehicleLabel} · ${formatDate(new Date(rental.ends_at), { locale, timeZone })}`
  })()

  const subAmount = (() => {
    if (rental.balance_due_minor > 0 && rental.status !== 'cancelled') {
      return `${formatMoney(rental.balance_due_minor, rental.currency, { locale })} due`
    }
    if (rental.deposit_held_minor > 0) {
      return `${formatMoney(rental.deposit_held_minor, rental.currency, { locale })} dep`
    }
    if (rental.payment_status === 'paid' && rental.total_minor > 0) {
      return 'Paid'
    }
    return rental.reference
  })()

  const pill = (() => {
    if (rental.is_overdue) {
      return {
        label: daysLate >= 1 ? `${daysLate}d late` : 'Overdue',
        cls: 'bg-critical-50 text-critical-700',
        dotCls: 'bg-critical-600',
      }
    }
    if (isDueToday) {
      return {
        label: 'Due today',
        cls: 'bg-caution-50 text-caution-700',
        dotCls: 'bg-caution-600',
      }
    }
    if (rental.status === 'active') {
      return {
        label: 'Out',
        cls: 'bg-brand-50 text-brand-800',
        dotCls: 'bg-brand-600',
      }
    }
    if (rental.status === 'reserved') {
      return {
        label: 'Booked',
        cls: 'bg-positive-50 text-positive-700',
        dotCls: 'bg-positive-600',
      }
    }
    if (rental.status === 'draft') {
      return {
        label: 'Draft',
        cls: 'bg-surface-inset text-ink-muted',
        dotCls: 'bg-ink-subtle',
      }
    }
    if (rental.status === 'completed') {
      return {
        label: 'Returned',
        cls: 'bg-surface-inset text-ink-muted',
        dotCls: 'bg-positive-600',
      }
    }
    return {
      label: 'Cancelled',
      cls: 'bg-surface-inset text-ink-subtle',
      dotCls: 'bg-ink-subtle',
    }
  })()

  const isRtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl'
  const translateX = isOpen ? (isRtl ? 148 : -148) : dragOffset
  const primarySwipeActionLabel =
    rental.status === 'active' ? 'Return' : rental.status === 'reserved' ? 'Hand over' : 'Open'

  return (
    <div className="relative min-h-[58px] overflow-hidden select-none">
      {/* Revealed quick action buttons on swipe */}
      {isOpen || dragOffset !== 0 ? (
        <div className="absolute inset-y-0 end-0 flex">
          <Link
            to={customerDetailPath(rental.customer_id)}
            className="bg-surface-inset text-ink flex h-full w-[74px] flex-col items-center justify-center gap-1 text-[12px] font-semibold"
          >
            <UserRound className="size-[18px]" aria-hidden="true" />
            <span>Customer</span>
          </Link>
          <Link
            to={rentalDetailPath(rental.id)}
            className="bg-brand-600 text-ink-on-brand flex h-full w-[74px] flex-col items-center justify-center gap-1 text-[12px] font-semibold"
          >
            <ArrowRight className="size-[18px] rtl:rotate-180" aria-hidden="true" />
            <span>{primarySwipeActionLabel}</span>
          </Link>
        </div>
      ) : null}

      {/* Main row */}
      <Link
        to={rentalDetailPath(rental.id)}
        style={{ transform: `translateX(${translateX}px)` }}
        onTouchStart={(event) => {
          touchStartX.current = event.touches[0]?.clientX ?? null
        }}
        onTouchMove={(event) => {
          if (touchStartX.current === null) return
          const dx = (event.touches[0]?.clientX ?? touchStartX.current) - touchStartX.current
          if (!isRtl) {
            if (dx < 0) setDragOffset(Math.max(-148, dx))
            else if (isOpen && dx > 10) setDragOffset(Math.min(0, -148 + dx))
          } else {
            if (dx > 0) setDragOffset(Math.min(148, dx))
            else if (isOpen && dx < -10) setDragOffset(Math.max(0, 148 + dx))
          }
        }}
        onTouchEnd={() => {
          if ((!isRtl && dragOffset < -52) || (isRtl && dragOffset > 52)) {
            onOpenChange(rental.id)
          } else if (isOpen && ((!isRtl && dragOffset > -100) || (isRtl && dragOffset < 100))) {
            onOpenChange(null)
          }
          setDragOffset(0)
          touchStartX.current = null
        }}
        onClick={(event) => {
          if (isOpen) {
            event.preventDefault()
            onOpenChange(null)
          }
        }}
        className="bg-surface relative flex min-h-[58px] items-center gap-2.5 px-3.5 py-2.5 transition-transform duration-150 ease-out active:opacity-90"
      >
        <div className="bg-surface-inset flex h-10 w-14 shrink-0 items-center justify-center overflow-hidden rounded-[10px]">
          {thumbUrl ? (
            <img src={thumbUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
          ) : (
            <CarFront className="text-ink-subtle size-5" aria-hidden="true" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-ink truncate text-[13.5px] leading-tight font-semibold">
            {rental.customer_name}
          </p>
          <p className="text-ink-muted mt-0.5 truncate text-[12px] leading-tight">{subtitle}</p>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-0.5">
          <span
            className={cn(
              'inline-flex h-5 items-center gap-1 rounded-full px-2 text-[11px] font-semibold',
              pill.cls,
            )}
          >
            <span className={cn('size-1.5 rounded-full', pill.dotCls)} />
            {pill.label}
          </span>
          <span data-numeric="" className="text-ink-subtle text-[11.5px]">
            {subAmount}
          </span>
        </div>
      </Link>
    </div>
  )
}

export function MobileRentalsBoard({
  rentals,
  total,
  statusCounts,
  isLoading,
  isError,
  error,
  onRetry,
  filters,
  onFilterChange,
  activeFilterCount,
  activeTile,
  onClearTile,
  onClearAll,
  isFiltered,
  canCreate,
  locale,
  timeZone,
  dayStartIso,
  dayEndIso,
}: MobileRentalsBoardProps) {
  const { t } = useAppTranslation()
  const hasQuotations = usePlanFeature('quotations')
  const [searchParams, setSearchParams] = useSearchParams()
  const rawTab = searchParams.get('tab')
  const boardTab: 'rentals' | 'agreements' | 'quotations' =
    rawTab === 'agreements'
      ? 'agreements'
      : rawTab === 'quotations' && hasQuotations
        ? 'quotations'
        : 'rentals'

  const setBoardTab = (next: 'rentals' | 'agreements' | 'quotations') => {
    setSearchParams(
      (current) => {
        const updated = new URLSearchParams(current)
        if (next === 'rentals') updated.delete('tab')
        else updated.set('tab', next)
        return updated
      },
      { replace: true },
    )
  }

  const [searchDraft, setSearchDraft] = useState(filters.search)
  const [lastSyncedSearch, setLastSyncedSearch] = useState(filters.search)
  const [auxSearch, setAuxSearch] = useState('')
  const [filterSheetOpen, setFilterSheetOpen] = useState(false)
  const [swipedRowId, setSwipedRowId] = useState<string | null>(null)

  if (filters.search !== lastSyncedSearch) {
    setLastSyncedSearch(filters.search)
    setSearchDraft(filters.search)
  }

  useEffect(() => {
    if (boardTab !== 'rentals' || searchDraft === filters.search) return
    const timer = setTimeout(() => onFilterChange({ search: searchDraft }), 250)
    return () => clearTimeout(timer)
  }, [boardTab, searchDraft, filters.search, onFilterChange])

  const vehicleIds = useMemo(() => Array.from(new Set(rentals.map((r) => r.vehicle_id))), [rentals])
  const thumbnails = useVehicleThumbnails(vehicleIds)

  const dayStartMs = new Date(dayStartIso).getTime()
  const dayEndMs = new Date(dayEndIso).getTime()

  const groupedSections = useMemo(() => {
    if (filters.status !== 'all' && !filters.overdueOnly && activeTile === null) {
      return [
        {
          id: 'list',
          label: null as string | null,
          items: rentals,
        },
      ]
    }
    const overdue: RentalBoardEntry[] = []
    const outNow: RentalBoardEntry[] = []
    const startingSoon: RentalBoardEntry[] = []
    const others: RentalBoardEntry[] = []

    for (const row of rentals) {
      if (row.is_overdue) overdue.push(row)
      else if (row.status === 'active') outNow.push(row)
      else if (row.status === 'reserved' || row.status === 'draft') startingSoon.push(row)
      else others.push(row)
    }

    const result: Array<{ id: string; label: string | null; items: RentalBoardEntry[] }> = []
    if (overdue.length > 0) {
      result.push({
        id: 'overdue',
        label: t('workspace.ui.statusOverdue', { defaultValue: 'Overdue' }),
        items: overdue,
      })
    }
    if (outNow.length > 0) {
      result.push({
        id: 'out-now',
        label: 'Out now',
        items: outNow,
      })
    }
    if (startingSoon.length > 0) {
      result.push({
        id: 'starting-soon',
        label: 'Starting soon',
        items: startingSoon,
      })
    }
    if (others.length > 0) {
      result.push({
        id: 'others',
        label: 'Completed & others',
        items: others,
      })
    }
    return result
  }, [rentals, filters.status, filters.overdueOnly, activeTile, t])

  const hasExtraFilters =
    filters.payment !== 'any' ||
    filters.overdueOnly ||
    filters.sort !== 'starting' ||
    activeTile !== null ||
    filters.status === 'cancelled'

  const statusChips = [
    { value: 'all', label: t('common.all'), count: statusCounts?.all },
    { value: 'active', label: 'Out', count: statusCounts?.active },
    { value: 'reserved', label: 'Booked', count: statusCounts?.reserved },
    { value: 'draft', label: 'Draft', count: statusCounts?.draft },
    { value: 'completed', label: 'Completed', count: statusCounts?.completed },
  ] as const

  const currentSearchValue = boardTab === 'rentals' ? searchDraft : auxSearch
  const clearCurrentSearch = () => {
    if (boardTab === 'rentals') setSearchDraft('')
    else setAuxSearch('')
  }

  return (
    <div className="space-y-3.5">
      {/* Compact title + Top right action buttons */}
      <div className="flex items-center justify-between gap-2 px-1">
        <h1 className="text-ink text-[24px] leading-tight font-bold tracking-[-0.02em]">
          {boardTab === 'agreements'
            ? t('nav.items.agreements')
            : boardTab === 'quotations'
              ? t('nav.items.quotations')
              : t('workspace.pages.rentalsTitle')}
        </h1>

        <div className="flex items-center gap-2">
          <Link
            to={paths.calendar}
            aria-label={t('nav.items.calendar')}
            className="bg-surface border-line/60 text-ink flex size-9 items-center justify-center rounded-full border shadow-sm"
          >
            <CalendarDays className="size-[18px]" aria-hidden="true" />
          </Link>
          {boardTab === 'rentals' ? (
            <button
              type="button"
              onClick={() => setFilterSheetOpen(true)}
              aria-label={t('common.filters')}
              className="bg-surface border-line/60 text-ink relative flex size-9 items-center justify-center rounded-full border shadow-sm"
            >
              <SlidersHorizontal className="size-[18px]" aria-hidden="true" />
              {hasExtraFilters || activeFilterCount > 1 ? (
                <span className="bg-brand-600 border-surface absolute end-1.5 top-1.5 size-2 rounded-full border" />
              ) : null}
            </button>
          ) : null}
          {canCreate ? (
            <Link
              to={boardTab === 'quotations' ? paths.quotationNew : paths.rentalNew}
              aria-label={
                boardTab === 'quotations'
                  ? t('workspace.extra.quotations.newQuotation')
                  : t('nav.mobile.newRental')
              }
              className="bg-brand-600 text-ink-on-brand flex size-9 items-center justify-center rounded-full shadow-sm"
            >
              <Plus className="size-[18px]" aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      </div>

      {/* Unified Tabs: Rentals | Agreements | Quotations */}
      <div
        className={cn(
          'bg-surface-inset grid gap-0.5 rounded-[11px] p-0.5',
          hasQuotations ? 'grid-cols-3' : 'grid-cols-2',
        )}
      >
        <button
          type="button"
          onClick={() => setBoardTab('rentals')}
          className={cn(
            'rounded-[9px] px-2 py-[7px] text-center text-[13.5px] transition-all',
            boardTab === 'rentals'
              ? 'bg-surface text-ink font-semibold shadow-sm'
              : 'text-ink-muted font-medium',
          )}
        >
          {t('nav.items.rentals')}
        </button>
        <button
          type="button"
          onClick={() => setBoardTab('agreements')}
          className={cn(
            'rounded-[9px] px-2 py-[7px] text-center text-[13.5px] transition-all',
            boardTab === 'agreements'
              ? 'bg-surface text-ink font-semibold shadow-sm'
              : 'text-ink-muted font-medium',
          )}
        >
          {t('nav.items.agreements')}
        </button>
        {hasQuotations ? (
          <button
            type="button"
            onClick={() => setBoardTab('quotations')}
            className={cn(
              'rounded-[9px] px-2 py-[7px] text-center text-[13.5px] transition-all',
              boardTab === 'quotations'
                ? 'bg-surface text-ink font-semibold shadow-sm'
                : 'text-ink-muted font-medium',
            )}
          >
            {t('nav.items.quotations')}
          </button>
        ) : null}
      </div>

      {/* Search bar */}
      <div className="bg-surface-inset flex h-10 items-center gap-2 rounded-[12px] px-3">
        <Search className="text-ink-subtle size-[18px] shrink-0" aria-hidden="true" />
        <input
          type="search"
          value={currentSearchValue}
          onChange={(event) => {
            if (boardTab === 'rentals') setSearchDraft(event.target.value)
            else setAuxSearch(event.target.value)
          }}
          placeholder={
            boardTab === 'agreements'
              ? 'Search agreement #, customer, plate'
              : boardTab === 'quotations'
                ? t('workspace.extra.quotations.searchPlaceholder')
                : 'Name, plate or RNT number'
          }
          className="text-ink placeholder:text-ink-subtle min-w-0 flex-1 bg-transparent text-[16px] focus:outline-none"
        />
        {currentSearchValue ? (
          <button
            type="button"
            onClick={clearCurrentSearch}
            aria-label={t('common.clear', { defaultValue: 'Clear' })}
            className="text-ink-subtle p-1"
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>

      {boardTab === 'agreements' ? (
        <MobileAgreementsPanel search={auxSearch} locale={locale} timeZone={timeZone} />
      ) : boardTab === 'quotations' && hasQuotations ? (
        <MobileQuotationsPanel search={auxSearch} />
      ) : (
        <>
          {/* Filter chips with counts: All | Out | Booked | Draft | Completed */}
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
            {statusChips.map((chip) => {
              const selected = !activeTile && !filters.overdueOnly && filters.status === chip.value
              return (
                <button
                  key={chip.value}
                  type="button"
                  onClick={() => onFilterChange({ status: chip.value, overdueOnly: false })}
                  className={cn(
                    'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors',
                    selected
                      ? 'border-brand-600 bg-brand-600 text-ink-on-brand font-semibold'
                      : 'border-line bg-surface text-ink-muted',
                  )}
                >
                  <span>{chip.label}</span>
                  {chip.count !== undefined ? (
                    <span data-numeric="" className="text-[11.5px] opacity-75">
                      {chip.count}
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>

          {activeTile ? (
            <div className="bg-brand-50 text-brand-800 flex items-center justify-between rounded-[12px] px-3.5 py-2 text-[12.5px] font-medium">
              <span>View: {activeTile}</span>
              <button type="button" onClick={onClearTile} className="font-semibold underline">
                {t('workspace.ui.clearFilters')}
              </button>
            </div>
          ) : null}

          {/* Rental list / loading / empty */}
          {isError ? (
            <div className="mobile-v2-card rounded-[16px] p-4">
              <ErrorState error={error} onRetry={onRetry} />
            </div>
          ) : isLoading ? (
            <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[16px]">
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="flex items-center gap-3 px-4 py-3.5">
                  <Skeleton className="h-[46px] w-16 rounded-[12px]" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-3.5 w-44" />
                  </div>
                  <Skeleton className="h-5 w-16 rounded-full" />
                </div>
              ))}
            </div>
          ) : rentals.length === 0 ? (
            <div className="mobile-v2-card flex flex-col items-center rounded-[16px] px-6 py-10 text-center">
              {isFiltered ? (
                <>
                  <SearchX className="text-ink-subtle size-9" aria-hidden="true" />
                  <p className="text-ink mt-3 text-[15px] font-semibold">
                    {t('workspace.extra.rentalsUi.noMatchingTitle')}
                  </p>
                  <p className="text-ink-muted mt-1 text-[13px]">
                    {t('workspace.extra.rentalsUi.noMatchingDesc')}
                  </p>
                  <Button variant="secondary" size="sm" onClick={onClearAll} className="mt-4">
                    {t('workspace.ui.clearFilters')}
                  </Button>
                </>
              ) : (
                <>
                  <FileSignature className="text-ink-subtle size-9" aria-hidden="true" />
                  <p className="text-ink mt-3 text-[15px] font-semibold">
                    {t('workspace.extra.rentalsUi.emptyRentalsTitle')}
                  </p>
                  <p className="text-ink-muted mt-1 text-[13px]">
                    {t('workspace.extra.rentalsUi.emptyRentalsDesc')}
                  </p>
                  {canCreate ? (
                    <Link
                      to={paths.rentalNew}
                      className="bg-brand-600 text-ink-on-brand mt-4 inline-flex h-10 items-center rounded-[12px] px-4 text-[13.5px] font-semibold"
                    >
                      {t('nav.mobile.newRental')}
                    </Link>
                  ) : null}
                </>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {groupedSections.map((group) => (
                <section key={group.id} className="space-y-1.5">
                  {group.label ? (
                    <p className="text-ink-subtle px-1 text-[11px] font-semibold tracking-[0.5px] uppercase">
                      {group.label}
                    </p>
                  ) : null}
                  <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[16px]">
                    {group.items.map((rental) => (
                      <SwipeRentalRow
                        key={rental.id}
                        rental={rental}
                        thumbUrl={thumbnails.get(rental.vehicle_id)}
                        locale={locale}
                        timeZone={timeZone}
                        dayStartMs={dayStartMs}
                        dayEndMs={dayEndMs}
                        isOpen={swipedRowId === rental.id}
                        onOpenChange={setSwipedRowId}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </>
      )}

      {/* Filter Bottom Sheet (06 · Rentals filter sheet) */}
      {filterSheetOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-black/45"
            aria-hidden="true"
            onClick={() => setFilterSheetOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t('common.filters')}
            className="mobile-v2-sheet fixed inset-x-0 bottom-0 flex max-h-[85vh] flex-col rounded-t-[28px] px-5 pt-2 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
          >
            <div className="mx-auto mb-3 h-[5px] w-[38px] rounded-full bg-black/15 dark:bg-white/20" />
            <div className="flex items-center justify-between pb-3">
              <h2 className="text-ink text-[20px] font-bold">{t('common.filters')}</h2>
              <button
                type="button"
                onClick={() => {
                  onClearAll()
                }}
                className="text-brand-800 text-[15px] font-medium"
              >
                {t('workspace.ui.clearFilters')}
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto pb-4">
              {/* Status chips */}
              <div className="space-y-2.5">
                <p className="text-ink text-[15px] font-semibold">
                  {t('workspace.extra.rentalsUi.contractStatus')}
                </p>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      {
                        value: 'all',
                        label: t('common.all'),
                        overdue: false,
                      },
                      {
                        value: 'active',
                        label: 'Out',
                        overdue: false,
                      },
                      {
                        value: 'reserved',
                        label: 'Booked',
                        overdue: false,
                      },
                      {
                        value: 'draft',
                        label: 'Draft',
                        overdue: false,
                      },
                      {
                        value: 'completed',
                        label: 'Completed',
                        overdue: false,
                      },
                      {
                        value: 'overdue',
                        label: t('workspace.ui.statusOverdue', { defaultValue: 'Overdue' }),
                        overdue: true,
                      },
                      {
                        value: 'cancelled',
                        label: t('workspace.ui.statusCancelled'),
                        overdue: false,
                      },
                    ] as const
                  ).map((chip) => {
                    const selected = chip.overdue
                      ? filters.overdueOnly
                      : !filters.overdueOnly && filters.status === chip.value
                    return (
                      <button
                        key={chip.value}
                        type="button"
                        onClick={() => {
                          if (chip.overdue) {
                            onFilterChange({ status: 'all', overdueOnly: !filters.overdueOnly })
                          } else {
                            onFilterChange({
                              status: chip.value,
                              overdueOnly: false,
                            })
                          }
                        }}
                        className={cn(
                          'inline-flex h-[34px] items-center gap-1.5 rounded-full border px-3.5 text-[14px] font-medium transition-colors',
                          selected
                            ? 'border-brand-600 bg-brand-600 text-ink-on-brand'
                            : 'border-line bg-surface text-ink-muted',
                        )}
                      >
                        {selected ? <Check className="size-3.5" /> : null}
                        {chip.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Money chips */}
              <div className="space-y-2.5">
                <p className="text-ink text-[15px] font-semibold">Money</p>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { value: 'any', label: t('common.all') },
                      {
                        value: 'outstanding',
                        label: 'Owes money',
                      },
                      {
                        value: 'settled',
                        label: 'Fully paid',
                      },
                    ] as const
                  ).map((chip) => {
                    const selected = filters.payment === chip.value
                    return (
                      <button
                        key={chip.value}
                        type="button"
                        onClick={() => onFilterChange({ payment: chip.value })}
                        className={cn(
                          'inline-flex h-[34px] items-center gap-1.5 rounded-full border px-3.5 text-[14px] font-medium transition-colors',
                          selected
                            ? 'border-brand-600 bg-brand-600 text-ink-on-brand'
                            : 'border-line bg-surface text-ink-muted',
                        )}
                      >
                        {selected ? <Check className="size-3.5" /> : null}
                        {chip.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Sort chips */}
              <div className="space-y-2.5">
                <p className="text-ink text-[15px] font-semibold">
                  {t('workspace.extra.rentalsUi.sortRentals')}
                </p>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(RENTAL_SORTS).map(([value, config]) => {
                    const selected = filters.sort === value
                    const label =
                      value === 'starting'
                        ? t('workspace.extra.rentalOps.sortStartingSoonest')
                        : value === 'starting_desc'
                          ? t('workspace.extra.rentalOps.sortStartingLatest')
                          : value === 'newest'
                            ? t('workspace.extra.rentalOps.sortRecentlyAdded')
                            : value === 'returning'
                              ? t('workspace.extra.rentalOps.sortReturningSoonest')
                              : value === 'balance'
                                ? t('workspace.extra.rentalOps.sortLargestBalance')
                                : config.label
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => onFilterChange({ sort: value as RentalSort })}
                        className={cn(
                          'inline-flex h-[34px] items-center gap-1.5 rounded-full border px-3.5 text-[14px] font-medium transition-colors',
                          selected
                            ? 'border-brand-600 bg-brand-600 text-ink-on-brand'
                            : 'border-line bg-surface text-ink-muted',
                        )}
                      >
                        {selected ? <Check className="size-3.5" /> : null}
                        {label}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setFilterSheetOpen(false)}
              className="bg-brand-600 text-ink-on-brand mt-2 flex h-[52px] w-full items-center justify-center rounded-[15px] text-[17px] font-semibold"
            >
              {`Show ${total} rental${total === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
