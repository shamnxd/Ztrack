import { FileSignature, Plus, SearchX } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Button, ButtonLink, Card, EmptyState, ListPagination, PageHeader } from '@/components/ui'
import {
  RENTAL_SORTS,
  type RentalDeskView,
  type RentalPaymentFilter,
  type RentalSort,
  deskViewFilter,
  isRentalDeskView,
} from '@/features/rentals/api'
import { RentalCardList } from '@/features/rentals/components/RentalCardList'
import { MobileRentalsBoard } from '@/features/rentals/components/MobileRentalsBoard'
import { RentalSummary } from '@/features/rentals/components/RentalSummary'
import { RentalTable } from '@/features/rentals/components/RentalTable'
import { RentalToolbar, type RentalFilters } from '@/features/rentals/components/RentalToolbar'
import { useRentalList, useRentalStatusCounts, useRentalSummary } from '@/features/rentals/queries'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { addDaysInTimeZone, startOfDayInTimeZone } from '@/lib/datetime/timezone'
import { useIsMobileV2 } from '@/lib/utils/use-is-desktop'

const STATUS_VALUES: readonly string[] = [
  'draft',
  'reserved',
  'active',
  'completed',
  'cancelled',
  'live',
  'all',
]

function isRentalSort(value: string): value is RentalSort {
  return value in RENTAL_SORTS
}

/**
 * The rentals board.
 *
 * Filters live in the URL rather than in component state, so a filtered view can
 * be bookmarked, reloaded and sent to a colleague — which is what people do with
 * "everything due back today".
 */
