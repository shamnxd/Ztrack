import { CalendarRange } from 'lucide-react'
import { useMemo, useState } from 'react'

import { EmptyState, Skeleton } from '@/components/ui'
import {
  formatDate,
  formatMonth,
  parseIsoDate,
  useDateTimeFormatPreferences,
} from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { useElementWidth } from '@/lib/utils/useElementWidth'
import type { ReportUtilisationRow } from '@/types/database'

import { formatBps, formatDays } from '../domain'
import type { ReportGranularity } from '../period'

/**
 * Occupancy over time, as a proportion.
 *
 * One series, so the axis is a percentage and reads without a legend. The bars
 * are days-on-hire scaled by days-available in the same bucket, which is what
 * makes a month where two cars were sold comparable with the month before it —
 * an absolute day count would fall and look like a downturn.
 *
 * The figures are repeated in a hidden table, because a proportion nobody can
 * read out loud is not information.
 */

const HEIGHT = 180
const PADDING = { top: 12, right: 8, bottom: 26, left: 44 }
const MOBILE_LEFT_PADDING = 40
const CORNER_RADIUS = 3

function barPath(x: number, y: number, width: number, height: number): string {
  if (height <= 0) return ''
  const radius = Math.min(CORNER_RADIUS, width / 2, height)
  return [
    `M ${x} ${y + height}`,
    `L ${x} ${y + radius}`,
    `Q ${x} ${y} ${x + radius} ${y}`,
    `L ${x + width - radius} ${y}`,
    `Q ${x + width} ${y} ${x + width} ${y + radius}`,
    `L ${x + width} ${y + height}`,
    'Z',
  ].join(' ')
}

export interface UtilisationChartProps {
  series: readonly ReportUtilisationRow[]
  locale: string
  timeZone: string
  granularity: ReportGranularity
  isLoading?: boolean
}

