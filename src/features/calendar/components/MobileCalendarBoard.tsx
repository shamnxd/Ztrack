import {
  ArrowLeft,
  CalendarSearch,
  CarFront,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Plus,
  Search,
  X,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { Skeleton } from '@/components/ui'
import { buildRange, startOfWeekInTimeZone } from '@/features/calendar/ranges'
import type { DayOperations } from '@/features/calendar/schedule'
import { buildTimeGrid } from '@/features/calendar/time-grid'
import { formatDate, formatTime } from '@/lib/datetime/format'
import {
  addDaysInTimeZone,
  addMonthsInTimeZone,
  getZonedParts,
  startOfMonthInTimeZone,
} from '@/lib/datetime/timezone'
import { matchesArabicSearch } from '@/lib/i18n/arabic'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import { cn } from '@/lib/utils/cn'
import type { RentalScheduleEntry, VehicleFleetEntry } from '@/types/database'

export interface MobileCalendarBoardProps {
  anchor: Date
  selectedDay: Date
  selectedDayIso: string
  todayIso: string
  firstDayOfWeek: number
  onAnchorChange: (day: Date) => void
  onToday: () => void
  vehicles: readonly VehicleFleetEntry[]
  rentals: readonly RentalScheduleEntry[]
  operations: DayOperations
  thumbnails: Map<string, string>
  search: string
  onSearchChange: (value: string) => void
  isLoading: boolean
  canCreate: boolean
  showAvailability: boolean
  onToggleAvailability: () => void
  onOpenRental: (rental: RentalScheduleEntry) => void
  onSelectEmptyRow: (vehicle: VehicleFleetEntry, startsAt: Date, endsAt: Date) => void
  locale: string
  timeZone: string
  now: Date
}

type MobileDayFilter = 'all' | 'pickups' | 'returns' | 'overdue' | 'out' | 'free'

function getScheduleContextLabel(
  rental: RentalScheduleEntry,
  dayStartMs: number,
  dayEndMs: number,
  locale: string,
  timeZone: string,
  now: Date,
) {
  const startMs = Date.parse(rental.starts_at)
  const endMs = Date.parse(rental.ends_at)
  const isOverdue = rental.status === 'active' && !rental.returned_at && endMs < now.getTime()

  if (isOverdue) {
    const daysLate = Math.max(1, Math.floor((now.getTime() - endMs) / 86_400_000))
    return {
      label: `Overdue · ${daysLate}d`,
      subtitle: `Was due ${formatDate(new Date(rental.ends_at), { locale, timeZone })}`,
      badgeCls: 'bg-critical-50 text-critical-700',
    }
  }
  if (
    (rental.status === 'reserved' || rental.status === 'draft') &&
    startMs >= dayStartMs &&
    startMs < dayEndMs
  ) {
    const time = formatTime(new Date(rental.starts_at), { locale, timeZone })
    return {
      label: `Pickup ${time}`,
      subtitle: `Until ${formatDate(new Date(rental.ends_at), { locale, timeZone })}`,
      badgeCls: 'bg-positive-50 text-positive-700',
    }
  }
  if (rental.status === 'active' && endMs >= dayStartMs && endMs < dayEndMs) {
    const time = formatTime(new Date(rental.ends_at), { locale, timeZone })
    return {
      label: `Return ${time}`,
      subtitle: `Started ${formatDate(new Date(rental.starts_at), { locale, timeZone })}`,
      badgeCls: 'bg-caution-50 text-caution-700',
    }
  }
  if (rental.status === 'reserved' || rental.status === 'draft') {
    return {
      label: rental.status === 'draft' ? 'Draft' : 'Reserved',
      subtitle: `${formatDate(new Date(rental.starts_at), { locale, timeZone })} → ${formatDate(
        new Date(rental.ends_at),
        { locale, timeZone },
      )}`,
      badgeCls: 'bg-positive-50 text-positive-700',
    }
  }
  if (rental.status === 'completed') {
    return {
      label: 'Returned',
      subtitle: `${formatDate(new Date(rental.starts_at), { locale, timeZone })} → ${formatDate(
        new Date(rental.ends_at),
        { locale, timeZone },
      )}`,
      badgeCls: 'bg-surface-inset text-ink-muted',
    }
  }
  if (rental.status === 'cancelled') {
    return {
      label: 'Cancelled',
      subtitle: formatDate(new Date(rental.starts_at), { locale, timeZone }),
      badgeCls: 'bg-surface-inset text-ink-subtle',
    }
  }
  return {
    label: 'On rent',
    subtitle: `Back ${formatDate(new Date(rental.ends_at), { locale, timeZone })}`,
    badgeCls: 'bg-brand-50 text-brand-800',
  }
}

/**
 * Mobile Calendar Schedule Board (`< lg`):
 * - Unified Month/Week calendar card (tap month title to expand full Month picker)
 * - Quick search across customers, vehicles, and plates
 * - Focused Day Schedule with contextual Pickup/Return/Overdue badges + 1-tap Book on free cars
 */
export function MobileCalendarBoard({
  anchor,
  selectedDay,
  selectedDayIso,
  todayIso,
  firstDayOfWeek,
  onAnchorChange,
  onToday,
  vehicles,
  rentals,
  operations,
  thumbnails,
  search,
  onSearchChange,
  isLoading,
  canCreate,
  showAvailability,
  onToggleAvailability,
  onOpenRental,
  onSelectEmptyRow,
  locale,
  timeZone,
  now,
}: MobileCalendarBoardProps) {
  const { t } = useAppTranslation()
  const [dayFilter, setDayFilter] = useState<MobileDayFilter>('all')
  const [isMonthExpanded, setIsMonthExpanded] = useState(false)
  const [searchOpen, setSearchOpen] = useState(Boolean(search.trim()))

  const trimmedSearch = search.trim()

  // Compact 7-day strip for the active week
  const weekStripDays = useMemo(() => {
    const weekRange = buildRange('week', anchor, timeZone, firstDayOfWeek)
    return buildTimeGrid(weekRange.start, weekRange.dayCount, timeZone, now).days
  }, [anchor, timeZone, firstDayOfWeek, now])

  // Full calendar month grid when user expands the month header
  const monthParts = useMemo(() => getZonedParts(selectedDay, timeZone), [selectedDay, timeZone])
  const fullMonthDays = useMemo(() => {
    const monthFirst = startOfMonthInTimeZone(selectedDay, timeZone)
    const gridStart = startOfWeekInTimeZone(monthFirst, timeZone, firstDayOfWeek)
    const days = buildTimeGrid(gridStart, 42, timeZone, now).days
    const lastRow = days.slice(35)
    const lastRowHasCurrentMonth = lastRow.some((d) => {
      const p = getZonedParts(d.start, timeZone)
      return p.month === monthParts.month && p.year === monthParts.year
    })
    return lastRowHasCurrentMonth ? days : days.slice(0, 35)
  }, [selectedDay, timeZone, firstDayOfWeek, now, monthParts.month, monthParts.year])

  const weekdayLabels = useMemo(
    () =>
      weekStripDays.map((day) =>
        new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone })
          .format(day.start)
          .slice(0, 2),
      ),
    [weekStripDays, locale, timeZone],
  )

  const pickerDays = isMonthExpanded ? fullMonthDays : weekStripDays

  // Track which days in the visible picker have at least one active/scheduled booking
  const activeDayIsoSet = useMemo(() => {
    const active = new Set<string>()
    for (const day of pickerDays) {
      const startMs = day.start.getTime()
      const endMs = day.end.getTime()
      const hasBooking = rentals.some(
        (r) =>
          r.status !== 'cancelled' &&
          Date.parse(r.starts_at) < endMs &&
          Date.parse(r.ends_at) > startMs,
      )
      if (hasBooking) active.add(day.isoDate)
    }
    return active
  }, [pickerDays, rentals])

  const monthHeading = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        month: 'long',
        year: 'numeric',
        timeZone,
      }).format(selectedDay),
    [locale, selectedDay, timeZone],
  )

  const selectedDayTitle = useMemo(() => {
    const formatted = new Intl.DateTimeFormat(locale, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone,
    }).format(selectedDay)
    return selectedDayIso === todayIso
      ? `${t('workspace.extra.calendarOverview.today')} · ${formatted}`
      : formatted
  }, [locale, selectedDay, selectedDayIso, todayIso, timeZone, t])

  const selectedDayEnd = useMemo(
    () => addDaysInTimeZone(selectedDay, timeZone, 1),
    [selectedDay, timeZone],
  )

  const dayStartMs = selectedDay.getTime()
  const dayEndMs = selectedDayEnd.getTime()

  const filteredVehicles = useMemo(() => {
    if (!trimmedSearch) return vehicles
    return vehicles.filter((v) =>
      matchesArabicSearch(trimmedSearch, [v.make, v.model, v.registration_plate]),
    )
  }, [vehicles, trimmedSearch])

  const selectedDayVehicleIdsBusy = useMemo(() => {
    const busy = new Set<string>()
    for (const r of rentals) {
      if (r.status === 'cancelled' || r.status === 'completed') continue
      if (Date.parse(r.starts_at) < dayEndMs && Date.parse(r.ends_at) > dayStartMs) {
        busy.add(r.vehicle_id)
      }
    }
    return busy
  }, [rentals, dayStartMs, dayEndMs])

  const freeVehiclesOnSelectedDay = useMemo(
    () => filteredVehicles.filter((v) => !selectedDayVehicleIdsBusy.has(v.vehicle_id)),
    [filteredVehicles, selectedDayVehicleIdsBusy],
  )

  const stepCalendar = (direction: -1 | 1) => {
    if (isMonthExpanded) {
      onAnchorChange(
        addMonthsInTimeZone(startOfMonthInTimeZone(selectedDay, timeZone), timeZone, direction),
      )
      return
    }
    onAnchorChange(addDaysInTimeZone(selectedDay, timeZone, direction * 7))
  }

  const displayedRentals = useMemo(() => {
    if (dayFilter === 'pickups') return operations.pickups
    if (dayFilter === 'returns') return operations.returns
    if (dayFilter === 'overdue') return operations.overdue
    if (dayFilter === 'out') return operations.out
    if (dayFilter === 'free') return []

    const seen = new Set<string>()
    const ordered: RentalScheduleEntry[] = []
    for (const list of [
      operations.overdue,
      operations.pickups,
      operations.returns,
      operations.out,
    ]) {
      for (const r of list) {
        if (!seen.has(r.id)) {
          seen.add(r.id)
          ordered.push(r)
        }
      }
    }
    return ordered
  }, [dayFilter, operations])

  const dayChips: ReadonlyArray<{
    id: MobileDayFilter
    label: string
    count: number
    tone?: 'critical' | 'positive'
  }> = [
    {
      id: 'all',
      label: 'All',
      count: new Set([
        ...operations.overdue.map((r) => r.id),
        ...operations.pickups.map((r) => r.id),
        ...operations.returns.map((r) => r.id),
        ...operations.out.map((r) => r.id),
      ]).size,
    },
    ...(operations.overdue.length > 0
      ? [
          {
            id: 'overdue' as const,
            label: 'Overdue',
            count: operations.overdue.length,
            tone: 'critical' as const,
          },
        ]
      : []),
    { id: 'pickups', label: 'Pickups', count: operations.pickups.length },
    { id: 'returns', label: 'Returns', count: operations.returns.length },
    { id: 'out', label: 'On rent', count: operations.out.length },
    {
      id: 'free',
      label: 'Free cars',
      count: freeVehiclesOnSelectedDay.length,
      tone: 'positive',
    },
  ]

  const endsDefault = useMemo(
    () => addDaysInTimeZone(selectedDay, timeZone, 2),
    [selectedDay, timeZone],
  )

  return (
    <div className="space-y-3.5">
      {/* Top Back Link + Action Icons */}
      <div className="flex items-center justify-between pt-1">
        <Link
          to={paths.rentals}
          className="text-brand-800 inline-flex items-center gap-1.5 text-[16px] font-medium"
        >
          <ArrowLeft className="size-[18px] rtl:rotate-180" aria-hidden="true" />
          <span>{t('workspace.pages.rentalsTitle')}</span>
        </Link>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (searchOpen && trimmedSearch) onSearchChange('')
              setSearchOpen((v) => !v)
            }}
            aria-label={t('common.search', { defaultValue: 'Search' })}
            className={cn(
              'border-line/70 flex size-10 items-center justify-center rounded-full border shadow-sm transition-colors',
              searchOpen || trimmedSearch
                ? 'bg-brand-50 text-brand-800 border-brand-200'
                : 'bg-surface text-ink',
            )}
          >
            <Search className="size-[18px]" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onToggleAvailability}
            aria-label={t('workspace.extra.calendarOverview.findFreeVehicle')}
            className={cn(
              'border-line/70 flex size-10 items-center justify-center rounded-full border shadow-sm transition-colors',
              showAvailability
                ? 'bg-brand-600 text-ink-on-brand border-transparent'
                : 'bg-surface text-ink',
            )}
          >
            <CalendarSearch className="size-[19px]" aria-hidden="true" />
          </button>
          {canCreate ? (
            <Link
              to={paths.rentalNew}
              aria-label={t('workspace.extra.calendarOverview.newRental')}
              className="bg-brand-600 text-ink-on-brand flex size-10 items-center justify-center rounded-full shadow-sm transition-transform active:scale-95"
            >
              <Plus className="size-[19px]" aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      </div>

      {/* Page Title */}
      <div className="px-1">
        <h1 className="text-ink text-[24px] leading-tight font-bold tracking-[-0.02em]">
          {t('nav.items.calendar')}
        </h1>
      </div>

      {/* Collapsible quick search */}
      {searchOpen ? (
        <div className="bg-surface-inset flex h-10 items-center gap-2 rounded-[12px] px-3">
          <Search className="text-ink-subtle size-[17px] shrink-0" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Customer, reference, vehicle, or plate..."
            aria-label="Search calendar bookings and vehicles"
            className="text-ink placeholder:text-ink-subtle min-w-0 flex-1 bg-transparent text-[15px] focus:outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {trimmedSearch ? (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label={t('common.clear', { defaultValue: 'Clear' })}
              className="text-ink-subtle hover:text-ink p-1"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Unified Calendar Strip / Expandable Month Card */}
      <div className="mobile-v2-card space-y-2.5 p-3.5">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setIsMonthExpanded((v) => !v)}
              aria-expanded={isMonthExpanded}
              className="text-ink hover:text-brand-800 inline-flex min-w-0 items-center gap-1 text-[16px] font-bold transition-colors"
            >
              <span className="truncate">{monthHeading}</span>
              {isMonthExpanded ? (
                <ChevronUp className="text-ink-subtle size-4 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronDown className="text-ink-subtle size-4 shrink-0" aria-hidden="true" />
              )}
            </button>
            {selectedDayIso !== todayIso ? (
              <button
                type="button"
                onClick={onToday}
                className="bg-brand-50 text-brand-800 rounded-full px-2.5 py-0.5 text-[12px] font-semibold transition-transform active:scale-95"
              >
                {t('workspace.extra.calendarOverview.today')}
              </button>
            ) : null}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => stepCalendar(-1)}
              aria-label={t('common.previous', { defaultValue: 'Previous' })}
              className="bg-surface-inset text-ink hover:bg-surface-muted flex size-8 items-center justify-center rounded-full transition-colors"
            >
              <ChevronLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => stepCalendar(1)}
              aria-label={t('common.next', { defaultValue: 'Next' })}
              className="bg-surface-inset text-ink hover:bg-surface-muted flex size-8 items-center justify-center rounded-full transition-colors"
            >
              <ChevronRight className="size-4 rtl:rotate-180" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Shared Weekday Row */}
        <div className="grid grid-cols-7 gap-1 pt-0.5">
          {weekdayLabels.map((label, idx) => (
            <span
              key={idx}
              className="text-ink-subtle text-center text-[11px] font-semibold uppercase"
            >
              {label}
            </span>
          ))}
        </div>

        {/* Interactive 7-day strip OR full 5/6-week Month Grid */}
        <div className="grid grid-cols-7 gap-1">
          {pickerDays.map((day) => {
            const isSelected = day.isoDate === selectedDayIso
            const hasActivity = activeDayIsoSet.has(day.isoDate)
            const parts = getZonedParts(day.start, timeZone)
            const isCurrentMonth =
              !isMonthExpanded ||
              (parts.month === monthParts.month && parts.year === monthParts.year)
            const dayNum = new Intl.DateTimeFormat(locale, {
              day: 'numeric',
              timeZone,
            }).format(day.start)

            return (
              <button
                key={day.isoDate}
                type="button"
                onClick={() => {
                  onAnchorChange(day.start)
                  if (isMonthExpanded) setIsMonthExpanded(false)
                }}
                className={cn(
                  'flex flex-col items-center justify-center rounded-[12px] py-1.5 transition-all active:scale-95',
                  isSelected
                    ? 'bg-brand-600 text-ink-on-brand shadow-xs'
                    : day.isToday
                      ? 'bg-brand-50 text-brand-800 ring-brand-200 ring-1'
                      : isCurrentMonth
                        ? 'text-ink hover:bg-surface-muted'
                        : 'text-ink-subtle/45 hover:bg-surface-muted',
                )}
              >
                <span className="text-[15.5px] leading-tight font-bold tabular-nums">{dayNum}</span>
                <span
                  aria-hidden="true"
                  className={cn(
                    'mt-1 size-1 rounded-full',
                    hasActivity
                      ? isSelected
                        ? 'bg-ink-on-brand/85'
                        : 'bg-brand-600'
                      : 'bg-transparent',
                  )}
                />
              </button>
            )
          })}
        </div>
      </div>

      <div className="space-y-3">
        {/* Quick day filter chips */}
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
          {dayChips.map((chip) => {
            const active = dayFilter === chip.id
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setDayFilter(chip.id)}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-semibold transition-colors',
                  active
                    ? 'bg-brand-600 text-ink-on-brand border-transparent'
                    : chip.tone === 'critical'
                      ? 'border-critical-200 bg-critical-50 text-critical-700'
                      : chip.tone === 'positive'
                        ? 'border-positive-200 bg-positive-50 text-positive-700'
                        : 'border-line bg-surface text-ink-muted',
                )}
              >
                <span>{chip.label}</span>
                <span
                  className={cn(
                    'rounded-full px-1.5 py-0.5 text-[11px] leading-none font-bold tabular-nums',
                    active ? 'bg-ink-on-brand/20 text-ink-on-brand' : 'bg-surface-inset text-ink',
                  )}
                >
                  {chip.count}
                </span>
              </button>
            )
          })}
        </div>

        {isLoading ? (
          <div className="mobile-v2-card space-y-3 p-4">
            {Array.from({ length: 4 }).map((_, idx) => (
              <Skeleton key={idx} className="h-16 w-full rounded-[14px]" />
            ))}
          </div>
        ) : (
          <>
            {/* Bookings card list for selected day */}
            {dayFilter !== 'free' ? (
              <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[20px]">
                {displayedRentals.length === 0 ? (
                  <div className="px-4 py-8 text-center">
                    <p className="text-ink-muted text-[14px] font-medium">
                      {trimmedSearch
                        ? 'No matching rentals on this date.'
                        : `No rentals scheduled on ${selectedDayTitle}.`}
                    </p>
                  </div>
                ) : (
                  displayedRentals.map((rental) => {
                    const ctx = getScheduleContextLabel(
                      rental,
                      dayStartMs,
                      dayEndMs,
                      locale,
                      timeZone,
                      now,
                    )
                    const thumbUrl = thumbnails.get(rental.vehicle_id)

                    return (
                      <button
                        key={rental.id}
                        type="button"
                        onClick={() => onOpenRental(rental)}
                        className="active:bg-surface-muted flex w-full items-center gap-2.5 px-3.5 py-2.5 text-start transition-colors"
                      >
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt=""
                            className="bg-surface-inset size-10 shrink-0 rounded-[10px] object-cover"
                          />
                        ) : (
                          <div className="bg-surface-inset text-ink-subtle flex size-10 shrink-0 items-center justify-center rounded-[10px]">
                            <CarFront className="size-4.5" aria-hidden="true" />
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-ink truncate text-[13.5px] font-semibold">
                              {rental.customer_name}
                            </p>
                            <span
                              className={cn(
                                'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold',
                                ctx.badgeCls,
                              )}
                            >
                              {ctx.label}
                            </span>
                          </div>
                          <p className="text-ink-muted mt-0.5 truncate text-[12px]">
                            {rental.vehicle_make} {rental.vehicle_model} ·{' '}
                            <span className="identifier">{rental.vehicle_plate}</span>
                          </p>
                          <div className="text-ink-subtle mt-0.5 flex items-center justify-between gap-2 text-[11.5px]">
                            <span className="truncate">{ctx.subtitle}</span>
                            {rental.balance_due_minor > 0 ? (
                              <span
                                data-numeric=""
                                className="text-critical-600 shrink-0 font-semibold"
                              >
                                Due{' '}
                                {formatMoney(rental.balance_due_minor, rental.currency, { locale })}
                              </span>
                            ) : null}
                          </div>
                        </div>

                        <ChevronRight
                          className="text-ink-subtle size-4 shrink-0 rtl:rotate-180"
                          aria-hidden="true"
                        />
                      </button>
                    )
                  })
                )}
              </div>
            ) : null}

            {/* Free vehicles available on selected day */}
            {(dayFilter === 'all' || dayFilter === 'free') &&
            freeVehiclesOnSelectedDay.length > 0 ? (
              <section className="space-y-2 pt-1">
                <div className="flex items-center justify-between px-1">
                  <p className="text-ink-subtle text-[11px] font-semibold tracking-[0.5px] uppercase">
                    Free on this date ({freeVehiclesOnSelectedDay.length})
                  </p>
                </div>
                <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[16px]">
                  {freeVehiclesOnSelectedDay.map((vehicle) => {
                    const thumbUrl = thumbnails.get(vehicle.vehicle_id)
                    return (
                      <div
                        key={vehicle.vehicle_id}
                        className="flex items-center justify-between gap-2.5 px-3.5 py-2.5"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          {thumbUrl ? (
                            <img
                              src={thumbUrl}
                              alt=""
                              className="bg-surface-inset size-9 shrink-0 rounded-[9px] object-cover"
                            />
                          ) : (
                            <div className="bg-surface-inset text-ink-subtle flex size-9 shrink-0 items-center justify-center rounded-[9px]">
                              <CarFront className="size-4" aria-hidden="true" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-ink truncate text-[13.5px] font-semibold">
                              {vehicle.make} {vehicle.model}
                            </p>
                            <p className="text-ink-subtle truncate text-[12px]">
                              <span className="identifier">{vehicle.registration_plate}</span>
                              {' · '}
                              <span data-numeric="">
                                {formatMoney(vehicle.daily_rate_minor, vehicle.currency, {
                                  locale,
                                })}
                                /day
                              </span>
                            </p>
                          </div>
                        </div>

                        {canCreate ? (
                          <button
                            type="button"
                            onClick={() => onSelectEmptyRow(vehicle, selectedDay, endsDefault)}
                            className="bg-brand-50 text-brand-800 inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-[12.5px] font-semibold transition-transform active:scale-95"
                          >
                            <Plus className="size-3.5" aria-hidden="true" />
                            Book
                          </button>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              </section>
            ) : dayFilter === 'free' ? (
              <div className="mobile-v2-card px-4 py-8 text-center">
                <p className="text-ink-muted text-[14px]">
                  {trimmedSearch
                    ? 'No matching free vehicles on this date.'
                    : `All vehicles are booked on ${selectedDayTitle}.`}
                </p>
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  )
}