export function RentalsPage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const canCreate = usePermission('rentals.create')
  const [searchParams, setSearchParams] = useSearchParams()
  const [now] = useState(() => new Date())
  const isMobileV2 = useIsMobileV2()
  const defaultStatus: RentalFilters['status'] = isMobileV2 ? 'all' : 'live'

  // The agency's day, not the browser's.
  const day = useMemo(() => {
    const start = startOfDayInTimeZone(now, organization.time_zone)
    return {
      start: start.toISOString(),
      end: addDaysInTimeZone(start, organization.time_zone, 1).toISOString(),
    }
  }, [now, organization.time_zone])

  const tile = searchParams.get('view') ?? ''
  const activeTile: RentalDeskView | null = isRentalDeskView(tile) ? tile : null

  const filters: RentalFilters = useMemo(() => {
    const sort = searchParams.get('sort') ?? 'starting'
    const status = searchParams.get('status') ?? defaultStatus
    const payment = searchParams.get('payment') ?? 'any'

    return {
      search: searchParams.get('q') ?? '',
      sort: isRentalSort(sort) ? sort : 'starting',
      status: STATUS_VALUES.includes(status) ? (status as RentalFilters['status']) : defaultStatus,
      payment: ['any', 'outstanding', 'settled'].includes(payment)
        ? (payment as RentalPaymentFilter)
        : 'any',
      overdueOnly: searchParams.get('overdue') === '1',
    }
  }, [searchParams, defaultStatus])

  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1)

  const updateParams = useCallback(
    (mutate: (params: URLSearchParams) => void, { resetPage = true } = {}) => {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current)
          mutate(next)
          if (resetPage) next.delete('page')
          return next
        },
        { replace: true },
      )
    },
    [setSearchParams],
  )

  const handleFilterChange = useCallback(
    (patch: Partial<RentalFilters>) => {
      updateParams((params) => {
        // A hand-set filter replaces whichever summary tile was selected;
        // leaving both on would show a result neither of them describes.
        params.delete('view')

        if (patch.search !== undefined) {
          if (patch.search === '') params.delete('q')
          else params.set('q', patch.search)
        }
        if (patch.sort !== undefined) {
          if (patch.sort === 'starting') params.delete('sort')
          else params.set('sort', patch.sort)
        }
        if (patch.status !== undefined) {
          if (patch.status === defaultStatus) params.delete('status')
          else params.set('status', patch.status)
        }
        if (patch.payment !== undefined) {
          if (patch.payment === 'any') params.delete('payment')
          else params.set('payment', patch.payment)
        }
        if (patch.overdueOnly !== undefined) {
          if (patch.overdueOnly) params.set('overdue', '1')
          else params.delete('overdue')
        }
      })
    },
    [updateParams, defaultStatus],
  )

  const selectTile = useCallback(
    (next: RentalDeskView) => {
      updateParams((params) => {
        params.set('view', next)
        params.delete('status')
        params.delete('payment')
        params.delete('overdue')
      })
    },
    [updateParams],
  )

  const clearTile = useCallback(() => {
    updateParams((params) => params.delete('view'))
  }, [updateParams])

  const clearAll = useCallback(() => {
    setSearchParams(new URLSearchParams(), { replace: true })
  }, [setSearchParams])

  // A summary tile is a saved query, and the definition of each one lives with
  // the counts it has to agree with rather than being restated here.
  const tileQuery = useMemo(
    () => (activeTile === null ? null : deskViewFilter(activeTile, day)),
    [activeTile, day],
  )

  const listQuery = useRentalList({
    search: filters.search,
    sort: filters.sort,
    page,
    ...(tileQuery ?? {
      status: filters.status,
      payment: filters.payment,
      overdueOnly: filters.overdueOnly,
    }),
  })

  const summaryQuery = useRentalSummary(day.start, day.end)
  const statusCountsQuery = useRentalStatusCounts(isMobileV2)

  const rentals = listQuery.data?.rows ?? []
  const total = listQuery.data?.total ?? 0
  const pageCount = listQuery.data?.pageCount ?? 1
  const serialStart = (page - 1) * (listQuery.data?.pageSize ?? 25) + 1

  const activeFilterCount =
    (filters.status !== defaultStatus ? 1 : 0) +
    (filters.payment !== 'any' ? 1 : 0) +
    (filters.overdueOnly ? 1 : 0)

  const isFiltered = activeFilterCount > 0 || filters.search.length > 0 || activeTile !== null

  const hasAnyRentals =
    total > 0 ||
    (summaryQuery.data
      ? summaryQuery.data.collectingToday +
          summaryQuery.data.returningToday +
          summaryQuery.data.overdue +
          summaryQuery.data.outstanding >
        0
      : false)

  const activeMobileTab = searchParams.get('tab')
  const showRentalsMobilePagination =
    pageCount > 1 && activeMobileTab !== 'agreements' && activeMobileTab !== 'quotations'

  if (isMobileV2) {
    return (
      <div className="space-y-4">
        <MobileRentalsBoard
          rentals={rentals}
          total={total}
          statusCounts={statusCountsQuery.data}
          isLoading={listQuery.isPending}
          isError={listQuery.isError}
          error={listQuery.error}
          onRetry={() => void listQuery.refetch()}
          filters={filters}
          onFilterChange={handleFilterChange}
          activeFilterCount={activeFilterCount}
          activeTile={activeTile}
          onClearTile={clearTile}
          onClearAll={clearAll}
          isFiltered={isFiltered}
          canCreate={canCreate}
          locale={activeLocale}
          timeZone={organization.time_zone}
          dayStartIso={day.start}
          dayEndIso={day.end}
        />
        {showRentalsMobilePagination ? (
          <div className="mobile-v2-card overflow-hidden rounded-[16px]">
            <ListPagination
              page={page}
              pageCount={pageCount}
              total={total}
              noun="contract"
              onPageChange={(next) =>
                updateParams((params) => params.set('page', String(next)), { resetPage: false })
              }
            />
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('workspace.pages.rentalsTitle')}
        description={t('workspace.pages.rentalsDesc')}
        actions={
          canCreate ? (
            <ButtonLink variant="primary" leadingIcon={<Plus />} to={paths.rentalNew}>
              {t('nav.mobile.newRental')}
            </ButtonLink>
          ) : null
        }
      />

      {/* Four zeros are not a summary. Both the day's tiles and the filters
            appear once there is a contract for them to describe. */}
      {hasAnyRentals || isFiltered ? (
        <RentalSummary
          summary={summaryQuery.data}
          isLoading={summaryQuery.isPending}
          active={activeTile}
          onSelect={selectTile}
          onClear={clearTile}
        />
      ) : null}

      {hasAnyRentals || isFiltered ? (
        <RentalToolbar
          filters={filters}
          onChange={handleFilterChange}
          activeFilterCount={activeFilterCount}
          onClearAll={clearAll}
        />
      ) : null}

      <Card className="overflow-hidden">
        {listQuery.isError ? (
          <ErrorState error={listQuery.error} onRetry={() => void listQuery.refetch()} />
        ) : listQuery.isPending ? (
          <>
            <RentalTable
              rentals={[]}
              locale={activeLocale}
              timeZone={organization.time_zone}
              isLoading
            />
            <RentalCardList
              rentals={[]}
              locale={activeLocale}
              timeZone={organization.time_zone}
              isLoading
            />
          </>
        ) : rentals.length === 0 ? (
          isFiltered ? (
            <EmptyState
              icon={SearchX}
              title={t('workspace.extra.rentalsUi.noMatchingTitle')}
              description={t('workspace.extra.rentalsUi.noMatchingDesc')}
              action={
                <Button variant="secondary" size="sm" onClick={clearAll}>
                  {t('workspace.ui.clearFilters')}
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={FileSignature}
              title={t('workspace.extra.rentalsUi.emptyRentalsTitle')}
              description={t('workspace.extra.rentalsUi.emptyRentalsDesc')}
              action={
                canCreate ? (
                  <ButtonLink variant="primary" to={paths.rentalNew}>
                    {t('nav.mobile.newRental')}
                  </ButtonLink>
                ) : (
                  <p className="text-ink-subtle text-[0.8125rem]">
                    Ask a manager or administrator to open a contract.
                  </p>
                )
              }
            />
          )
        ) : (
          <>
            <RentalTable
              rentals={rentals}
              locale={activeLocale}
              timeZone={organization.time_zone}
              serialStart={serialStart}
            />
            <RentalCardList
              rentals={rentals}
              locale={activeLocale}
              timeZone={organization.time_zone}
            />
          </>
        )}

        <ListPagination
          page={page}
          pageCount={pageCount}
          total={total}
          noun="contract"
          onPageChange={(next) =>
            updateParams((params) => params.set('page', String(next)), { resetPage: false })
          }
        />
      </Card>
    </div>
  )
}
