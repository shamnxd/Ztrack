import type { ComponentType } from 'react'

import { Skeleton } from '@/components/ui/Skeleton'
import { useThemeStyle } from '@/lib/theme/theme'
import { cn } from '@/lib/utils/cn'

export type KpiTone = 'default' | 'brand' | 'info' | 'positive' | 'caution' | 'critical'

export interface SegmentedKpiItem {
  readonly key?: string
  readonly label: string
  readonly value: string | number | null
  readonly hint?: string
  readonly icon?: ComponentType<{ className?: string; strokeWidth?: number }>
  readonly tone?: KpiTone
  /** Optional Vivid theme icon tile hue; falls back to tone colour when omitted. */
  readonly iconColor?: string
  /** Optional click handler; turns this segment into a filter toggle button. */
  readonly onClick?: () => void
  readonly active?: boolean
}

export interface SegmentedKpiStripProps {
  readonly items: readonly SegmentedKpiItem[]
  readonly isLoading?: boolean
  readonly className?: string
}

const ICON_TONE: Record<KpiTone, string> = {
  default: 'text-ink-muted',
  brand: 'text-brand-600',
  info: 'text-info-600',
  positive: 'text-positive-600',
  caution: 'text-caution-600',
  critical: 'text-critical-600',
}

const VALUE_TONE: Record<KpiTone, string> = {
  default: 'text-ink',
  brand: 'text-brand-700',
  info: 'text-info-700',
  positive: 'text-positive-700',
  caution: 'text-caution-700',
  critical: 'text-critical-700',
}

const VIVID_TILE_COLOR: Record<KpiTone, string> = {
  default: '#64748b',
  brand: '#0066ff',
  info: '#2563eb',
  positive: '#16a34a',
  caution: '#f59e0b',
  critical: '#ef4444',
}

function gridColumnsClass(count: number): string {
  if (count <= 2) return 'grid-cols-2'
  if (count === 3) return 'grid-cols-2 sm:grid-cols-3'
  if (count === 5) return 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
  if (count >= 6) return 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6'
  return 'grid-cols-2 lg:grid-cols-4'
}

/**
 * Unified horizontal KPI strip shared across operational and directory pages.
 *
 * Renders one cohesive segmented bar with subtle 1px hairline dividers between
 * metrics, adapting icon framing and active highlight semantics automatically to
 * whichever workspace theme (`Ztrack`, `Chroma iOS`, `Volt Carbon`, `Edgelabs`)
 * is active.
 */
export function SegmentedKpiStrip({ items, isLoading = false, className }: SegmentedKpiStripProps) {
  const themeStyle = useThemeStyle()

  return (
    <div
      className={cn(
        'bg-[var(--color-line)] shadow-raised grid gap-px overflow-hidden rounded-lg border',
        themeStyle === 'mono' ? 'border-line-strong' : 'border-line',
        gridColumnsClass(items.length),
        className,
      )}
    >
      {items.map((item) => {
        const tone = item.tone ?? 'default'
        const Icon = item.icon
        const isButton = typeof item.onClick === 'function'
        const isActive = Boolean(item.active)
        const isVoltActive = themeStyle === 'volt' && isActive
        const spanLastOdd =
          items.length === 3 || items.length === 5 ? 'last:col-span-2 sm:last:col-span-1' : ''

        const iconNode = Icon ? (
          themeStyle === 'vivid' ? (
            <span
              aria-hidden="true"
              className="flex size-7 shrink-0 items-center justify-center rounded-lg text-white shadow-xs"
              style={{ backgroundColor: item.iconColor ?? VIVID_TILE_COLOR[tone] }}
            >
              <Icon className="size-3.5" aria-hidden="true" />
            </span>
          ) : themeStyle === 'volt' ? (
            <span
              aria-hidden="true"
              className={cn(
                'flex size-7 shrink-0 items-center justify-center rounded-full border transition-colors',
                isVoltActive
                  ? 'border-black/15 bg-black/10 text-ink-on-brand'
                  : cn('border-line bg-surface-inset', ICON_TONE[tone]),
              )}
            >
              <Icon className="size-3.5" aria-hidden="true" />
            </span>
          ) : themeStyle === 'mono' ? (
            <Icon
              className={cn('size-4 shrink-0', isActive ? 'text-brand-700' : 'text-ink-subtle')}
              strokeWidth={1.6}
              aria-hidden="true"
            />
          ) : (
            <Icon className={cn('size-4 shrink-0', ICON_TONE[tone])} aria-hidden="true" />
          )
        ) : null

        const body = (
          <>
            {iconNode}
            <span className="min-w-0 flex-1">
              {isLoading ? (
                <Skeleton className="my-0.5 h-5 w-10" />
              ) : (
                <span
                  data-numeric=""
                  className={cn(
                    'block text-[1rem] leading-6 font-semibold break-words sm:text-[1.125rem]',
                    isVoltActive
                      ? 'text-ink-on-brand'
                      : tone === 'critical' || tone === 'caution' || tone === 'positive'
                        ? VALUE_TONE[tone]
                        : 'text-ink',
                  )}
                >
                  {item.value ?? '—'}
                </span>
              )}
              <span
                className={cn(
                  'block text-xs leading-4',
                  isVoltActive ? 'text-ink-on-brand/85' : 'text-ink-muted',
                )}
              >
                {item.label}
              </span>
              {item.hint ? (
                <span
                  className={cn(
                    'mt-0.5 block text-xs leading-4',
                    isVoltActive ? 'text-ink-on-brand/80' : 'text-ink-subtle',
                  )}
                >
                  {item.hint}
                </span>
              ) : null}
            </span>
          </>
        )

        const segmentClass = cn(
          'flex min-w-0 items-center gap-2.5 px-3 py-2 text-start transition-colors sm:gap-3 sm:px-4 sm:py-2.5',
          spanLastOdd,
          isVoltActive
            ? 'bg-brand-600 text-ink-on-brand'
            : isActive
              ? 'bg-brand-50/70'
              : 'bg-surface',
          isButton && !isVoltActive && (isActive ? 'hover:bg-brand-50' : 'hover:bg-surface-muted'),
          isButton &&
            'focus-visible:outline-brand-500 focus-visible:outline-2 focus-visible:-outline-offset-2',
        )

        if (isButton) {
          return (
            <button
              key={item.key ?? item.label}
              type="button"
              onClick={item.onClick}
              aria-pressed={isActive}
              title={item.hint}
              className={segmentClass}
            >
              {body}
            </button>
          )
        }

        return (
          <div key={item.key ?? item.label} title={item.hint} className={segmentClass}>
            {body}
          </div>
        )
      })}
    </div>
  )
}
