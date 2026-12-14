import { Skeleton } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import type { ExpenseCategoryBreakdownRow } from '@/types/database'

import { shareOfTotal } from '../money'

export interface CategoryBreakdownProps {
  rows: readonly ExpenseCategoryBreakdownRow[]
  locale: string
  isLoading: boolean
  onSelect: (categoryId: string) => void
  activeCategoryId: string | null
}

/**
 * Where the money went, by category.
 *
 * Grouped by currency first, because a share is only meaningful inside one: a
 * category holding 40% of the euros and 5% of the dirhams has no single
 * percentage, and averaging them would be arithmetic nobody asked for.
 *
 * The bar is a proportion of the largest row rather than of the total, which is
 * what makes the difference between the top few readable at a glance.
 */
export function CategoryBreakdown({
  rows,
  locale,
  isLoading,
  onSelect,
  activeCategoryId,
}: CategoryBreakdownProps) {
  const { t } = useAppTranslation()
  if (isLoading) {
    return (
      <ul className="space-y-2">
        {Array.from({ length: 5 }).map((_, index) => (
          <li key={index} className="flex items-center gap-3">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-2 flex-1" />
            <Skeleton className="h-3 w-16" />
          </li>
        ))}
      </ul>
    )
  }

  if (rows.length === 0) {
    return (
      <p className="text-ink-subtle py-6 text-center text-[0.8125rem]">
        {t('workspace.extra.expensesDeep.noCostsInPeriod')}
      </p>
    )
  }

  const currencies = [...new Set(rows.map((row) => row.currency))]

  return (
    <div className="space-y-5">
      {currencies.map((currency) => {
        const inCurrency = rows
          .filter((row) => row.currency === currency)
          .sort((a, b) => b.total_minor - a.total_minor)
        const total = inCurrency.reduce((sum, row) => sum + row.total_minor, 0)
        const largest = inCurrency[0]?.total_minor ?? 0

        return (
          <section key={currency} className="space-y-2">
            {currencies.length > 1 ? <h3 className="eyebrow">{currency}</h3> : null}

            <ul className="space-y-2.5 sm:space-y-1.5">
              {inCurrency.slice(0, 8).map((row) => {
                const share = shareOfTotal(row.total_minor, total)
                const width = largest > 0 ? (row.total_minor / largest) * 100 : 0
                const isActive = activeCategoryId === row.category_id

                return (
                  <li key={`${row.category_id}-${currency}`}>
                    <button
                      type="button"
                      onClick={() => onSelect(row.category_id)}
                      aria-pressed={isActive}
                      className="group focus-visible:outline-brand-500 flex min-h-11 w-full flex-col justify-center gap-1.5 rounded px-1 py-1.5 text-start focus-visible:outline-2 sm:min-h-0 sm:flex-row sm:items-center sm:gap-3 sm:py-1"
                    >
                      <span className="flex w-full items-center justify-between gap-2 sm:contents">
                        <span className="text-ink min-w-0 flex-1 truncate text-[0.8125rem] sm:w-36 sm:flex-none sm:shrink-0">
                          {row.category_name}
                        </span>

                        <span className="flex shrink-0 items-center gap-2 sm:order-3">
                          <span
                            data-numeric=""
                            className="text-ink text-[0.8125rem] font-medium sm:w-24 sm:text-end sm:font-normal"
                          >
                            {formatMoney(row.total_minor, currency, { locale })}
                          </span>
                          <span data-numeric="" className="text-ink-subtle w-9 text-end text-xs">
                            {share === null ? '' : `${share.toFixed(0)}%`}
                          </span>
                        </span>
                      </span>

                      <span className="bg-surface-inset relative h-2 w-full overflow-hidden rounded-full sm:order-2 sm:h-1.5 sm:flex-1">
                        <span
                          className={
                            isActive
                              ? 'bg-brand-600 absolute inset-y-0 start-0 rounded-full'
                              : 'bg-brand-400 group-hover:bg-brand-500 absolute inset-y-0 start-0 rounded-full transition-colors'
                          }
                          style={{ width: `${Math.max(width, 2)}%` }}
                        />
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>

            {inCurrency.length > 8 ? (
              <p className="text-ink-subtle ps-1 text-xs">
                {t('workspace.extra.expensesDeep.andNMore', { count: inCurrency.length - 8 })}
              </p>
            ) : null}
          </section>
        )
      })}
    </div>
  )
}
