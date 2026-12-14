import { Search, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Badge, Button, Input, Select } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { getCountryName } from '@/lib/i18n/regions'
import { cn } from '@/lib/utils/cn'

import { CUSTOMER_SORTS, type CustomerSort, type LicenceFilter, type RentalFilter } from '../api'

export interface CustomerFilters {
  search: string
  sort: CustomerSort
  countries: string[]
  licence: LicenceFilter
  rental: RentalFilter
  includeArchived: boolean
}

export interface CustomerToolbarProps {
  filters: CustomerFilters
  onChange: (patch: Partial<CustomerFilters>) => void
  availableCountries: readonly string[]
  locale: string
  activeFilterCount: number
  onClearAll: () => void
}

/**
 * Search, filters and sort for customers.
 *
 * Search is debounced rather than submitted: staff look somebody up with that
 * person standing in front of them, and a Return key between typing and seeing
 * the answer is a step nobody needs.
 */
export function CustomerToolbar({
  filters,
  onChange,
  availableCountries,
  locale,
  activeFilterCount,
  onClearAll,
}: CustomerToolbarProps) {
  const { t } = useAppTranslation()
  const licenceOptions: { value: LicenceFilter; label: string }[] = [
    { value: 'any', label: t('workspace.extra.fleetPeopleDeep.anyLicenceState') },
    { value: 'valid', label: t('workspace.extra.fleetPeopleDeep.licenceValid') },
    { value: 'expired', label: t('workspace.extra.fleetPeopleDeep.licenceExpired') },
    { value: 'missing', label: t('workspace.extra.fleetPeopleDeep.noLicenceOnFile') },
  ]
  const rentalOptions: { value: RentalFilter; label: string }[] = [
    { value: 'any', label: t('workspace.extra.fleetPeopleDeep.anyRentalHistory') },
    { value: 'active', label: t('workspace.extra.fleetPeopleDeep.rentingNowLabel') },
    { value: 'outstanding', label: t('workspace.extra.fleetPeopleDeep.hasOutstandingBalance') },
    { value: 'never', label: t('workspace.extra.fleetPeopleDeep.neverRented') },
  ]
  const [searchDraft, setSearchDraft] = useState(filters.search)
  const [lastApplied, setLastApplied] = useState(filters.search)
  const [showFilters, setShowFilters] = useState(false)

  // When the parent changes the term itself — "Clear all", or a back navigation
  // restoring an earlier URL — the field follows. Adjusted during render, which
  // is React's documented way to derive state from a changed prop.
  if (filters.search !== lastApplied) {
    setLastApplied(filters.search)
    setSearchDraft(filters.search)
  }

  useEffect(() => {
    if (searchDraft === filters.search) return
    const timer = setTimeout(() => onChange({ search: searchDraft }), 250)
    return () => clearTimeout(timer)
  }, [searchDraft, filters.search, onChange])

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-sm">
          <Search
            className="text-ink-subtle pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={searchDraft}
            onChange={(event) => setSearchDraft(event.target.value)}
            placeholder={t('workspace.extra.fleetPeopleDeep.searchCustomersPlaceholder')}
            aria-label={t('workspace.extra.fleetPeopleDeep.searchCustomersAria')}
            className="ps-9"
          />
        </div>

        <Button
          variant={showFilters || activeFilterCount > 0 ? 'secondary' : 'ghost'}
          leadingIcon={<SlidersHorizontal />}
          onClick={() => setShowFilters((open) => !open)}
          aria-expanded={showFilters}
          aria-controls="customer-filters"
        >
          {t('common.filters')}
          {activeFilterCount > 0 ? (
            <Badge tone="brand" className="ms-1">
              {activeFilterCount}
            </Badge>
          ) : null}
        </Button>

        <div className="ms-auto w-full sm:w-52">
          <Select
            aria-label={t('workspace.extra.fleetPeopleDeep.sortCustomersAria')}
            value={filters.sort}
            onChange={(event) => onChange({ sort: event.target.value as CustomerSort })}
            options={Object.entries(CUSTOMER_SORTS).map(([value, config]) => ({
              value,
              label: config.label,
            }))}
          />
        </div>
      </div>

      {showFilters ? (
        <div
          id="customer-filters"
          className="border-line bg-surface grid gap-4 rounded-lg border p-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <label className="space-y-1.5">
            <span className="text-ink block text-[0.8125rem] font-medium">
              {t('workspace.extra.fleetPeopleDeep.nationalityLabel')}
            </span>
            <Select
              value={filters.countries[0] ?? ''}
              onChange={(event) =>
                onChange({ countries: event.target.value === '' ? [] : [event.target.value] })
              }
              options={[
                { value: '', label: t('workspace.extra.fleetPeopleDeep.anyNationality') },
                ...availableCountries.map((code) => ({
                  value: code,
                  label: getCountryName(code, locale),
                })),
              ]}
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-ink block text-[0.8125rem] font-medium">
              {t('workspace.extra.fleetPeopleDeep.drivingLicenceFilter')}
            </span>
            <Select
              value={filters.licence}
              onChange={(event) => onChange({ licence: event.target.value as LicenceFilter })}
              options={licenceOptions}
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-ink block text-[0.8125rem] font-medium">
              {t('workspace.extra.fleetPeopleDeep.rentalHistoryFilter')}
            </span>
            <Select
              value={filters.rental}
              onChange={(event) => onChange({ rental: event.target.value as RentalFilter })}
              options={rentalOptions}
            />
          </label>

          <div className="space-y-1.5">
            <span className="text-ink block text-[0.8125rem] font-medium">
              {t('workspace.extra.fleetPeopleDeep.archivedLabel')}
            </span>
            <label
              className={cn(
                'border-line-strong bg-surface flex h-9 cursor-pointer items-center gap-2.5 rounded-md border px-3',
                'hover:border-ink-subtle transition-colors',
              )}
            >
              <input
                type="checkbox"
                checked={filters.includeArchived}
                onChange={(event) => onChange({ includeArchived: event.target.checked })}
                className="accent-brand-700 size-3.5"
              />
              <span className="text-[0.8125rem]">
                {t('workspace.extra.fleetPeopleDeep.includeArchivedCustomers')}
              </span>
            </label>
          </div>

          {activeFilterCount > 0 ? (
            <div className="flex justify-end sm:col-span-2 lg:col-span-4">
              <Button variant="ghost" size="sm" leadingIcon={<X />} onClick={onClearAll}>
                {t('common.clearAllFilters')}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
