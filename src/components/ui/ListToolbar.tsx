import { Search, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { cn } from '@/lib/utils/cn'
import { useIsMobileV2 } from '@/lib/utils/use-is-desktop'

export interface ListToolbarProps {
  /** Committed search string from URL or state. */
  search: string
  onSearchChange: (value: string) => void
  searchPlaceholder: string
  searchAriaLabel?: string
  /** Number of active filters (excluding search) shown on the Filters badge. */
  activeFilterCount?: number
  /** Callback to clear all active filters. Shown in the drawer when activeFilterCount > 0. */
  onClearAll?: () => void
  /** Optional element rendered on the right side of the top bar (e.g. "Clear" button). */
  rightSlot?: ReactNode
  /** Collapsible filter controls rendered inside the bordered drawer. */
  children?: ReactNode
  /** Additional grid classes for the expanded filter drawer. */
  filterGridClassName?: string
  /** Additional classes for the outer wrapper. */
  className?: string
}

/**
 * Unified compact search bar + expandable Filters drawer used across list pages.
 * Mirrors CustomerToolbar so every module shares a single scan-friendly layout.
 */
export function ListToolbar({
  search,
  onSearchChange,
  searchPlaceholder,
  searchAriaLabel,
  activeFilterCount = 0,
  onClearAll,
  rightSlot,
  children,
  filterGridClassName,
  className,
}: ListToolbarProps) {
  const { t } = useAppTranslation()
  const isV2 = useIsMobileV2()
  const filtersId = useId()
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [searchDraft, setSearchDraft] = useState(search)
  const [lastApplied, setLastApplied] = useState(search)

  if (search !== lastApplied) {
    setLastApplied(search)
    setSearchDraft(search)
  }

  useEffect(() => {
    if (searchDraft === lastApplied) return
    const timer = setTimeout(() => {
      setLastApplied(searchDraft)
      onSearchChange(searchDraft)
    }, 250)
    return () => clearTimeout(timer)
  }, [searchDraft, lastApplied, onSearchChange])

  const hasFilters = children !== undefined && children !== null && children !== false

  return (
    <div className={cn('space-y-3', className)}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-sm">
          <Search
            className="text-ink-muted pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchAriaLabel ?? searchPlaceholder}
            className={cn('ps-9', isV2 && 'rounded-[12px] lg:rounded-md')}
          />
        </div>

        {(hasFilters || rightSlot) && (
          <div className="flex items-center gap-2">
            {hasFilters && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                aria-expanded={filtersOpen}
                aria-controls={filtersId}
                onClick={() => setFiltersOpen((open) => !open)}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                {t('common.filters')}
                {activeFilterCount > 0 && (
                  <Badge tone="brand" className="ms-1 px-1.5 py-0 text-xs">
                    {activeFilterCount}
                  </Badge>
                )}
              </Button>
            )}
            {rightSlot}
          </div>
        )}
      </div>

      {hasFilters && filtersOpen && (
        <div
          id={filtersId}
          className={cn(
            'border-line bg-surface grid gap-4 rounded-lg border p-4 sm:grid-cols-2 lg:grid-cols-3',
            filterGridClassName,
          )}
        >
          {children}

          {activeFilterCount > 0 && onClearAll && (
            <div className="flex items-end sm:col-span-2 lg:col-span-3">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onClearAll}
                className="text-ink-muted"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                {t('common.clearAllFilters')}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
