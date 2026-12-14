import { ChevronLeft, ChevronRight, Search, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { Badge, Button, Input, Select } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'
import type { ExpenseAllocation, ExpenseCategoryRecord, ExpenseVendor } from '@/types/database'

import { ALLOCATION_LABELS } from '../allocation'
import { EXPENSE_SORTS, type ExpenseSort, type ExpenseStatusFilter } from '../api'

export interface ExpenseFilters {
  readonly search: string
  readonly sort: ExpenseSort
  readonly categoryId: string
  readonly allocation: ExpenseAllocation | 'any'
  readonly vendorId: string
  readonly currency: string
  readonly status: ExpenseStatusFilter
}

export interface ExpenseToolbarProps {
  filters: ExpenseFilters
  onChange: (patch: Partial<ExpenseFilters>) => void
  onClearAll: () => void
  categories: readonly ExpenseCategoryRecord[]
  vendors: readonly ExpenseVendor[]
  currencies: readonly string[]

  periodLabel: string
  onStepPeriod: (direction: -1 | 1) => void
  onThisMonth: () => void
  isCurrentMonth: boolean
}

export function ExpenseToolbar({
  filters,
  onChange,
  onClearAll,
  categories,
  vendors,
  currencies,
  periodLabel,
  onStepPeriod,
  onThisMonth,
  isCurrentMonth,
}: ExpenseToolbarProps) {
  const { t } = useAppTranslation()
  const allocationOptions = useMemo<{ value: ExpenseAllocation | 'any'; label: string }[]>(
    () => [
      { value: 'any', label: t('workspace.extra.expensesDeep.anythingAllocationOption') },
      { value: 'overhead', label: ALLOCATION_LABELS.overhead },
      { value: 'vehicle', label: ALLOCATION_LABELS.vehicle },
      { value: 'rental', label: ALLOCATION_LABELS.rental },
    ],
    [t],
  )
  const statusOptions = useMemo<{ value: ExpenseStatusFilter; label: string }[]>(
    () => [
      { value: 'recorded', label: t('workspace.extra.expensesDeep.statusRecordedOption') },
      { value: 'voided', label: t('workspace.extra.expensesDeep.statusVoidedOnlyOption') },
      { value: 'all', label: t('workspace.extra.expensesDeep.statusIncludingVoidedOption') },
    ],
    [t],
  )
  const [draft, setDraft] = useState(filters.search)
  const [lastApplied, setLastApplied] = useState(filters.search)
  const [showFilters, setShowFilters] = useState(false)

  // When the parent changes the term itself — "Clear all", or a back navigation
  // restoring an earlier URL — the field follows. Adjusted during render, which
  // is React's documented way to derive state from a changed prop.
  if (filters.search !== lastApplied) {
    setLastApplied(filters.search)
    setDraft(filters.search)
  }

  useEffect(() => {
    if (draft === filters.search) return
    const timer = setTimeout(() => onChange({ search: draft }), 250)
    return () => clearTimeout(timer)
  }, [draft, filters.search, onChange])

  const activeFilterCount =
    (filters.categoryId !== '' ? 1 : 0) +
    (filters.allocation !== 'any' ? 1 : 0) +
    (filters.vendorId !== '' ? 1 : 0) +
    (filters.currency !== '' ? 1 : 0) +
    (filters.status !== 'recorded' ? 1 : 0)

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="border-line-strong bg-surface shadow-raised flex items-center rounded-md border">
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('workspace.extra.expensesDeep.previousMonthAria')}
            className="rounded-e-none"
            onClick={() => onStepPeriod(-1)}
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="border-line-strong text-ink rounded-none border-x px-3 disabled:text-ink-muted disabled:opacity-100"
            onClick={onThisMonth}
            disabled={isCurrentMonth}
          >
            {t('workspace.extra.expensesDeep.thisMonthBtn')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('workspace.extra.expensesDeep.nextMonthAria')}
            className="rounded-s-none"
            onClick={() => onStepPeriod(1)}
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </Button>
        </div>

        <p className="text-ink text-[0.9375rem] font-semibold">{periodLabel}</p>

        <div className="ms-auto flex flex-wrap items-center gap-2">
          <div className="relative w-full min-w-0 flex-1 sm:max-w-sm">
            <Search
              className="text-ink-subtle pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={t('workspace.extra.expensesDeep.searchExpensesPlaceholder')}
              aria-label={t('workspace.extra.expensesDeep.searchCostsAria')}
              className="ps-9"
            />
          </div>

          <Button
            variant={showFilters || activeFilterCount > 0 ? 'secondary' : 'ghost'}
            leadingIcon={<SlidersHorizontal />}
            onClick={() => setShowFilters((open) => !open)}
            aria-expanded={showFilters}
            aria-controls="expense-filters"
          >
            {t('workspace.extra.expensesDeep.filtersBtn')}
            {activeFilterCount > 0 ? (
              <Badge tone="brand" className="ms-1">
                {activeFilterCount}
              </Badge>
            ) : null}
          </Button>

          <div className="w-full sm:w-52">
            <Select
              aria-label={t('workspace.extra.expensesDeep.sortCostsAria')}
              value={filters.sort}
              onChange={(event) => onChange({ sort: event.target.value as ExpenseSort })}
              options={Object.entries(EXPENSE_SORTS).map(([value, config]) => ({
                value,
                label: config.label,
              }))}
            />
          </div>
        </div>
      </div>

      {showFilters ? (
        <div
          id="expense-filters"
          className="border-line bg-surface grid gap-4 rounded-lg border p-4 sm:grid-cols-2 lg:grid-cols-5"
        >
          <label className="space-y-1.5">
            <span className="text-ink block text-[0.8125rem] font-medium">
              {t('workspace.extra.expensesDeep.categoryLabel')}
            </span>
            <Select
              aria-label={t('workspace.extra.expensesDeep.filterByCategoryAria')}
              value={filters.categoryId}
              onChange={(event) => onChange({ categoryId: event.target.value })}
              options={[
                { value: '', label: t('workspace.extra.expensesDeep.everyCategoryOption') },
                ...categories.map((category) => ({ value: category.id, label: category.name })),
              ]}
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-ink block text-[0.8125rem] font-medium">
              {t('workspace.extra.expensesDeep.belongsToLabel')}
            </span>
            <Select
              aria-label={t('workspace.extra.expensesDeep.filterByAllocationAria')}
              value={filters.allocation}
              onChange={(event) =>
                onChange({ allocation: event.target.value as ExpenseAllocation | 'any' })
              }
              options={allocationOptions}
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-ink block text-[0.8125rem] font-medium">
              {t('workspace.extra.expensesDeep.supplierLabel')}
            </span>
            <Select
              aria-label={t('workspace.extra.expensesDeep.filterBySupplierAria')}
              value={filters.vendorId}
              onChange={(event) => onChange({ vendorId: event.target.value })}
              options={[
                { value: '', label: t('workspace.extra.expensesDeep.everySupplierOption') },
                ...vendors.map((vendor) => ({ value: vendor.id, label: vendor.name })),
              ]}
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-ink block text-[0.8125rem] font-medium">
              {t('workspace.extra.expensesDeep.currencyLabel')}
            </span>
            <Select
              aria-label={t('workspace.extra.expensesDeep.filterByCurrencyAria')}
              value={filters.currency}
              onChange={(event) => onChange({ currency: event.target.value })}
              options={[
                { value: '', label: t('workspace.extra.expensesDeep.everyCurrencyOption') },
                ...currencies.map((currency) => ({ value: currency, label: currency })),
              ]}
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-ink block text-[0.8125rem] font-medium">
              {t('workspace.extra.expensesDeep.statusLabel')}
            </span>
            <Select
              aria-label={t('workspace.extra.expensesDeep.filterByStatusAria')}
              value={filters.status}
              onChange={(event) => onChange({ status: event.target.value as ExpenseStatusFilter })}
              options={statusOptions}
            />
          </label>

          {activeFilterCount > 0 ? (
            <div className="flex justify-end sm:col-span-2 lg:col-span-5">
              <Button variant="ghost" size="sm" leadingIcon={<X />} onClick={onClearAll}>
                {t('workspace.extra.expensesDeep.clearAllFiltersBtn')}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
