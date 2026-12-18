import { CalendarSearch, ChevronDown, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { Link } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { Skeleton } from '@/components/ui'
import { CALENDAR_VIEW_LABELS, type CalendarView } from '@/features/calendar/ranges'
import { placeInterval, type TimeGrid } from '@/features/calendar/time-grid'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { cn } from '@/lib/utils/cn'
import type { RentalScheduleEntry, VehicleFleetEntry } from '@/types/database'

export interface MobileCalendarBoardProps {
  grid: TimeGrid
  view: CalendarView
  onViewChange: (view: CalendarView) => void
  selectedDay: Date
  selectedDayIso: string
  isTodayInRange: boolean
  rangeLabel: string
  onAnchorChange: (day: Date) => void
  onStep: (direction: -1 | 1) => void
  onToday: () => void
  vehicles: readonly VehicleFleetEntry[]
  rentalsByVehicle: Map<string, RentalScheduleEntry[]>
  dimmedRentalIds: Set<string> | null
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

function cycleView(current: CalendarView): CalendarView {
  if (current === 'week') return 'fortnight'
  if (current === 'fortnight') return 'day'
  if (current === 'day') return 'month'
  return 'week'
}

export function MobileCalendarBoard({
  grid,
  view,
  onViewChange,
  selectedDay,
  selectedDayIso,
  isTodayInRange,
  rangeLabel,
  onAnchorChange,
  onStep,
  onToday,
  vehicles,
  rentalsByVehicle,
  dimmedRentalIds,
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
  const stripDays = grid.days.slice(0, 7)

  return (
    <div className="space-y-3.5">
      {/* Top right action icons row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onStep(-1)}
            aria-label={t('common.previous', { defaultValue: 'Previous' })}
            className="bg-surface border-line/60 text-ink flex size-9 items-center justify-center rounded-full border shadow-sm"
          >
            <ChevronLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onToday}
            className={cn(
              'border-line/60 h-9 rounded-full border px-3 text-[13px] font-medium shadow-sm',
              isTodayInRange ? 'bg-brand-600 border-brand-600 text-white' : 'bg-surface text-ink',
            )}
          >
            {t('workspace.extra.calendarOverview.today')}
          </button>
          <button
            type="button"
            onClick={() => onStep(1)}
            aria-label={t('common.next', { defaultValue: 'Next' })}
            className="bg-surface border-line/60 text-ink flex size-9 items-center justify-center rounded-full border shadow-sm"
          >
            <ChevronRight className="size-4 rtl:rotate-180" aria-hidden="true" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleAvailability}
            aria-label={t('workspace.extra.calendarOverview.findFreeVehicle')}
            className={cn(
              'border-line/60 flex size-10 items-center justify-center rounded-full border shadow-sm',
              showAvailability ? 'bg-brand-600 border-brand-600 text-white' : 'bg-surface text-ink',
            )}
          >
            <CalendarSearch className="size-[19px]" aria-hidden="true" />
          </button>
          {canCreate ? (
            <Link
              to={paths.rentalNew}
              aria-label={t('workspace.extra.calendarOverview.newRental')}
              className="bg-surface border-line/60 text-ink flex size-10 items-center justify-center rounded-full border shadow-sm"
            >
              <Plus className="size-[19px]" aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      </div>

      {/* Large title + current span label */}
      <div className="flex items-baseline justify-between gap-2 px-1">
        <h1 className="text-ink text-[32px] leading-[1.15] font-bold tracking-[-0.025em]">
          {t('workspace.pages.rentalsTitle')}
        </h1>
        <span className="text-ink-subtle truncate text-[13px] font-medium">{rangeLabel}</span>
      </div>

      {/* List | Calendar segmented toggle + span selector */}
      <div className="flex items-center gap-2.5">
        <div className="bg-surface-inset grid flex-1 grid-cols-2 gap-0.5 rounded-[11px] p-0.5">
          <Link
            to={paths.rentals}
            className="text-ink-muted rounded-[9px] px-2 py-[7px] text-center text-[14px] font-medium"
          >
            {t('workspace.extra.calendarOverview.viewList', { defaultValue: 'List' })}
          </Link>
          <span className="bg-surface text-ink rounded-[9px] px-2 py-[7px] text-center text-[14px] font-semibold shadow-sm">
            {t('nav.calendar', { defaultValue: 'Calendar' })}
          </span>
        </div>

        <button
          type="button"
          onClick={() => onViewChange(cycleView(view))}
          className="bg-surface border-line text-ink-muted inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[14px] font-medium"
        >
          <span>{CALENDAR_VIEW_LABELS[view]}</span>
          <ChevronDown className="size-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* 7-day horizontal date strip */}
      <div className="grid grid-cols-7 gap-1 pt-1">
        {stripDays.map((day) => {
          const isSelected = day.isoDate === selectedDayIso
          const weekdayLetter = new Intl.DateTimeFormat(locale, {
            weekday: 'narrow',
            timeZone,
          }).format(day.start)
          const dayNum = new Intl.DateTimeFormat(locale, {
            day: 'numeric',
            timeZone,
          }).format(day.start)

          return (
            <button
              key={day.isoDate}
              type="button"
              onClick={() => onAnchorChange(day.start)}
              className={cn(
                'flex flex-col items-center justify-center rounded-[12px] py-2 transition-colors',
                isSelected
                  ? 'bg-brand-600 text-white shadow-sm'
                  : day.isToday
                    ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200'
                    : 'text-ink hover:bg-surface',
              )}
            >
              <span
                className={cn(
                  'text-[12px] font-semibold',
                  isSelected ? 'text-white/90' : 'text-ink-subtle',
                )}
              >
                {weekdayLetter}
              </span>
              <span className="mt-0.5 text-[17px] leading-tight font-bold">{dayNum}</span>
            </button>
          )
        })}
      </div>

      {/* Fleet timeline rows */}
      <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[20px]">
        {isLoading ? (
          <div className="space-y-3 p-4">
            {Array.from({ length: 5 }).map((_, index) => (
              <div key={index} className="flex items-center gap-3">
                <Skeleton className="h-9 w-24 rounded-lg" />
                <Skeleton className="h-8 flex-1 rounded-lg" />
              </div>
            ))}
          </div>
        ) : vehicles.length === 0 ? (
          <div className="px-4 py-8 text-center">
            <p className="text-ink-muted text-[14px]">
              {t('workspace.extra.calendarOverview.noVehiclesToSchedule')}
            </p>
          </div>
        ) : (
          vehicles.map((vehicle) => {
            const vehicleRentals = rentalsByVehicle.get(vehicle.vehicle_id) ?? []
            const endsDefault = new Date(selectedDay.getTime() + 2 * 86_400_000)

            return (
              <div key={vehicle.vehicle_id} className="flex min-h-[56px] items-center">
                <div className="w-[96px] shrink-0 ps-3.5 pe-2">
                  <p className="text-ink truncate text-[13.5px] font-bold">{vehicle.model}</p>
                  <p className="identifier text-ink-subtle truncate text-[11px]">
                    {vehicle.registration_plate}
                  </p>
                </div>

                <div
                  className="border-line/60 relative h-[56px] flex-1 border-s"
                  onClick={(event) => {
                    if (!canCreate) return
                    if (event.target === event.currentTarget) {
                      onSelectEmptyRow(vehicle, selectedDay, endsDefault)
                    }
                  }}
                >
                  {/* Subtle vertical day grid dividers */}
                  {grid.days.length > 1 && grid.days.length <= 14 ? (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 grid"
                      style={{
                        gridTemplateColumns: `repeat(${grid.days.length}, minmax(0, 1fr))`,
                      }}
                    >
                      {grid.days.map((d) => (
                        <div
                          key={d.isoDate}
                          className={cn(
                            'border-line/40 h-full border-e last:border-e-0',
                            d.isToday && 'bg-brand-500/[0.04]',
                          )}
                        />
                      ))}
                    </div>
                  ) : null}

                  {vehicleRentals.map((rental) => {
                    const placed = placeInterval(
                      grid,
                      new Date(rental.starts_at),
                      new Date(rental.ends_at),
                    )
                    if (!placed) return null

                    const isOverdue =
                      rental.status === 'active' &&
                      !rental.returned_at &&
                      new Date(rental.ends_at).getTime() < now.getTime()

                    const isDimmed = dimmedRentalIds !== null && !dimmedRentalIds.has(rental.id)

                    const barClasses = isOverdue
                      ? 'bg-[#fcebea] border-[#c3352b] text-[#c3352b] dark:bg-critical-500/20 dark:text-critical-200'
                      : rental.status === 'reserved' || rental.status === 'draft'
                        ? 'bg-[#e6f5ee] border-[#127a55] text-[#127a55] dark:bg-success-500/20 dark:text-success-200'
                        : rental.status === 'completed'
                          ? 'bg-surface-inset border-ink-subtle text-ink-muted'
                          : 'bg-[#ebf0fc] border-[#1e46b0] text-[#1e46b0] dark:bg-brand-500/20 dark:text-brand-200'

                    const firstWord =
                      rental.customer_name.trim().split(/\s+/)[0] ?? rental.reference

                    return (
                      <button
                        key={rental.id}
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation()
                          onOpenRental(rental)
                        }}
                        style={{
                          insetInlineStart: `${placed.leftPct}%`,
                          width: `${Math.max(placed.widthPct, 10)}%`,
                        }}
                        title={`${rental.customer_name} (${rental.reference})`}
                        className={cn(
                          'border-s-[3px] absolute top-3 flex h-8 items-center overflow-hidden rounded-[9px] px-2 text-start text-[12px] font-semibold transition-opacity',
                          barClasses,
                          isDimmed && 'opacity-30',
                        )}
                      >
                        <span className="truncate">{firstWord}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
