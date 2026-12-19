import { CarFront, Plus, SearchX, ShieldAlert, Upload, Users, Wallet } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Button,
  ButtonLink,
  Card,
  EmptyState,
  ListPagination,
  PageHeader,
  SegmentedKpiStrip,
} from '@/components/ui'
import {
  CUSTOMER_SORTS,
  type CustomerSort,
  type LicenceFilter,
  type RentalFilter,
} from '@/features/customers/api'
import { CustomerCardList } from '@/features/customers/components/CustomerCardList'
import { CustomerImportDialog } from '@/features/customers/components/CustomerImportDialog'
import { CustomerTable } from '@/features/customers/components/CustomerTable'
import { MobileCustomersBoard } from '@/features/customers/components/MobileCustomersBoard'
import {
  CustomerToolbar,
  type CustomerFilters,
} from '@/features/customers/components/CustomerToolbar'
import {
  useCustomerCountries,
  useCustomerKpis,
  useCustomerList,
} from '@/features/customers/queries'
import { useComplianceOptions } from '@/features/workspace/useOrganizationSettings'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { useIsMobileV2 } from '@/lib/utils/use-is-desktop'

function isSort(value: string): value is CustomerSort {
  return value in CUSTOMER_SORTS
}

/**
 * The customer list.
 *
 * Filters live in the URL so a view can be bookmarked and shared — "everyone
 * with an expired licence" is a thing an agency wants to send to a colleague.
 * The search term goes in the URL too; a name is not a secret, and identifiers
 * are never placed there, because those are.
 */
