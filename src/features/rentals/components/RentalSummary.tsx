import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Wallet } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

import { type KpiTone, SegmentedKpiStrip } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'

import type { RentalSummary as RentalSummaryData } from '../api'

export interface RentalSummaryProps {
  summary: RentalSummaryData | undefined
  isLoading: boolean
  active: 'collecting' | 'returning' | 'overdue' | 'outstanding' | null
  onSelect: (tile: 'collecting' | 'returning' | 'overdue' | 'outstanding') => void
  onClear: () => void
}

interface Tile {
  readonly key: 'collecting' | 'returning' | 'overdue' | 'outstanding'
  readonly label: string
  readonly icon: LucideIcon
  readonly tone: KpiTone
}

const TILES: readonly Tile[] = [
  { key: 'collecting', label: 'Collecting today', icon: ArrowUpRight, tone: 'info' },
  { key: 'returning', label: 'Due back today', icon: ArrowDownLeft, tone: 'brand' },
  { key: 'overdue', label: 'Past return time', icon: AlertTriangle, tone: 'critical' },
  { key: 'outstanding', label: 'Money owed', icon: Wallet, tone: 'caution' },
]

/**
 * The desk's day, in four numbers that are also filters.
 *
 * "Today" is the agency's day in its own time zone, resolved by the page — a
 * desk in Casablanca closing at 19:00 does not want the browser's idea of
 * midnight deciding which returns are today's.
 */
export function RentalSummary({
  summary,
  isLoading,
  active,
  onSelect,
  onClear,
}: RentalSummaryProps) {
  const { t } = useAppTranslation()
  const labelForKey: Record<Tile['key'], string> = {
    collecting: t('workspace.extra.rentalOps.collectingToday'),
    returning: t('workspace.extra.rentalOps.dueBackToday'),
    overdue: t('workspace.extra.rentalOps.pastReturnTimeLabel'),
    outstanding: t('workspace.extra.rentalOps.moneyOwedLabel'),
  }
  return (
    <SegmentedKpiStrip
      isLoading={isLoading}
      items={TILES.map((tile) => {
        const value =
          summary?.[
            tile.key === 'collecting'
              ? 'collectingToday'
              : tile.key === 'returning'
                ? 'returningToday'
                : tile.key === 'overdue'
                  ? 'overdue'
                  : 'outstanding'
          ] ?? 0
        const isActive = active === tile.key
        const tone: KpiTone =
          (tile.key === 'overdue' || tile.key === 'outstanding') && value === 0
            ? 'default'
            : tile.tone

        return {
          key: tile.key,
          label: labelForKey[tile.key],
          value,
          icon: tile.icon,
          tone,
          active: isActive,
          onClick: () => (isActive ? onClear() : onSelect(tile.key)),
        }
      })}
    />
  )
}
