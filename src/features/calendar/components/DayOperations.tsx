import { ArrowDownLeft, ArrowUpRight, CarFront, Clock, TriangleAlert } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

import { Badge, type KpiTone, SegmentedKpiStrip } from '@/components/ui'
import { formatTime } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { cn } from '@/lib/utils/cn'
import type { RentalScheduleEntry } from '@/types/database'

import { dayOperations, type DayOperations as DayOperationsData } from '../schedule'
import type { GridDay } from '../time-grid'

export type DayGroup = 'pickups' | 'returns' | 'out' | 'overdue' | 'free'

export interface DayOperationsStripProps {
  operations: DayOperationsData
  /** Vehicles with nothing booked and nothing wrong with them, for the day. */
  freeVehicleCount: number | null
  active: DayGroup | null
  onSelect: (group: DayGroup) => void
  onClear: () => void
  isLoading: boolean
}

const GROUPS: ReadonlyArray<{
  readonly key: DayGroup
  readonly label: string
  readonly icon: LucideIcon
  readonly tone: KpiTone
}> = [
  { key: 'pickups', label: 'Going out', icon: ArrowUpRight, tone: 'info' },
  { key: 'returns', label: 'Due back', icon: ArrowDownLeft, tone: 'brand' },
  { key: 'out', label: 'Out now', icon: Clock, tone: 'default' },
  { key: 'overdue', label: 'Overdue', icon: TriangleAlert, tone: 'critical' },
  { key: 'free', label: 'Free', icon: CarFront, tone: 'positive' },
]

/**
 * The selected day in five numbers, each of which is also a filter.
 *
 * Five counts on one strip rather than five cards down the page: this sits
 * above a scheduler that needs the vertical space, and a rental desk reads it
 * in one glance before looking at the board itself.
 */
export function DayOperationsStrip({
  operations,
  freeVehicleCount,
  active,
  onSelect,
  onClear,
  isLoading,
}: DayOperationsStripProps) {
  const { t } = useAppTranslation()
  const groupLabels: Record<DayGroup, string> = {
    pickups: t('workspace.extra.calendarOverview.groupGoingOut'),
    returns: t('workspace.extra.calendarOverview.groupDueBack'),
    out: t('workspace.extra.calendarOverview.groupOutNow'),
    overdue: t('workspace.extra.calendarOverview.groupOverdue'),
    free: t('workspace.extra.calendarOverview.groupFree'),
  }
  const counts: Record<DayGroup, number | null> = {
    pickups: operations.pickups.length,
    returns: operations.returns.length,
    out: operations.out.length,
    overdue: operations.overdue.length,
    free: freeVehicleCount,
  }

  return (
    <SegmentedKpiStrip
      isLoading={isLoading}
      items={GROUPS.map((group) => {
        const isActive = active === group.key
        const value = counts[group.key]
        const tone: KpiTone = group.key === 'overdue' && (value ?? 0) === 0 ? 'default' : group.tone

        return {
          key: group.key,
          label: groupLabels[group.key],
          value,
          icon: group.icon,
          tone,
          active: isActive,
          onClick: () => (isActive ? onClear() : onSelect(group.key)),
        }
      })}
    />
  )
}

export interface DayOperationsListProps {
  operations: DayOperationsData
  locale: string
  timeZone: string
  onOpen: (rental: RentalScheduleEntry) => void
}

/**
 * The same day as a worklist.
 *
 * What the counter reads down: who is collecting, at what time, in which car.
 * On a phone this replaces the timeline entirely, because a Gantt chart squeezed
 * onto a 390-pixel screen answers nothing.
 */
