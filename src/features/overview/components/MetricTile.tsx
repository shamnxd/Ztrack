import type { ComponentType, ReactNode } from 'react'

import { Skeleton } from '@/components/ui'
import { useThemeStyle } from '@/lib/theme/theme'
import { cn } from '@/lib/utils/cn'

export interface MetricTileProps {
  label: string
  /** Pre-formatted for display — formatting is a currency and locale decision, not this component's. */
  value: ReactNode
  /** One short line of context: what the figure covers, or what it excludes. */
  caption?: ReactNode
  /** Optional icon + hue rendered by visual themes such as Chroma iOS, Volt Carbon, and Warm Terracotta. */
  icon?: ComponentType<{ className?: string; strokeWidth?: number }>
  iconColor?: string
  /** Highlights the hero KPI card on themes that elevate the primary figure (such as Volt Carbon). */
  isHero?: boolean
  isLoading?: boolean
  emphasis?: 'default' | 'strong'
  className?: string
}

/**
 * A single figure.
 *
 * No sparkline, no percentage-change chip. A change indicator needs a prior
 * period to compare against, and inventing one — or showing "+0%" against no
 * history — is worse than showing the number plainly.
 */
export function MetricTile({
  label,
  value,
  caption,
  icon: Icon,
  iconColor,
  isHero = false,
  isLoading = false,
  emphasis = 'default',
  className,
}: MetricTileProps) {
  const themeStyle = useThemeStyle()
  const isVoltHero = themeStyle === 'volt' && isHero

  return (
    <div
      className={cn(
        'min-w-0 rounded-lg border px-3.5 py-2.5 shadow-raised transition-colors sm:px-4',
        isVoltHero
          ? 'bg-brand-600 border-brand-600 text-ink-on-brand'
          : 'bg-surface border-line text-ink',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {Icon && themeStyle === 'vivid' ? (
            <span
              aria-hidden="true"
              className="flex size-6 shrink-0 items-center justify-center rounded-lg text-white shadow-xs"
              style={{ backgroundColor: iconColor ?? 'var(--color-brand-600)' }}
            >
              <Icon className="size-3.5" aria-hidden="true" />
            </span>
          ) : null}

          <p className={cn('eyebrow leading-4', isVoltHero && '!text-ink-on-brand/75')}>{label}</p>
        </div>

        {Icon && themeStyle === 'mono' ? (
          <Icon
            className="text-ink-subtle size-3.5 shrink-0"
            strokeWidth={1.6}
            aria-hidden="true"
          />
        ) : null}

        {Icon && themeStyle === 'volt' ? (
          <span
            aria-hidden="true"
            className={cn(
              'flex size-6 shrink-0 items-center justify-center rounded-full border',
              isVoltHero
                ? 'border-black/15 bg-black/10 text-ink-on-brand'
                : 'border-line bg-surface-inset text-ink-muted',
            )}
          >
            <Icon className="size-3.5" aria-hidden="true" />
          </span>
        ) : null}
      </div>

      {isLoading ? (
        <Skeleton className="mt-2 h-7 w-24" />
      ) : (
        <p
          data-numeric=""
          className={cn(
            'mt-1.5 leading-7 font-semibold tracking-tight break-words',
            emphasis === 'strong'
              ? 'text-[1.25rem] sm:text-[1.5rem]'
              : 'text-[1.125rem] sm:text-[1.25rem]',
            isVoltHero ? 'text-ink-on-brand' : 'text-ink',
          )}
        >
          {value}
        </p>
      )}

      {caption ? (
        <p
          className={cn(
            'mt-1 text-[0.75rem] leading-4',
            isVoltHero ? 'text-ink-on-brand/80' : 'text-ink-subtle',
          )}
        >
          {caption}
        </p>
      ) : null}
    </div>
  )
}
