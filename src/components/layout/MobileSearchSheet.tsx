import * as Dialog from '@radix-ui/react-dialog'
import { CarFront, ChevronRight, Clock, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import { customerDetailPath, paths, rentalDetailPath, vehicleDetailPath } from '@/app/routes/paths'
import { useCustomerList } from '@/features/customers/queries'
import { useRentalList } from '@/features/rentals/queries'
import { useVehicleList } from '@/features/vehicles/queries'
import { usePermission } from '@/features/workspace/workspace-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { cn } from '@/lib/utils/cn'
import { initialsFrom } from '@/lib/utils/monogram'

const RECENT_SEARCHES_KEY = 'ztrack.mobile.recent-searches'
const MAX_RECENT = 5

type SearchScope = 'all' | 'rentals' | 'vehicles' | 'customers'

function readRecentSearches(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed
          .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
          .slice(0, MAX_RECENT)
      : []
  } catch {
    return []
  }
}

function saveRecentSearch(term: string): string[] {
  const cleaned = term.trim()
  if (cleaned.length < 2) return readRecentSearches()
  const next = [
    cleaned,
    ...readRecentSearches().filter((v) => v.toLowerCase() !== cleaned.toLowerCase()),
  ].slice(0, MAX_RECENT)
  try {
    window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next))
  } catch {
    // Ignore storage errors in private browsing.
  }
  return next
}

function vehicleStatusTone(status: string): { label: string; className: string; dot: string } {
  if (status === 'available') {
    return {
      label: 'Free',
      className: 'bg-positive-50 text-positive-700',
      dot: 'bg-positive-600',
    }
  }
  if (status === 'rented') {
    return {
      label: 'Rented',
      className: 'bg-brand-50 text-brand-700',
      dot: 'bg-brand-600',
    }
  }
  if (status === 'maintenance') {
    return {
      label: 'Maintenance',
      className: 'bg-caution-50 text-caution-700',
      dot: 'bg-caution-600',
    }
  }
  return {
    label: status,
    className: 'bg-neutral-badge-50 text-neutral-badge-600',
    dot: 'bg-neutral-badge-600',
  }
}

function rentalStatusTone(
  status: string,
  isOverdue: boolean,
): { label: string; className: string; dot: string } {
  if (isOverdue) {
    return {
      label: 'Overdue',
      className: 'bg-critical-50 text-critical-700',
      dot: 'bg-critical-600',
    }
  }
  if (status === 'active') {
    return {
      label: 'Active',
      className: 'bg-brand-50 text-brand-700',
      dot: 'bg-brand-600',
    }
  }
  if (status === 'reserved') {
    return {
      label: 'Reserved',
      className: 'bg-caution-50 text-caution-700',
      dot: 'bg-caution-600',
    }
  }
  if (status === 'completed') {
    return {
      label: 'Completed',
      className: 'bg-positive-50 text-positive-700',
      dot: 'bg-positive-600',
    }
  }
  return {
    label: status,
    className: 'bg-neutral-badge-50 text-neutral-badge-600',
    dot: 'bg-neutral-badge-600',
  }
}