export function CustomersPage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const canCreate = usePermission('customers.create')
  const compliance = useComplianceOptions()
  const [searchParams, setSearchParams] = useSearchParams()
  const [isImportOpen, setIsImportOpen] = useState(false)
  const isMobileV2 = useIsMobileV2()

  const filters: CustomerFilters = useMemo(() => {
    const sort = searchParams.get('sort') ?? 'name'
    const licence = searchParams.get('licence') ?? 'any'
    const rental = searchParams.get('rental') ?? 'any'

    return {
      search: searchParams.get('q') ?? '',
      sort: isSort(sort) ? sort : 'name',
      countries: searchParams.getAll('country'),
      licence: (['any', 'valid', 'expired', 'missing'] as const).includes(licence as LicenceFilter)
        ? (licence as LicenceFilter)
        : 'any',
      rental: (['any', 'active', 'outstanding', 'never'] as const).includes(rental as RentalFilter)
        ? (rental as RentalFilter)
        : 'any',
      includeArchived: searchParams.get('archived') === '1',
    }
  }, [searchParams])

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
    (patch: Partial<CustomerFilters>) => {
      updateParams((params) => {
        if (patch.search !== undefined) {
          if (patch.search === '') params.delete('q')
          else params.set('q', patch.search)
        }
        if (patch.sort !== undefined) {
          if (patch.sort === 'name') params.delete('sort')
          else params.set('sort', patch.sort)
        }
        if (patch.countries !== undefined) {
          params.delete('country')
          for (const country of patch.countries) params.append('country', country)
        }
        if (patch.licence !== undefined) {
          if (patch.licence === 'any') params.delete('licence')
          else params.set('licence', patch.licence)
        }
        if (patch.rental !== undefined) {
          if (patch.rental === 'any') params.delete('rental')
          else params.set('rental', patch.rental)
        }
        if (patch.includeArchived !== undefined) {
          if (patch.includeArchived) params.set('archived', '1')
          else params.delete('archived')
        }
      })
    },
    [updateParams],
  )

  const clearAll = useCallback(() => {
    setSearchParams(new URLSearchParams(), { replace: true })
  }, [setSearchParams])

  const countriesQuery = useCustomerCountries()
  const kpisQuery = useCustomerKpis()
  const listQuery = useCustomerList({
    search: filters.search,
    countries: filters.countries,
    licence: filters.licence,
    rental: filters.rental,
    includeArchived: filters.includeArchived,
    sort: filters.sort,
    page,
  })

  const customers = listQuery.data?.rows ?? []
  const total = listQuery.data?.total ?? 0
  const pageCount = listQuery.data?.pageCount ?? 1
  const serialStart = (page - 1) * (listQuery.data?.pageSize ?? 25) + 1
  const kpis = kpisQuery.data

  const activeFilterCount =
    (filters.countries.length > 0 ? 1 : 0) +
    (filters.licence !== 'any' ? 1 : 0) +
    (filters.rental !== 'any' ? 1 : 0) +
    (filters.includeArchived ? 1 : 0)

  const isFiltered = activeFilterCount > 0 || filters.search.length > 0
  const hasAnyCustomers = total > 0 || (kpis?.total ?? 0) > 0 || isFiltered

  if (isMobileV2) {
    return (
      <div className="space-y-4">
        <MobileCustomersBoard
          customers={customers}
          kpis={kpis}
          compliance={compliance}
          locale={activeLocale}
          isLoading={listQuery.isPending}
          isError={listQuery.isError}
          error={listQuery.error}
          onRetry={() => void listQuery.refetch()}
          filters={filters}
          onFilterChange={handleFilterChange}
          onClearAll={clearAll}
          isFiltered={isFiltered}
          canCreate={canCreate}
          onOpenImport={() => setIsImportOpen(true)}
        />
        {pageCount > 1 ? (
          <div className="mobile-v2-card overflow-hidden rounded-[18px]">
            <ListPagination
              page={page}
              pageCount={pageCount}
              total={total}
              noun="customer"
              onPageChange={(next) =>
                updateParams((params) => params.set('page', String(next)), { resetPage: false })
              }
            />
          </div>
        ) : null}
        <CustomerImportDialog open={isImportOpen} onOpenChange={setIsImportOpen} />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('workspace.pages.customersTitle')}
        description={
          total > 0
            ? `${total} ${total === 1 ? 'customer' : 'customers'} on file for ${organization.name}.`
            : t('workspace.pages.customersDesc')
        }
        actions={
          canCreate ? (
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                leadingIcon={<Upload />}
                onClick={() => setIsImportOpen(true)}
              >
                {t('workspace.extra.financeUi.importLabel')}
              </Button>
              <ButtonLink variant="primary" leadingIcon={<Plus />} to={paths.customerNew}>
                {t('workspace.extra.peopleAndSettingsUi.addCustomer')}
              </ButtonLink>
            </div>
          ) : null
        }
      />

      {hasAnyCustomers || kpisQuery.isPending ? (
        <SegmentedKpiStrip
          isLoading={kpisQuery.isPending}
          items={[
            {
              key: 'total',
              label: t('workspace.extra.peopleAndSettingsUi.customersKpi'),
              value: kpis?.total ?? total,
              icon: Users,
              tone: 'brand',
            },
            {
              key: 'active-rental',
              label: t('workspace.extra.peopleAndSettingsUi.onActiveRentalKpi'),
              value: kpis?.withActiveRental ?? 0,
              icon: CarFront,
              tone: 'info',
              active: filters.rental === 'active',
              onClick: () =>
                handleFilterChange({ rental: filters.rental === 'active' ? 'any' : 'active' }),
            },
            {
              key: 'balance-due',
              label: t('workspace.extra.peopleAndSettingsUi.withBalanceDueKpi'),
              value: kpis?.withBalanceDue ?? 0,
              icon: Wallet,
              tone: (kpis?.withBalanceDue ?? 0) > 0 ? 'caution' : 'default',
              active: filters.rental === 'outstanding',
              onClick: () =>
                handleFilterChange({
                  rental: filters.rental === 'outstanding' ? 'any' : 'outstanding',
                }),
            },
            {
              key: 'expired-licence',
              label: 'Expired licence',
              value: kpis?.expiredLicence ?? 0,
              icon: ShieldAlert,
              tone: (kpis?.expiredLicence ?? 0) > 0 ? 'critical' : 'default',
              active: filters.licence === 'expired',
              onClick: () =>
                handleFilterChange({ licence: filters.licence === 'expired' ? 'any' : 'expired' }),
            },
          ]}
        />
      ) : null}

      {hasAnyCustomers ? (
        <CustomerToolbar
          filters={filters}
          onChange={handleFilterChange}
          availableCountries={countriesQuery.data ?? []}
          locale={activeLocale}
          activeFilterCount={activeFilterCount}
          onClearAll={clearAll}
        />
      ) : null}

      <Card className="overflow-hidden">
        {listQuery.isError ? (
          <ErrorState error={listQuery.error} onRetry={() => void listQuery.refetch()} />
        ) : listQuery.isPending ? (
          <>
            <CustomerTable customers={[]} compliance={compliance} locale={activeLocale} isLoading />
            <CustomerCardList
              customers={[]}
              compliance={compliance}
              locale={activeLocale}
              isLoading
            />
          </>
        ) : customers.length === 0 ? (
          isFiltered ? (
            <EmptyState
              icon={SearchX}
              title={t('workspace.extra.peopleAndSettingsUi.noMatchingCustomersTitle')}
              description={t('workspace.extra.peopleAndSettingsUi.noMatchingCustomersDesc')}
              action={
                <Button variant="secondary" size="sm" onClick={clearAll}>
                  {t('workspace.ui.clearFilters')}
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={Users}
              title={t('workspace.extra.peopleAndSettingsUi.addFirstCustomerTitle')}
              description={t('workspace.extra.peopleAndSettingsUi.addFirstCustomerDesc')}
              action={
                canCreate ? (
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <ButtonLink variant="primary" to={paths.customerNew}>
                      {t('workspace.extra.peopleAndSettingsUi.addCustomer')}
                    </ButtonLink>
                    <Button variant="secondary" onClick={() => setIsImportOpen(true)}>
                      Import from a spreadsheet
                    </Button>
                  </div>
                ) : (
                  <p className="text-ink-subtle text-[0.8125rem]">
                    Ask a colleague with the right access to add customers.
                  </p>
                )
              }
            />
          )
        ) : (
          <>
            <CustomerTable
              customers={customers}
              compliance={compliance}
              locale={activeLocale}
              defaultCurrency={organization.default_currency}
              serialStart={serialStart}
            />
            <CustomerCardList
              customers={customers}
              compliance={compliance}
              locale={activeLocale}
              defaultCurrency={organization.default_currency}
            />
          </>
        )}

        <ListPagination
          page={page}
          pageCount={pageCount}
          total={total}
          noun="customer"
          onPageChange={(next) =>
            updateParams((params) => params.set('page', String(next)), { resetPage: false })
          }
        />
      </Card>

      <CustomerImportDialog open={isImportOpen} onOpenChange={setIsImportOpen} />
    </div>
  )
}
