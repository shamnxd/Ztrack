import { Search, SlidersHorizontal, X } from 'lucide-react'
import { useId, useState } from 'react'

import { Badge, Button, Input, Select } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { cn } from '@/lib/utils/cn'
import type { FinancingAgreementType, Lender } from '@/types/database'

import { AGREEMENT_SORTS, type AgreementSort, type AgreementStatusFilter } from '../api'
import { AGREEMENT_TYPES, AGREEMENT_TYPE_LABELS } from '../domain'

export interface FinancingFilters {
  search: string
  status: AgreementStatusFilter
  lenderId: string
  agreementType: FinancingAgreementType | 'any'
  dueState: 'any' | 'overdue' | 'due_soon'
  currency: string
  sort: AgreementSort
}

export interface FinancingToolbarProps {
  filters: FinancingFilters
  onChange: (patch: Partial<FinancingFilters>) => void
  onClearAll: () => void
  lenders: readonly Lender[]
  currencies: readonly string[]
}

/**
 * Search first, the rest behind a disclosure.
 *
 * Six selects across the top of a workspace is a form, not a toolbar. The one
 * control anybody uses on most visits is the search box; everything else is one
 * press away and stays open once opened.
 */
export function FinancingToolbar({
  filters,
  onChange,
  onClearAll,
  lenders,
  currencies,
}: FinancingToolbarProps) {
  const { t } = useAppTranslation()
  const searchId = useId()
  const [showFilters, setShowFilters] = useState(false)

  const activeCount =
    (filters.status === 'live' ? 0 : 1) +
    (filters.lenderId === '' ? 0 : 1) +
    (filters.agreementType === 'any' ? 0 : 1) +
    (filters.dueState === 'any' ? 0 : 1) +
    (filters.currency === '' ? 0 : 1)

  return (
    <div className="border-line bg-surface rounded-lg border">
      <div className="flex flex-wrap items-center gap-2 p-4">
        <div className="relative min-w-0 flex-1 sm:max-w-sm">
          <Search
            className="text-ink-subtle pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2"
            aria-hidden="true"
          />
          <Input
            id={searchId}
            aria-label={t('workspace.extra.opsFinancingDeep.searchFinancingAria')}
            className="ps-9"
            placeholder={t('workspace.extra.opsFinancingDeep.searchFinancingPlaceholder')}
            value={filters.search}
            onChange={(event) => onChange({ search: event.target.value })}
          />
        </div>

        <Button
          variant={showFilters || activeCount > 0 ? 'secondary' : 'ghost'}
          leadingIcon={<SlidersHorizontal />}
          onClick={() => setShowFilters((open) => !open)}
          aria-expanded={showFilters}
        >
          {t('workspace.extra.opsFinancingDeep.filtersBtn')}
          {activeCount > 0 ? (
            <Badge tone="brand" className="ms-1">
              {activeCount}
            </Badge>
          ) : null}
        </Button>

        <div className="w-full sm:w-52">
          <Select
            aria-label={t('workspace.extra.opsFinancingDeep.sortAria')}
            value={filters.sort}
            onChange={(event) => onChange({ sort: event.target.value as AgreementSort })}
            options={Object.entries(AGREEMENT_SORTS).map(([value, option]) => ({
              value,
              label: option.label,
            }))}
          />
        </div>
      </div>

      <div className={cn('border-line border-t p-4', showFilters ? 'block' : 'hidden')}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <label className="space-y-1.5">
            <span className="text-ink block text-[0.8125rem] font-medium">
              {t('workspace.extra.opsFinancingDeep.statusLabel')}
            </span>
            <Select
              value={filters.status}
              onChange={(event) =>
                onChange({ status: event.target.value as AgreementStatusFilter })
              }
              options={[
                {
                  value: 'live',
                  label: t('workspace.extra.opsFinancingDeep.statusDraftAndActive'),
                },
                { value: 'active', label: t('workspace.extra.opsFinancingDeep.statusActiveOnly') },
                { value: 'draft', label: t('workspace.extra.opsFinancingDeep.statusDraftsOnly') },
                { value: 'paid_off', label: t('workspace.extra.opsFinancingDeep.statusPaidOff') },
                { value: 'closed', label: t('workspace.extra.opsFinancingDeep.statusClosed') },
                {
                  value: 'cancelled',
                  label: t('workspace.extra.opsFinancingDeep.statusCancelled'),
                },
                { value: 'all', label: t('workspace.extra.opsFinancingDeep.statusEverything') },
              ]}
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-ink block text-[0.8125rem] font-medium">
              {t('workspace.extra.opsFinancingDeep.lenderLabel')}
            </span>
            <Select
              value={filters.lenderId}
              onChange={(event) => onChange({ lenderId: event.target.value })}
              options={[
                { value: '', label: t('workspace.extra.opsFinancingDeep.anyLenderOption') },
                ...lenders.map((lender) => ({ value: lender.id, label: lender.name })),
              ]}
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-ink block text-[0.8125rem] font-medium">
              {t('workspace.extra.opsFinancingDeep.typeLabel')}
            </span>
            <Select
              value={filters.agreementType}
              onChange={(event) =>
                onChange({ agreementType: event.target.value as FinancingAgreementType | 'any' })
              }
              options={[
                { value: 'any', label: t('workspace.extra.opsFinancingDeep.anyTypeOption') },
                ...AGREEMENT_TYPES.map((type) => ({
                  value: type,
                  label: AGREEMENT_TYPE_LABELS[type],
                })),
              ]}
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-ink block text-[0.8125rem] font-medium">
              {t('workspace.extra.opsFinancingDeep.paymentsFilterLabel')}
            </span>
            <Select
              value={filters.dueState}
              onChange={(event) =>
                onChange({ dueState: event.target.value as FinancingFilters['dueState'] })
              }
              options={[
                { value: 'any', label: t('workspace.extra.opsFinancingDeep.anyOption') },
                { value: 'overdue', label: t('workspace.extra.opsFinancingDeep.overdueOption') },
                {
                  value: 'due_soon',
                  label: t('workspace.extra.opsFinancingDeep.dueWithin30DaysOption'),
                },
              ]}
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-ink block text-[0.8125rem] font-medium">
              {t('workspace.extra.opsFinancingDeep.currencyLabel')}
            </span>
            <Select
              value={filters.currency}
              onChange={(event) => onChange({ currency: event.target.value })}
              options={[
                { value: '', label: t('workspace.extra.opsFinancingDeep.anyCurrencyOption') },
                ...currencies.map((currency) => ({ value: currency, label: currency })),
              ]}
            />
          </label>
        </div>

        {activeCount > 0 ? (
          <div className="mt-4 flex justify-end">
            <Button variant="ghost" size="sm" leadingIcon={<X />} onClick={onClearAll}>
              {t('workspace.extra.opsFinancingDeep.clearAllFiltersBtn')}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  )
}