function SearchResultsBody({ onClose }: { readonly onClose: () => void }) {
  const { t } = useAppTranslation()
  const canViewRentals = usePermission('rentals.view')
  const canViewVehicles = usePermission('vehicles.view')
  const canViewCustomers = usePermission('customers.view')

  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<SearchScope>('all')
  const [recent, setRecent] = useState<string[]>(readRecentSearches)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const id = window.requestAnimationFrame(() => inputRef.current?.focus())
    return () => window.cancelAnimationFrame(id)
  }, [])

  const trimmed = query.trim()

  const rentalsQuery = useRentalList({ search: trimmed, page: 1, pageSize: 6 })
  const vehiclesQuery = useVehicleList({ search: trimmed, page: 1, pageSize: 6 })
  const customersQuery = useCustomerList({ search: trimmed, page: 1, pageSize: 6 })

  const rentals = useMemo(
    () => (canViewRentals ? (rentalsQuery.data?.rows ?? []) : []),
    [canViewRentals, rentalsQuery.data?.rows],
  )
  const vehicles = useMemo(
    () => (canViewVehicles ? (vehiclesQuery.data?.rows ?? []) : []),
    [canViewVehicles, vehiclesQuery.data?.rows],
  )
  const customers = useMemo(
    () => (canViewCustomers ? (customersQuery.data?.rows ?? []) : []),
    [canViewCustomers, customersQuery.data?.rows],
  )

  const rentalTotal = canViewRentals ? (rentalsQuery.data?.total ?? 0) : 0
  const vehicleTotal = canViewVehicles ? (vehiclesQuery.data?.total ?? 0) : 0
  const customerTotal = canViewCustomers ? (customersQuery.data?.total ?? 0) : 0

  const handleSelectResult = () => {
    if (trimmed.length >= 2) {
      setRecent(saveRecentSearch(trimmed))
    }
    onClose()
  }

  const clearRecent = () => {
    setRecent([])
    try {
      window.localStorage.removeItem(RECENT_SEARCHES_KEY)
    } catch {
      // Ignore storage error.
    }
  }

  interface ScopePill {
    readonly id: SearchScope
    readonly label: string
    readonly count?: number
    readonly visible: boolean
  }

  const scopePills: readonly ScopePill[] = (
    [
      { id: 'all', label: t('common.all', { defaultValue: 'All' }), visible: true },
      { id: 'rentals', label: t('nav.items.rentals'), count: rentalTotal, visible: canViewRentals },
      {
        id: 'vehicles',
        label: t('nav.items.vehicles'),
        count: vehicleTotal,
        visible: canViewVehicles,
      },
      {
        id: 'customers',
        label: t('nav.items.customers'),
        count: customerTotal,
        visible: canViewCustomers,
      },
    ] satisfies readonly ScopePill[]
  ).filter((p) => p.visible)

  const showVehicles =
    canViewVehicles && (scope === 'all' || scope === 'vehicles') && vehicles.length > 0
  const showRentals =
    canViewRentals && (scope === 'all' || scope === 'rentals') && rentals.length > 0
  const showCustomers =
    canViewCustomers && (scope === 'all' || scope === 'customers') && customers.length > 0

  const isLoading =
    trimmed.length > 0 &&
    ((canViewRentals && rentalsQuery.isFetching) ||
      (canViewVehicles && vehiclesQuery.isFetching) ||
      (canViewCustomers && customersQuery.isFetching))

  return (
    <div className="flex h-full flex-col">
      {/* Search input header */}
      <div className="px-4 pt-3 pb-2">
        <div className="flex items-center gap-2.5">
          <div className="bg-surface border-brand-600 flex h-10 min-w-0 flex-1 items-center gap-2 rounded-[12px] border-2 px-3">
            <Search className="text-ink-subtle size-4.5 shrink-0" aria-hidden="true" />
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('nav.mobile.searchPlaceholder', {
                defaultValue: 'Search rentals, customers, vehicles',
              })}
              aria-label={t('nav.mobile.searchPlaceholder', {
                defaultValue: 'Search rentals, customers, vehicles',
              })}
              className="text-ink placeholder:text-ink-subtle min-w-0 flex-1 bg-transparent text-[15px] outline-none"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label={t('common.clear', { defaultValue: 'Clear' })}
                className="bg-ink-subtle/70 text-surface flex size-5 shrink-0 items-center justify-center rounded-full"
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-brand-600 shrink-0 text-[16px] font-medium"
          >
            {t('common.cancel')}
          </button>
        </div>

        {/* Scope pills */}
        <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-1">
          {scopePills.map((pill) => {
            const active = scope === pill.id
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setScope(pill.id)}
                className={cn(
                  'inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13.5px] font-medium transition-colors',
                  active
                    ? 'bg-ink border-ink text-surface'
                    : 'bg-surface border-line text-ink-muted',
                )}
              >
                <span>{pill.label}</span>
                {typeof pill.count === 'number' && trimmed.length > 0 ? (
                  <span
                    className={cn('text-[12.5px]', active ? 'text-surface/75' : 'text-ink-subtle')}
                  >
                    {pill.count}
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      {/* Results body */}
      <div className="flex-1 space-y-4 overflow-y-auto px-4 pt-2 pb-[calc(2rem+env(safe-area-inset-bottom))]">
        {!trimmed && recent.length > 0 ? (
          <section className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <p className="text-ink-subtle text-[12px] font-semibold tracking-wider uppercase">
                {t('nav.mobile.recentSearches', { defaultValue: 'Recent searches' })}
              </p>
              <button
                type="button"
                onClick={clearRecent}
                className="text-brand-600 text-[13px] font-medium"
              >
                {t('common.clear', { defaultValue: 'Clear' })}
              </button>
            </div>
            <div className="mobile-v2-card divide-line divide-y overflow-hidden">
              {recent.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setQuery(item)}
                  className="hover:bg-surface-muted flex w-full items-center gap-3 px-4 py-3 text-start transition-colors"
                >
                  <Clock className="text-ink-subtle size-4 shrink-0" aria-hidden="true" />
                  <span className="text-ink flex-1 truncate text-[15px]">{item}</span>
                  <ChevronRight className="text-ink-subtle size-4 shrink-0 rtl:rotate-180" />
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {showVehicles ? (
          <section className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <p className="text-ink-subtle text-[12px] font-semibold tracking-wider uppercase">
                {t('nav.items.vehicles')}
              </p>
              <Link
                to={paths.vehicles}
                onClick={handleSelectResult}
                className="text-brand-600 text-[14px] font-medium"
              >
                {t('nav.mobile.seeAllCount', {
                  count: vehicleTotal,
                  defaultValue: `See all ${vehicleTotal}`,
                })}
              </Link>
            </div>
            <div className="mobile-v2-card divide-line divide-y overflow-hidden">
              {vehicles.slice(0, 4).map((vehicle) => {
                const badge = vehicleStatusTone(vehicle.effective_status)
                return (
                  <Link
                    key={vehicle.vehicle_id}
                    to={vehicleDetailPath(vehicle.vehicle_id)}
                    onClick={handleSelectResult}
                    className="hover:bg-surface-muted flex items-center gap-3 px-4 py-3 transition-colors"
                  >
                    <div className="bg-surface-inset flex h-9.5 w-12.5 shrink-0 items-center justify-center rounded-[11px]">
                      <CarFront className="text-brand-600 size-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-ink truncate text-[15.5px] font-semibold">
                        {[vehicle.make, vehicle.model].filter(Boolean).join(' ')}
                      </p>
                      <p className="text-ink-muted truncate text-[13.5px]">
                        <span className="text-brand-600 font-semibold">
                          {vehicle.registration_plate}
                        </span>
                        {vehicle.model_year ? ` · ${vehicle.model_year}` : ''}
                      </p>
                    </div>
                    <span
                      className={cn(
                        'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-semibold',
                        badge.className,
                      )}
                    >
                      <span className={cn('size-1.5 rounded-full', badge.dot)} aria-hidden="true" />
                      {badge.label}
                    </span>
                    <ChevronRight className="text-ink-subtle size-4 shrink-0 rtl:rotate-180" />
                  </Link>
                )
              })}
            </div>
          </section>
        ) : null}

        {showRentals ? (
          <section className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <p className="text-ink-subtle text-[12px] font-semibold tracking-wider uppercase">
                {t('nav.items.rentals')}
              </p>
              <Link
                to={paths.rentals}
                onClick={handleSelectResult}
                className="text-brand-600 text-[14px] font-medium"
              >
                {t('nav.mobile.seeAllCount', {
                  count: rentalTotal,
                  defaultValue: `See all ${rentalTotal}`,
                })}
              </Link>
            </div>
            <div className="mobile-v2-card divide-line divide-y overflow-hidden">
              {rentals.slice(0, 4).map((rental) => {
                const badge = rentalStatusTone(rental.status, rental.is_overdue)
                return (
                  <Link
                    key={rental.id}
                    to={rentalDetailPath(rental.id)}
                    onClick={handleSelectResult}
                    className="hover:bg-surface-muted flex items-center gap-3 px-4 py-3 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-ink truncate text-[15.5px] font-semibold">
                        <span className="font-mono">{rental.reference}</span>
                      </p>
                      <p className="text-ink-muted truncate text-[13.5px]">
                        {rental.customer_name} ·{' '}
                        {[rental.vehicle_make, rental.vehicle_model].filter(Boolean).join(' ')}
                      </p>
                    </div>
                    <span
                      className={cn(
                        'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-semibold',
                        badge.className,
                      )}
                    >
                      <span className={cn('size-1.5 rounded-full', badge.dot)} aria-hidden="true" />
                      {badge.label}
                    </span>
                    <ChevronRight className="text-ink-subtle size-4 shrink-0 rtl:rotate-180" />
                  </Link>
                )
              })}
            </div>
          </section>
        ) : null}

        {showCustomers ? (
          <section className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <p className="text-ink-subtle text-[12px] font-semibold tracking-wider uppercase">
                {t('nav.items.customers')}
              </p>
              <Link
                to={paths.customers}
                onClick={handleSelectResult}
                className="text-brand-600 text-[14px] font-medium"
              >
                {t('nav.mobile.seeAllCount', {
                  count: customerTotal,
                  defaultValue: `See all ${customerTotal}`,
                })}
              </Link>
            </div>
            <div className="mobile-v2-card divide-line divide-y overflow-hidden">
              {customers.slice(0, 4).map((customer) => (
                <Link
                  key={customer.customer_id}
                  to={customerDetailPath(customer.customer_id)}
                  onClick={handleSelectResult}
                  className="hover:bg-surface-muted flex items-center gap-3 px-4 py-3 transition-colors"
                >
                  <div className="bg-brand-50 text-brand-700 flex size-9 shrink-0 items-center justify-center rounded-full text-[13px] font-bold">
                    {initialsFrom(customer.display_name || '?')}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-ink truncate text-[15.5px] font-semibold">
                      {customer.display_name}
                    </p>
                    {customer.phone ? (
                      <p className="text-ink-muted truncate text-[13.5px]">{customer.phone}</p>
                    ) : null}
                  </div>
                  <ChevronRight className="text-ink-subtle size-4 shrink-0 rtl:rotate-180" />
                </Link>
              ))}
            </div>
          </section>
        ) : null}

        {!isLoading &&
        !showVehicles &&
        !showRentals &&
        !showCustomers &&
        (trimmed || recent.length === 0) ? (
          <div className="mobile-v2-card px-5 py-8 text-center">
            <Search className="text-ink-subtle mx-auto mb-2 size-6" aria-hidden="true" />
            <p className="text-ink text-[15px] font-semibold">
              {trimmed
                ? t('nav.mobile.noSearchMatches', { defaultValue: 'No matching records found' })
                : t('nav.mobile.searchHint', {
                    defaultValue: 'Search by plate number, rental ref, or customer name',
                  })}
            </p>
          </div>
        ) : null}
      </div>
    </div>
  )
}

export interface MobileSearchSheetProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
}

/**
 * Full-screen mobile search sheet (`03 · Search`) querying rentals, vehicles,
 * and customers simultaneously with scope filter pills and recent searches.
 */
export function MobileSearchSheet({ open, onOpenChange }: MobileSearchSheetProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="bg-canvas fixed inset-0 z-50 flex flex-col pt-[env(safe-area-inset-top)] outline-none lg:hidden"
        >
          <Dialog.Title className="sr-only">Search</Dialog.Title>
          {open ? <SearchResultsBody onClose={() => onOpenChange(false)} /> : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
