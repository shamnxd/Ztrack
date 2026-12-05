import type { ComponentType } from 'react'

import { Skeleton } from '@/components/ui'
import { cn } from '@/lib/utils/cn'

export interface KpiItem {
  readonly label: string
  readonly value: string
  readonly hint?: string
  readonly icon?: ComponentType<{ className?: string }>
  readonly tone?: 'default' | 'positive' | 'caution' | 'critical' | 'brand'
}

const VALUE_TONE: Record<NonNullable<KpiItem['tone']>, string> = {
  default: 'text-ink',
  positive: 'text-positive-700',
  caution: 'text-caution-700',
  critical: 'text-critical-600',
  brand: 'text-brand-700',
}

export function KpiStrip({ items, isLoading }: { items: readonly KpiItem[]; isLoading: boolean }) {
  if (isLoading) {
    return (
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="border-line bg-surface rounded-lg border px-4 py-3">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="mt-2 h-6 w-24" />
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((item) => {
        const Icon = item.icon
        return (
          <div key={item.label} className="border-line bg-surface rounded-lg border px-4 py-3">
            <div className="text-ink-subtle flex items-center justify-between gap-2 text-[0.75rem]">
              <span>{item.label}</span>
              {Icon ? <Icon className="size-3.5 shrink-0" aria-hidden="true" /> : null}
            </div>
            <p
              className={cn(
                'numeric mt-1 text-lg leading-6 font-semibold',
                VALUE_TONE[item.tone ?? 'default'],
              )}
            >
              {item.value}
            </p>
            {item.hint ? (
              <p className="text-ink-subtle mt-0.5 text-[0.6875rem]">{item.hint}</p>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
