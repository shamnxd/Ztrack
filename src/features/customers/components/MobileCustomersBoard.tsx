import { ArrowLeft, ChevronRight, Plus, Search, SearchX, Upload, Users, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { customerDetailPath, paths } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Button, Skeleton } from '@/components/ui'
import { DriverLicenceBadge } from '@/features/customers/components/CustomerBadges'
import type { CustomerFilters } from '@/features/customers/components/CustomerToolbar'
import type { ComplianceOptions } from '@/lib/compliance/expiry'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import { cn } from '@/lib/utils/cn'
import type { CustomerDirectoryEntry } from '@/types/database'

export interface MobileCustomersBoardProps {
  customers: readonly CustomerDirectoryEntry[]
  kpis?: {
    total: number
    withActiveRental: number
    withBalanceDue: number
    expiredLicence: number
  }
  compliance: ComplianceOptions
  locale: string
  isLoading: boolean
  isError: boolean
  error: unknown
  onRetry: () => void
  filters: CustomerFilters
  onFilterChange: (patch: Partial<CustomerFilters>) => void
  onClearAll: () => void
  isFiltered: boolean
  canCreate: boolean
  onOpenImport: () => void
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'C'
  if (parts.length === 1) return (parts[0]?.slice(0, 2) ?? 'C').toUpperCase()
  return `${parts[0]?.[0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase()
}

export function MobileCustomersBoard({
  customers,
  kpis,
  compliance,
  locale,
  isLoading,
  isError,
  error,
  onRetry,
  filters,
  onFilterChange,
  onClearAll,
  isFiltered,
  canCreate,
  onOpenImport,
}: MobileCustomersBoardProps) {
  const { t } = useAppTranslation()
  const [searchDraft, setSearchDraft] = useState(filters.search)
  const [syncedSearch, setSyncedSearch] = useState(filters.search)

  if (filters.search !== syncedSearch) {
    setSyncedSearch(filters.search)
    setSearchDraft(filters.search)
  }

  useEffect(() => {
    if (searchDraft === filters.search) return
    const timer = setTimeout(() => onFilterChange({ search: searchDraft }), 250)
    return () => clearTimeout(timer)
  }, [searchDraft, filters.search, onFilterChange])

  // Group customers alphabetically by first letter
  const alphabetGroups = useMemo(() => {
    const map = new Map<string, CustomerDirectoryEntry[]>()
    for (const c of customers) {
      const firstChar = (c.display_name.trim()[0] ?? '#').toUpperCase()
      const letter = /[A-Z\u0600-\u06FF]/.test(firstChar) ? firstChar : '#'
      const list = map.get(letter)
      if (list) list.push(c)
      else map.set(letter, [c])
    }
    return Array.from(map.entries()).map(([letter, rows]) => ({ letter, rows }))
  }, [customers])

  const chips: ReadonlyArray<{
    id: 'all' | 'active' | 'outstanding' | 'expired'
    label: string
    count?: number
  }> = [
    { id: 'all', label: 'All', count: kpis?.total },
    { id: 'active', label: 'Renting now', count: kpis?.withActiveRental },
    { id: 'outstanding', label: 'Owes money', count: kpis?.withBalanceDue },
    { id: 'expired', label: 'Expired licence', count: kpis?.expiredLicence },
  ]

  return (
    <div className="space-y-4">
      {/* Top Row */}
      <div className="flex items-center justify-between pt-1">
        <Link
          to={paths.more}
          className="text-brand-800 inline-flex items-center gap-1.5 text-[16px] font-medium"
        >
          <ArrowLeft className="size-[18px] rtl:rotate-180" aria-hidden="true" />
          <span>{t('common.more')}</span>
        </Link>

        {canCreate ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenImport}
              aria-label={t('workspace.extra.financeUi.importLabel')}
              className="bg-surface border-line/60 text-ink flex size-10 items-center justify-center rounded-full border shadow-sm"
            >
              <Upload className="size-[18px]" aria-hidden="true" />
            </button>
            <Link
              to={paths.customerNew}
              aria-label={t('workspace.extra.peopleAndSettingsUi.addCustomer')}
              className="bg-surface border-line/60 text-ink flex size-10 items-center justify-center rounded-full border shadow-sm"
            >
              <Plus className="size-[20px]" aria-hidden="true" />
            </Link>
          </div>
        ) : null}
      </div>

      {/* Compact Title */}
      <div className="px-1">
        <h1 className="text-ink text-[24px] leading-tight font-bold tracking-[-0.02em]">
          {t('workspace.pages.customersTitle')}
        </h1>
      </div>

      {/* Search bar */}
      <div className="bg-surface-inset flex h-10 items-center gap-2 rounded-[12px] px-3">
        <Search className="text-ink-subtle size-[18px] shrink-0" aria-hidden="true" />
        <input
          type="search"
          value={searchDraft}
          onChange={(e) => setSearchDraft(e.target.value)}
          placeholder="Name, phone, email or licence"
          className="text-ink placeholder:text-ink-subtle min-w-0 flex-1 bg-transparent text-[16px] focus:outline-none"
        />
        {searchDraft ? (
          <button
            type="button"
            onClick={() => setSearchDraft('')}
            aria-label="Clear search"
            className="text-ink-subtle p-1"
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>

      {/* Filter pills */}
      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
        {chips.map((chip) => {
          const active =
            chip.id === 'all'
              ? filters.rental === 'any' && filters.licence === 'any'
              : chip.id === 'expired'
                ? filters.licence === 'expired'
                : filters.rental === chip.id
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => {
                if (chip.id === 'all') {
                  onFilterChange({ rental: 'any', licence: 'any' })
                } else if (chip.id === 'expired') {
                  onFilterChange({
                    rental: 'any',
                    licence: filters.licence === 'expired' ? 'any' : 'expired',
                  })
                } else {
                  onFilterChange({
                    licence: 'any',
                    rental: filters.rental === chip.id ? 'any' : chip.id,
                  })
                }
              }}
              className={cn(
                'inline-flex h-[34px] shrink-0 items-center gap-1 rounded-full border px-3.5 text-[14px] font-medium transition-colors',
                active
                  ? 'border-brand-600 bg-brand-600 text-ink-on-brand'
                  : 'border-line bg-surface text-ink-muted',
              )}
            >
              <span>{chip.label}</span>
              {chip.count !== undefined ? <span className="opacity-75">{chip.count}</span> : null}
            </button>
          )
        })}
      </div>

      {/* Customer directory list */}
      {isError ? (
        <div className="mobile-v2-card rounded-[18px] p-4">
          <ErrorState error={error} onRetry={onRetry} />
        </div>
      ) : isLoading ? (
        <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[18px]">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-3.5">
              <Skeleton className="size-10 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-3.5 w-44" />
              </div>
            </div>
          ))}
        </div>
      ) : customers.length === 0 ? (
        <div className="mobile-v2-card flex flex-col items-center rounded-[18px] px-6 py-10 text-center">
          {isFiltered ? (
            <>
              <SearchX className="text-ink-subtle size-9" aria-hidden="true" />
              <p className="text-ink mt-3 text-[16px] font-semibold">
                {t('workspace.extra.peopleAndSettingsUi.noMatchingCustomersTitle')}
              </p>
              <Button variant="secondary" size="sm" onClick={onClearAll} className="mt-4">
                {t('workspace.ui.clearFilters')}
              </Button>
            </>
          ) : (
            <>
              <Users className="text-ink-subtle size-9" aria-hidden="true" />
              <p className="text-ink mt-3 text-[16px] font-semibold">
                {t('workspace.extra.peopleAndSettingsUi.addFirstCustomerTitle')}
              </p>
              {canCreate ? (
                <Link
                  to={paths.customerNew}
                  className="bg-brand-600 text-ink-on-brand mt-4 inline-flex h-10 items-center rounded-[12px] px-4 text-[14px] font-semibold"
                >
                  {t('workspace.extra.peopleAndSettingsUi.addCustomer')}
                </Link>
              ) : null}
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3.5">
          {alphabetGroups.map((group) => (
            <section key={group.letter} className="space-y-1.5">
              <p className="text-ink-subtle px-1 text-[11px] font-semibold uppercase">
                {group.letter}
              </p>
              <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[16px]">
                {group.rows.map((customer) => (
                  <Link
                    key={customer.customer_id}
                    to={customerDetailPath(customer.customer_id)}
                    className="active:bg-surface-muted flex min-h-[52px] items-center gap-2.5 px-3.5 py-2.5 transition-colors"
                  >
                    <div className="bg-brand-50 text-brand-800 flex size-9 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold">
                      {getInitials(customer.display_name)}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="text-ink truncate text-[13.5px] font-semibold">
                        {customer.display_name}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12px]">
                        <span className="text-ink-muted truncate">
                          {customer.phone ?? 'No phone'}
                          {customer.rental_count > 0
                            ? ` · ${customer.rental_count} rental${customer.rental_count === 1 ? '' : 's'}`
                            : ''}
                        </span>
                        <DriverLicenceBadge customer={customer} compliance={compliance} />
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {customer.outstanding_minor &&
                      customer.outstanding_minor > 0 &&
                      customer.outstanding_currency ? (
                        <span
                          data-numeric=""
                          className="text-critical-600 text-[13px] font-semibold"
                        >
                          {formatMoney(customer.outstanding_minor, customer.outstanding_currency, {
                            locale,
                          })}
                        </span>
                      ) : customer.active_rental_id ? (
                        <span className="bg-brand-50 text-brand-800 rounded-full px-2 py-0.5 text-[11px] font-semibold">
                          Renting
                        </span>
                      ) : null}
                      <ChevronRight className="text-ink-subtle size-3.5 shrink-0 rtl:rotate-180" />
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