export function UtilisationChart({
  series,
  locale,
  timeZone,
  granularity,
  isLoading = false,
}: UtilisationChartProps) {
  const { t } = useAppTranslation()
  const { dateFormat } = useDateTimeFormatPreferences()
  const { ref: containerRef, width } = useElementWidth()
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null)

  const isNarrowDaily = width > 0 && width < 440 && granularity === 'day' && series.length > 14

  const buckets = useMemo(() => {
    const raw = series.map((row) => {
      const date = parseIsoDate(row.bucket_start, timeZone) ?? new Date(row.bucket_start)
      return {
        date,
        bps: row.utilisation_bps,
        rented: Number(row.vehicle_days_rented),
        available: Number(row.vehicle_days_available),
        hires: Number(row.hires_started),
        fullLabel:
          granularity === 'month'
            ? formatMonth(date, { locale, timeZone })
            : formatDate(date, { locale, timeZone, dateFormat }),
        axisLabel:
          granularity === 'month'
            ? new Intl.DateTimeFormat(locale, { month: 'short', timeZone }).format(date)
            : new Intl.DateTimeFormat(locale, { day: 'numeric', timeZone }).format(date),
      }
    })

    if (!isNarrowDaily) return raw

    const weekly: typeof raw = []
    for (let i = 0; i < raw.length; i += 7) {
      const chunk = raw.slice(i, i + 7)
      const first = chunk[0]
      const last = chunk[chunk.length - 1]
      if (!first || !last) continue
      const rented = chunk.reduce((sum, item) => sum + item.rented, 0)
      const available = chunk.reduce((sum, item) => sum + item.available, 0)
      const hires = chunk.reduce((sum, item) => sum + item.hires, 0)
      const shortDay = (d: Date) =>
        new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone }).format(d)
      weekly.push({
        date: first.date,
        bps: available > 0 ? Math.min(10_000, Math.round((rented / available) * 10_000)) : null,
        rented,
        available,
        hires,
        fullLabel:
          chunk.length > 1 ? `${shortDay(first.date)} – ${shortDay(last.date)}` : first.fullLabel,
        axisLabel: shortDay(first.date),
      })
    }
    return weekly
  }, [series, granularity, isNarrowDaily, locale, timeZone, dateFormat])

  if (isLoading) {
    return (
      <div className="p-5">
        <Skeleton className="h-[180px] w-full" />
      </div>
    )
  }

  if (buckets.length === 0 || buckets.every((bucket) => bucket.available === 0)) {
    return (
      <EmptyState
        icon={CalendarRange}
        size="sm"
        title={t('workspace.extra.reportsDeep.noFleetTimeTitle')}
        description={t('workspace.extra.reportsDeep.noFleetTimeDesc')}
      />
    )
  }

  const leftPadding = width > 0 && width < 440 ? MOBILE_LEFT_PADDING : PADDING.left
  const innerWidth = Math.max(0, width - leftPadding - PADDING.right)
  const innerHeight = HEIGHT - PADDING.top - PADDING.bottom
  const bucketWidth = innerWidth / buckets.length
  const barWidth = Math.max(2, bucketWidth * 0.62)

  const scaleY = (bps: number) => (bps / 10_000) * innerHeight
  const labelStride = Math.max(
    1,
    Math.ceil(buckets.length / Math.max(1, Math.floor(innerWidth / 48))),
  )
  const hovered = hoveredIndex === null ? null : buckets[hoveredIndex]

  return (
    <div className="min-w-0 p-3.5 sm:p-5">
      <div ref={containerRef} className="relative">
        {width > 0 ? (
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            aria-label={t('workspace.extra.reportsDeep.fleetUtilisationAria', { granularity })}
            onMouseLeave={() => setHoveredIndex(null)}
          >
            {[0, 2500, 5000, 7500, 10000].map((tick) => {
              const y = PADDING.top + innerHeight - scaleY(tick)
              return (
                <g key={tick}>
                  <line
                    x1={leftPadding}
                    x2={leftPadding + innerWidth}
                    y1={y}
                    y2={y}
                    stroke="var(--color-chart-grid)"
                    strokeWidth={1}
                  />
                  <text
                    x={leftPadding - 8}
                    y={y}
                    textAnchor="end"
                    dominantBaseline="middle"
                    className="fill-[var(--color-ink-subtle)] text-xs tabular-nums"
                  >
                    {tick / 100}%
                  </text>
                </g>
              )
            })}

            {buckets.map((bucket, index) => {
              const height = scaleY(bucket.bps ?? 0)
              const x = leftPadding + index * bucketWidth + (bucketWidth - barWidth) / 2
              const baseline = PADDING.top + innerHeight

              return (
                <g key={bucket.date.toISOString()}>
                  {hoveredIndex === index ? (
                    <rect
                      x={leftPadding + index * bucketWidth}
                      y={PADDING.top}
                      width={bucketWidth}
                      height={innerHeight}
                      fill="var(--color-surface-inset)"
                    />
                  ) : null}

                  <path
                    d={barPath(x, baseline - height, barWidth, height)}
                    fill="var(--color-chart-revenue)"
                  />

                  {index % labelStride === 0 ? (
                    <text
                      x={leftPadding + index * bucketWidth + bucketWidth / 2}
                      y={HEIGHT - 8}
                      textAnchor="middle"
                      className="fill-[var(--color-ink-subtle)] text-xs"
                    >
                      {bucket.axisLabel}
                    </text>
                  ) : null}

                  <rect
                    x={leftPadding + index * bucketWidth}
                    y={PADDING.top}
                    width={bucketWidth}
                    height={innerHeight}
                    fill="transparent"
                    onMouseEnter={() => setHoveredIndex(index)}
                    onClick={() => setHoveredIndex((prev) => (prev === index ? null : index))}
                  />
                </g>
              )
            })}

            <line
              x1={leftPadding}
              x2={leftPadding + innerWidth}
              y1={PADDING.top + innerHeight}
              y2={PADDING.top + innerHeight}
              stroke="var(--color-line-strong)"
              strokeWidth={1}
            />
          </svg>
        ) : (
          <div style={{ height: HEIGHT }} />
        )}

        {hovered && hoveredIndex !== null ? (
          <div
            role="status"
            className="bg-surface border-line pointer-events-none absolute top-2 z-10 w-48 rounded-md border p-2.5 shadow-overlay"
            style={{
              left: Math.min(
                Math.max(leftPadding + hoveredIndex * bucketWidth + bucketWidth / 2 - 96, 0),
                Math.max(width - 192, 0),
              ),
            }}
          >
            <p className="text-ink text-[0.75rem] font-semibold">{hovered.fullLabel}</p>
            <p data-numeric="" className="text-ink mt-1 text-[0.8125rem] font-medium">
              {formatBps(hovered.bps, locale)}
            </p>
            <p className="text-ink-muted text-[0.75rem]">
              {t('workspace.extra.reportsDeep.vehicleDaysProgress', {
                rented: formatDays(hovered.rented, locale),
                available: formatDays(hovered.available, locale),
              })}
            </p>
          </div>
        ) : null}
      </div>

      {/*
        Wrapped rather than classed directly.
        `sr-only` sets `width: 1px; overflow: hidden`, which a block honours and a
        table does not: CSS table layout treats a specified width as a minimum
        and grows to fit its content, so a visually-hidden table is a full-width
        element clipped by nothing. On a 390px screen it pushed the whole page
        sideways by sixty pixels. The wrapper is a block, so it clips.
      */}
      <div className="sr-only">
        <table>
          <caption>{t('workspace.extra.reportsDeep.fleetUtilisationTableCaption')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('workspace.extra.reportsDeep.periodLabel')}</th>
              <th scope="col">{t('workspace.extra.reportsDeep.utilisationColHeader')}</th>
              <th scope="col">{t('workspace.extra.reportsDeep.daysOnHireColHeader')}</th>
              <th scope="col">{t('workspace.extra.reportsDeep.daysAvailableColHeader')}</th>
            </tr>
          </thead>
          <tbody>
            {buckets.map((bucket) => (
              <tr key={bucket.date.toISOString()}>
                <th scope="row">{bucket.fullLabel}</th>
                <td>{formatBps(bucket.bps, locale)}</td>
                <td>{formatDays(bucket.rented, locale)}</td>
                <td>{formatDays(bucket.available, locale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
