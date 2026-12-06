import type { ComponentType } from 'react'

import { type KpiTone, SegmentedKpiStrip } from '@/components/ui'

export interface KpiItem {
  readonly label: string
  readonly value: string
  readonly hint?: string
  readonly icon?: ComponentType<{ className?: string; strokeWidth?: number }>
  readonly tone?: KpiTone
  readonly onClick?: () => void
  readonly active?: boolean
}

export function KpiStrip({ items, isLoading }: { items: readonly KpiItem[]; isLoading: boolean }) {
  return <SegmentedKpiStrip items={items} isLoading={isLoading} />
}
