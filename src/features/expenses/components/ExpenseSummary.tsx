import { Building2, CarFront, Coins, FileSignature } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

import { Alert, type KpiTone, SegmentedKpiStrip } from '@/components/ui'
import { formatMoney } from '@/lib/money/money'
import type { ExpenseAllocation, ExpenseSummaryRow } from '@/types/database'

import { presentCurrencies, shareOfTotal } from '../money'

export interface ExpenseSummaryStripProps {
  rows: readonly ExpenseSummaryRow[]
  locale: string
  isLoading: boolean
  active: ExpenseAllocation | null
  onSelect: (allocation: ExpenseAllocation) => void
  onClear: () => void
}

const TILES: ReadonlyArray<{
  readonly key: ExpenseAllocation
  readonly label: string
  readonly icon: LucideIcon
  readonly tone: KpiTone
  readonly field: keyof Pick<ExpenseSummaryRow, 'overhead_minor' | 'vehicle_minor' | 'rental_minor'>
}> = [
  {
    key: 'overhead',
    label: 'Agency overhead',
    icon: Building2,
    tone: 'default',
    field: 'overhead_minor',
  },
  {
    key: 'vehicle',
    label: 'Vehicle costs',
    icon: CarFront,
    tone: 'info',
    field: 'vehicle_minor',
  },
  {
    key: 'rental',
    label: 'Rental costs',
    icon: FileSignature,
    tone: 'caution',
    field: 'rental_minor',
  },
]

/**
 * What the period cost, split by who owns it.
 *
 * When the agency spent in one currency this is four figures. When it spent in
 * several it is a breakdown, because adding them would require an exchange rate
 * this product does not have and will not invent. The interface says so rather
 * than quietly showing the largest currency and hoping.
 */
export function ExpenseSummaryStrip({
  rows,
  locale,
  isLoading,
  active,
  onSelect,
  onClear,
}: ExpenseSummaryStripProps) {
  const presentation = presentCurrencies(rows)
  const money = (minor: number, currency: string) => formatMoney(minor, currency, { locale })

  if (isLoading) {
    return (
      <SegmentedKpiStrip
        isLoading
        items={[
          { label: 'Total spent', value: null, icon: Coins, tone: 'brand' },
          ...TILES.map((t) => ({ label: t.label, value: null, icon: t.icon, tone: t.tone })),
        ]}
      />
    )
  }

  /*
   * Nothing to summarise, so nothing is shown. The list below already says the
   * period is empty, and a bordered box repeating it made an empty month read
   * as two failures instead of one plain fact.
   */
  if (presentation.rows.length === 0) return null

  if (presentation.isMixed) {
    return (
      <div className="space-y-2">
        <Alert tone="info" title="Spending in more than one currency">
          These costs are not added together — this product holds no exchange rate, and a combined
          figure would be a guess. Each currency is shown on its own.
        </Alert>

        <div className="border-line bg-surface divide-line divide-y rounded-lg border">
          {presentation.rows.map((row) => (
            <div
              key={row.currency}
              className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3"
            >
              <span className="text-ink w-14 shrink-0 text-[0.8125rem] font-semibold">
                {row.currency}
              </span>
              <span data-numeric="" className="text-ink text-[1.0625rem] font-semibold">
                {money(row.total_minor, row.currency)}
              </span>
              <span className="text-ink-subtle text-[0.75rem]">
                {TILES.map(
                  (tile) => `${tile.label.toLowerCase()} ${money(row[tile.field], row.currency)}`,
                ).join(' · ')}
              </span>
            </div>
          ))}
        </div>
      </div>
    )
  }

  const only = presentation.headline!

  return (
    <SegmentedKpiStrip
      items={[
        {
          key: 'total',
          label: `Total spent · ${only.expense_count} ${only.expense_count === 1 ? 'cost' : 'costs'}`,
          value: money(only.total_minor, only.currency),
          icon: Coins,
          tone: 'brand',
        },
        ...TILES.map((tile) => {
          const value = only[tile.field]
          const share = shareOfTotal(value, only.total_minor)
          const isActive = active === tile.key

          return {
            key: tile.key,
            label: `${tile.label}${share !== null ? ` · ${share.toFixed(0)}%` : ''}`,
            value: money(value, only.currency),
            icon: tile.icon,
            tone: tile.tone,
            active: isActive,
            onClick: () => (isActive ? onClear() : onSelect(tile.key)),
          }
        }),
      ]}
    />
  )
}