export function DayOperationsList({
  operations,
  locale,
  timeZone,
  onOpen,
}: DayOperationsListProps) {
  const { t } = useAppTranslation()
  const sections: ReadonlyArray<{
    key: DayGroup
    title: string
    rentals: readonly RentalScheduleEntry[]
    timeKey: 'starts_at' | 'ends_at'
  }> = [
    {
      key: 'overdue',
      title: t('workspace.extra.calendarOverview.groupOverdue'),
      rentals: operations.overdue,
      timeKey: 'ends_at',
    },
    {
      key: 'pickups',
      title: t('workspace.extra.calendarOverview.groupGoingOut'),
      rentals: operations.pickups,
      timeKey: 'starts_at',
    },
    {
      key: 'returns',
      title: t('workspace.extra.calendarOverview.groupDueBack'),
      rentals: operations.returns,
      timeKey: 'ends_at',
    },
    {
      key: 'out',
      title: t('workspace.extra.calendarOverview.groupOutNow'),
      rentals: operations.out,
      timeKey: 'ends_at',
    },
  ]

  const nonEmpty = sections.filter((section) => section.rentals.length > 0)

  if (nonEmpty.length === 0) {
    return (
      <p className="text-ink-subtle px-4 py-8 text-center text-[0.8125rem]">
        {t('workspace.extra.calendarOverview.nothingScheduledForDay')}
      </p>
    )
  }

  return (
    <div className="divide-line divide-y">
      {nonEmpty.map((section) => (
        <section key={section.key}>
          <h3 className="eyebrow bg-surface-muted px-4 py-1.5">{section.title}</h3>
          <ul className="divide-line divide-y">
            {section.rentals.map((rental) => (
              <li key={`${section.key}-${rental.id}`}>
                <button
                  type="button"
                  onClick={() => onOpen(rental)}
                  className="hover:bg-surface-muted focus-visible:outline-brand-500 flex w-full items-center gap-3 px-4 py-2.5 text-start transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2"
                >
                  <span
                    data-numeric=""
                    className={cn(
                      // Wide enough for a 12-hour clock: "01:39 PM" wraps at 48px.
                      'w-[4.25rem] shrink-0 text-[0.8125rem] font-medium whitespace-nowrap',
                      section.key === 'overdue' ? 'text-critical-700' : 'text-ink',
                    )}
                  >
                    {formatTime(new Date(rental[section.timeKey]), { locale, timeZone })}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="text-ink block truncate text-[0.8125rem]">
                      {rental.customer_name}
                    </span>
                    <span className="text-ink-subtle block truncate text-xs">
                      {rental.vehicle_make} {rental.vehicle_model} · {rental.vehicle_plate}
                    </span>
                  </span>
                  <span className="identifier text-ink-subtle shrink-0 text-xs whitespace-nowrap">
                    {rental.reference}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

export interface RangeAgendaListProps {
  days: readonly GridDay[]
  rentals: readonly RentalScheduleEntry[]
  locale: string
  timeZone: string
  now: Date
  onOpen: (rental: RentalScheduleEntry) => void
}

interface AgendaEntry {
  readonly rental: RentalScheduleEntry
  readonly badge: string
  readonly tone: 'critical' | 'info' | 'brand' | 'neutral'
  readonly timeLabel: string
}

/**
 * Day-by-day agenda for phones across multi-day spans (week, 2 weeks, month).
 * Replaces a horizontal Gantt grid on narrow screens while still showing the
 * full selected range rather than collapsing to a single day.
 */
export function RangeAgendaList({
  days,
  rentals,
  locale,
  timeZone,
  now,
  onOpen,
}: RangeAgendaListProps) {
  const { t } = useAppTranslation()
  const isMonthScale = days.length > 14

  const daySections = days.map((day) => {
    const ops = dayOperations(rentals, day.start, day.end, now)
    const entries: AgendaEntry[] = []
    const seen = new Set<string>()

    const push = (
      list: readonly RentalScheduleEntry[],
      badge: string,
      tone: AgendaEntry['tone'],
      timeKey: 'starts_at' | 'ends_at' | null,
    ) => {
      for (const rental of list) {
        if (seen.has(rental.id)) continue
        seen.add(rental.id)
        entries.push({
          rental,
          badge,
          tone,
          timeLabel: timeKey
            ? formatTime(new Date(rental[timeKey]), { locale, timeZone })
            : t('workspace.extra.calendarOverview.allDayLabel'),
        })
      }
    }

    if (day.isToday) {
      push(ops.overdue, t('workspace.extra.calendarOverview.groupOverdue'), 'critical', 'ends_at')
    }
    push(ops.pickups, t('workspace.extra.calendarOverview.groupGoingOut'), 'info', 'starts_at')
    push(ops.returns, t('workspace.extra.calendarOverview.groupDueBack'), 'brand', 'ends_at')
    push(ops.out, t('workspace.ui.statusOut'), 'neutral', null)

    // In multi-day ranges also surface reserved/draft/completed bookings active during this day.
    const fromMs = day.start.getTime()
    const toMs = day.end.getTime()
    for (const rental of rentals) {
      if (seen.has(rental.id)) continue
      const rStart = Date.parse(rental.starts_at)
      const rEnd = Date.parse(rental.ends_at)
      if (rStart < toMs && rEnd > fromMs) {
        seen.add(rental.id)
        entries.push({
          rental,
          badge:
            rental.status === 'reserved'
              ? t('workspace.ui.statusReserved')
              : rental.status === 'draft'
                ? t('workspace.ui.statusDraft')
                : rental.status === 'completed'
                  ? t('workspace.ui.statusCompleted')
                  : t('workspace.ui.statusCancelled'),
          tone: 'neutral',
          timeLabel:
            rStart >= fromMs
              ? formatTime(new Date(rental.starts_at), { locale, timeZone })
              : t('workspace.extra.calendarOverview.ongoingLabel'),
        })
      }
    }

    return { day, entries }
  })

  const visibleSections = isMonthScale
    ? daySections.filter((section) => section.entries.length > 0 || section.day.isToday)
    : daySections

  if (visibleSections.every((section) => section.entries.length === 0)) {
    return (
      <p className="text-ink-subtle px-4 py-8 text-center text-[0.8125rem]">
        {t('workspace.extra.calendarOverview.nothingScheduledInRange')}
      </p>
    )
  }

  return (
    <div className="divide-line divide-y">
      {visibleSections.map(({ day, entries }) => {
        const dayLabel = new Intl.DateTimeFormat(locale, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          timeZone,
        }).format(day.start)

        return (
          <section key={day.isoDate}>
            <div
              className={cn(
                'flex items-center justify-between gap-2 px-4 py-2',
                day.isToday ? 'bg-brand-50/70' : 'bg-surface-muted',
              )}
            >
              <h3
                className={cn(
                  'text-xs font-semibold tracking-wide uppercase',
                  day.isToday ? 'text-brand-800' : 'text-ink-muted',
                )}
              >
                {dayLabel}
              </h3>
              {day.isToday ? (
                <Badge tone="brand">{t('workspace.extra.calendarOverview.today')}</Badge>
              ) : null}
            </div>

            {entries.length === 0 ? (
              <p className="text-ink-subtle px-4 py-2.5 text-xs">
                {t('workspace.extra.calendarOverview.noBookingsDay')}
              </p>
            ) : (
              <ul className="divide-line divide-y">
                {entries.map((entry) => (
                  <li key={`${day.isoDate}-${entry.rental.id}`}>
                    <button
                      type="button"
                      onClick={() => onOpen(entry.rental)}
                      className="hover:bg-surface-muted focus-visible:outline-brand-500 flex w-full items-center gap-3 px-4 py-2.5 text-start transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2"
                    >
                      <span
                        data-numeric=""
                        className={cn(
                          'w-[4.25rem] shrink-0 text-[0.8125rem] font-medium whitespace-nowrap',
                          entry.tone === 'critical' ? 'text-critical-700' : 'text-ink',
                        )}
                      >
                        {entry.timeLabel}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="text-ink block truncate text-[0.8125rem] font-medium">
                          {entry.rental.customer_name}
                        </span>
                        <span className="text-ink-subtle block truncate text-xs">
                          {entry.rental.vehicle_make} {entry.rental.vehicle_model} ·{' '}
                          {entry.rental.vehicle_plate}
                        </span>
                      </span>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <Badge tone={entry.tone}>{entry.badge}</Badge>
                        <span className="identifier text-ink-subtle text-xs whitespace-nowrap">
                          {entry.rental.reference}
                        </span>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )
      })}
    </div>
  )
}
