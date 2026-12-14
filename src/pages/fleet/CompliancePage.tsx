import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileWarning,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { paths, vehicleDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  CardBody,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  ListPagination,
  ListToolbar,
  PageHeader,
  Select,
  SkeletonTable,
  useToast,
} from '@/components/ui'
import { useDrivers } from '@/features/drivers/queries'
import { useVehicleOptions } from '@/features/expenses/queries'
import { KpiStrip } from '@/features/finance/components/KpiStrip'
import { matchesArabicSearch } from '@/lib/i18n/arabic'
import {
  type ComplianceItem,
  buildUnifiedComplianceItems,
  complianceLabel,
  complianceTone,
} from '@/features/fleet-ops/domain'
import { useAllVehicleDocuments, useRenewVehicleDocument } from '@/features/fleet-ops/queries'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { type ComplianceState, DEFAULT_COMPLIANCE_LEAD_DAYS } from '@/lib/compliance/expiry'
import { formatDate, parseIsoDate } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { toErrorMessage } from '@/lib/supabase/errors'
import { useNow } from '@/lib/utils/useNow'

function RenewVehicleDocumentDialog({
  item,
  onClose,
}: {
  item: ComplianceItem | null
  onClose: () => void
}) {
  const { t } = useAppTranslation()
  const toast = useToast()
  const renewDoc = useRenewVehicleDocument()
  const doc = item?.rawVehicleDocument

  const [documentNumber, setDocumentNumber] = useState(doc?.document_number ?? '')
  const [issuer, setIssuer] = useState(doc?.issuer ?? '')
  const [expiresOn, setExpiresOn] = useState(doc?.expires_on ?? '')
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!doc) return
    setError(null)
    if (!expiresOn) {
      setError(t('workspace.extra.fleetPeopleDeep.renewDocExpiryError'))
      return
    }
    try {
      await renewDoc.mutateAsync({
        documentId: doc.id,
        expiresOn,
        documentNumber: documentNumber.trim() || null,
        issuer: issuer.trim() || null,
      })
      toast.success(
        t('workspace.extra.fleetPeopleDeep.docRenewedToast'),
        t('workspace.extra.fleetPeopleDeep.docRenewedDesc', {
          doc: item.documentLabel,
          target: item.subLabel ?? item.entityLabel,
        }),
      )
      onClose()
    } catch (cause) {
      setError(toErrorMessage(cause))
    }
  }

  return (
    <Dialog open={item !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title={
          item
            ? t('workspace.extra.fleetPeopleDeep.renewDocNamed', { doc: item.documentLabel })
            : t('workspace.extra.fleetPeopleDeep.renewDocTitle')
        }
        description={
          item ? `${item.entityLabel}${item.subLabel ? ` (${item.subLabel})` : ''}` : undefined
        }
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={onClose} disabled={renewDoc.isPending}>
              {t('workspace.extra.fleetPeopleDeep.cancelBtn')}
            </Button>
            <Button
              type="submit"
              form="renew-doc-form"
              variant="primary"
              isLoading={renewDoc.isPending}
            >
              {t('workspace.extra.fleetPeopleDeep.saveRenewalBtn')}
            </Button>
          </>
        }
      >
        <form id="renew-doc-form" onSubmit={(e) => void submit(e)} className="space-y-4">
          {error ? <Alert tone="critical">{error}</Alert> : null}
          <Field label={t('workspace.extra.fleetPeopleDeep.newExpiryDateLabel')} required>
            <Input type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('workspace.extra.fleetPeopleDeep.policyDocNumberLabel')}>
              <Input
                maxLength={100}
                value={documentNumber}
                onChange={(e) => setDocumentNumber(e.target.value)}
                placeholder={t('workspace.extra.fleetPeopleDeep.updatedRefPlaceholder')}
              />
            </Field>
            <Field label={t('workspace.extra.fleetPeopleDeep.issuerInsurerLabel')}>
              <Input
                maxLength={120}
                value={issuer}
                onChange={(e) => setIssuer(e.target.value)}
                placeholder={t('workspace.extra.fleetPeopleDeep.issuerInsurerPlaceholder')}
              />
            </Field>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

const COMPLIANCE_PAGE_SIZE = 25

export function CompliancePage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const locale = activeLocale || organization.locale
  const nowMs = useNow()
  const now = useMemo(() => new Date(nowMs), [nowMs])
  const [searchParams, setSearchParams] = useSearchParams()
  const canUpdateVehicleDocs = usePermission('vehicles.update')

  const [search, setSearch] = useState('')
  const [scopeFilter, setScopeFilter] = useState<'all' | 'vehicle' | 'driver'>('all')
  const [stateFilter, setStateFilter] = useState<'all' | ComplianceState>('all')
  const [renewTarget, setRenewTarget] = useState<ComplianceItem | null>(null)

  const requestedPage = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1)
  const setPage = (nextPage: number) => {
    const next = new URLSearchParams(searchParams)
    if (nextPage <= 1) next.delete('page')
    else next.set('page', String(nextPage))
    setSearchParams(next)
  }

  const docsQuery = useAllVehicleDocuments()
  const vehiclesQuery = useVehicleOptions()
  const driversQuery = useDrivers(false)

  const isLoading = docsQuery.isLoading || vehiclesQuery.isLoading || driversQuery.isLoading
  const loadError = docsQuery.error ?? vehiclesQuery.error ?? driversQuery.error

  const items = useMemo(() => {
    return buildUnifiedComplianceItems({
      vehicleDocuments: docsQuery.data ?? [],
      vehicles: vehiclesQuery.data ?? [],
      drivers: driversQuery.data ?? [],
      timeZone: organization.time_zone,
      leadDays: DEFAULT_COMPLIANCE_LEAD_DAYS,
      now,
    })
  }, [docsQuery.data, vehiclesQuery.data, driversQuery.data, organization.time_zone, now])

  const kpis = useMemo(() => {
    const expired = items.filter((i) => i.state === 'expired').length
    const dueSoon = items.filter((i) => i.state === 'due-soon').length
    const unrecorded = items.filter((i) => i.state === 'unrecorded').length
    const valid = items.filter((i) => i.state === 'valid').length
    return { expired, dueSoon, unrecorded, valid }
  }, [items])

  const filtered = useMemo(() => {
    return items.filter((item) => {
      if (scopeFilter !== 'all' && item.scope !== scopeFilter) return false
      if (stateFilter !== 'all' && item.state !== stateFilter) return false
      return matchesArabicSearch(search, [
        item.entityLabel,
        item.subLabel,
        item.documentLabel,
        item.documentNumber,
      ])
    })
  }, [items, search, scopeFilter, stateFilter])

  const pageCount = Math.max(1, Math.ceil(filtered.length / COMPLIANCE_PAGE_SIZE))
  const page = Math.min(requestedPage, pageCount)
  const serialStart = (page - 1) * COMPLIANCE_PAGE_SIZE + 1
  const pagedRows = useMemo(
    () => filtered.slice((page - 1) * COMPLIANCE_PAGE_SIZE, page * COMPLIANCE_PAGE_SIZE),
    [filtered, page],
  )

  const activeFilterCount = (scopeFilter !== 'all' ? 1 : 0) + (stateFilter !== 'all' ? 1 : 0)
  const clearAllFilters = () => {
    setScopeFilter('all')
    setStateFilter('all')
    if (requestedPage !== 1) setPage(1)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('workspace.pages.complianceTitle')}
        description={t('workspace.pages.complianceDesc')}
      />

      <KpiStrip
        isLoading={isLoading}
        items={[
          {
            label: t('workspace.extra.fleetPeopleDeep.expiredBadge'),
            value: String(kpis.expired),
            icon: ShieldAlert,
            tone: kpis.expired > 0 ? 'critical' : 'default',
          },
          {
            label: t('workspace.extra.fleetPeopleDeep.dueWithinDaysKpi', {
              days: DEFAULT_COMPLIANCE_LEAD_DAYS,
            }),
            value: String(kpis.dueSoon),
            icon: Clock,
            tone: kpis.dueSoon > 0 ? 'caution' : 'default',
          },
          {
            label: t('workspace.extra.fleetPeopleDeep.missingExpiryLabel'),
            value: String(kpis.unrecorded),
            icon: AlertTriangle,
          },
          {
            label: t('workspace.extra.fleetPeopleDeep.validBadge'),
            value: String(kpis.valid),
            icon: CheckCircle2,
            tone: 'positive',
          },
        ]}
      />

      <ListToolbar
        search={search}
        onSearchChange={(value) => {
          setSearch(value)
          if (requestedPage !== 1) setPage(1)
        }}
        searchPlaceholder={t('workspace.extra.fleetPeopleDeep.searchCompliancePlaceholder')}
        searchAriaLabel={t('workspace.extra.fleetPeopleDeep.searchComplianceAria')}
        activeFilterCount={activeFilterCount}
        onClearAll={clearAllFilters}
        filterGridClassName="lg:grid-cols-2"
      >
        <Field label={t('workspace.extra.fleetPeopleDeep.scopeLabel')}>
          <Select
            aria-label={t('workspace.extra.fleetPeopleDeep.filterScopeAria')}
            value={scopeFilter}
            options={[
              { value: 'all', label: t('workspace.extra.fleetPeopleDeep.allScopes') },
              { value: 'vehicle', label: t('workspace.extra.fleetPeopleDeep.vehiclesOnly') },
              { value: 'driver', label: t('workspace.extra.fleetPeopleDeep.driversOnly') },
            ]}
            onChange={(e) => {
              setScopeFilter(e.target.value as 'all' | 'vehicle' | 'driver')
              if (requestedPage !== 1) setPage(1)
            }}
          />
        </Field>
        <Field label={t('workspace.extra.fleetPeopleDeep.statusLabel')}>
          <Select
            aria-label={t('workspace.extra.fleetPeopleDeep.filterStatusAria')}
            value={stateFilter}
            options={[
              { value: 'all', label: t('workspace.extra.fleetPeopleDeep.allStatuses') },
              { value: 'expired', label: t('workspace.extra.fleetPeopleDeep.expiredBadge') },
              { value: 'due-soon', label: t('workspace.extra.fleetPeopleDeep.dueSoonBadge') },
              {
                value: 'unrecorded',
                label: t('workspace.extra.fleetPeopleDeep.missingExpiryLabel'),
              },
              { value: 'valid', label: t('workspace.extra.fleetPeopleDeep.validBadge') },
            ]}
            onChange={(e) => {
              setStateFilter(e.target.value as 'all' | ComplianceState)
              if (requestedPage !== 1) setPage(1)
            }}
          />
        </Field>
      </ListToolbar>

      {isLoading ? (
        <SkeletonTable rows={6} columns={6} />
      ) : loadError ? (
        <Card>
          <CardBody>
            <ErrorState
              error={loadError}
              title={t('workspace.extra.fleetPeopleDeep.complianceLoadError')}
              onRetry={() => {
                void docsQuery.refetch()
                void vehiclesQuery.refetch()
                void driversQuery.refetch()
              }}
            />
          </CardBody>
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={FileWarning}
              title={
                items.length === 0
                  ? t('workspace.extra.fleetPeopleDeep.noComplianceRecorded')
                  : t('workspace.extra.fleetPeopleDeep.noComplianceMatch')
              }
              description={
                items.length === 0
                  ? t('workspace.extra.fleetPeopleDeep.addCompliancePrompt')
                  : t('workspace.extra.fleetPeopleDeep.adjustComplianceFilters')
              }
            />
          </CardBody>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-[0.8125rem]">
              <thead>
                <tr className="border-line text-ink-subtle border-b text-xs tracking-wide uppercase">
                  <th
                    scope="col"
                    className="w-10 py-2.5 ps-4 pe-2 text-start font-medium whitespace-nowrap"
                  >
                    #
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    {t('workspace.extra.fleetPeopleDeep.vehicleOrDriverCol')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    {t('workspace.extra.fleetPeopleDeep.documentLicenceCol')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    {t('workspace.extra.fleetPeopleDeep.expiryDateCol')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    {t('workspace.extra.fleetPeopleDeep.statusLabel')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-end font-medium whitespace-nowrap">
                    <span className="sr-only">
                      {t('workspace.extra.fleetPeopleDeep.actionsCol')}
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-line divide-y">
                {pagedRows.map((item, index) => (
                  <tr key={item.id} className="hover:bg-surface-muted/50">
                    <td
                      data-numeric=""
                      className="text-ink-subtle py-2.5 ps-4 pe-2 whitespace-nowrap tabular-nums"
                    >
                      {serialStart + index}
                    </td>
                    <td className="max-w-[14rem] px-3 py-2.5">
                      {item.scope === 'vehicle' ? (
                        <>
                          <Link
                            to={vehicleDetailPath(item.entityId)}
                            className="identifier text-ink hover:text-brand-700 block truncate font-medium underline-offset-2 hover:underline"
                          >
                            {item.subLabel ?? item.entityLabel}
                          </Link>
                          <p className="text-ink-subtle truncate text-xs">
                            {t('workspace.extra.fleetPeopleDeep.vehiclePrefix', {
                              label: item.entityLabel,
                            })}
                          </p>
                        </>
                      ) : (
                        <>
                          <Link
                            to={paths.drivers}
                            className="text-ink hover:text-brand-700 block truncate font-medium underline-offset-2 hover:underline"
                          >
                            {item.entityLabel}
                          </Link>
                          <p className="text-ink-subtle truncate text-xs">
                            {t('workspace.extra.fleetPeopleDeep.driverLabel')}
                            {item.subLabel ? ` · ${item.subLabel}` : ''}
                          </p>
                        </>
                      )}
                    </td>
                    <td className="max-w-[14rem] px-3 py-2.5">
                      <p className="text-ink truncate font-medium">{item.documentLabel}</p>
                      <p className="text-ink-subtle truncate text-xs">
                        {item.documentNumber
                          ? `#${item.documentNumber}`
                          : t('workspace.extra.fleetPeopleDeep.noNumberLabel')}
                        {item.issuer ? ` · ${item.issuer}` : ''}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 text-xs whitespace-nowrap">
                      {item.expiresOn ? (
                        <span className="text-ink">
                          {formatDate(
                            parseIsoDate(item.expiresOn, organization.time_zone) ??
                              new Date(item.expiresOn),
                            {
                              locale,
                              timeZone: organization.time_zone,
                            },
                          )}
                        </span>
                      ) : (
                        <span className="text-ink-subtle">
                          {t('workspace.extra.fleetPeopleDeep.notSetLabel')}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <Badge tone={complianceTone(item.state)}>{complianceLabel(item)}</Badge>
                    </td>
                    <td className="px-3 py-2.5 text-end whitespace-nowrap">
                      {item.scope === 'vehicle' &&
                      item.rawVehicleDocument &&
                      canUpdateVehicleDocs ? (
                        <Button
                          size="sm"
                          variant={item.state === 'valid' ? 'ghost' : 'secondary'}
                          onClick={() => setRenewTarget(item)}
                        >
                          <RefreshCw className="size-3.5" aria-hidden="true" />
                          {t('workspace.extra.fleetPeopleDeep.renewBtn')}
                        </Button>
                      ) : (
                        <ButtonLink
                          size="sm"
                          variant="secondary"
                          to={
                            item.scope === 'vehicle'
                              ? vehicleDetailPath(item.entityId)
                              : paths.drivers
                          }
                        >
                          {t('workspace.extra.fleetPeopleDeep.updateBtn')}
                        </ButtonLink>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="divide-line divide-y md:hidden">
            {pagedRows.map((item) => {
              const titleHref =
                item.scope === 'vehicle' ? vehicleDetailPath(item.entityId) : paths.drivers
              const titleText =
                item.scope === 'vehicle' ? (item.subLabel ?? item.entityLabel) : item.entityLabel

              return (
                <li key={item.id} className="space-y-2 px-4 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link
                        to={titleHref}
                        className="text-ink block truncate text-[0.875rem] font-semibold hover:underline"
                      >
                        {titleText}
                      </Link>
                      <p className="text-ink-muted truncate text-xs font-medium">
                        {item.documentLabel}
                      </p>
                      <p className="text-ink-subtle truncate text-xs">
                        {item.scope === 'vehicle'
                          ? t('workspace.extra.fleetPeopleDeep.vehiclePrefix', {
                              label: item.entityLabel,
                            })
                          : t('workspace.extra.fleetPeopleDeep.driverLabel')}
                        {item.documentNumber ? ` · #${item.documentNumber}` : ''}
                      </p>
                    </div>
                    <Badge tone={complianceTone(item.state)} className="shrink-0">
                      {complianceLabel(item)}
                    </Badge>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-0.5 text-xs">
                    <span className="text-ink-subtle">
                      {item.expiresOn
                        ? t('workspace.extra.fleetPeopleDeep.expiresPrefix', {
                            date: formatDate(
                              parseIsoDate(item.expiresOn, organization.time_zone) ??
                                new Date(item.expiresOn),
                              { locale, timeZone: organization.time_zone },
                            ),
                          })
                        : t('workspace.extra.fleetPeopleDeep.expiryNotSet')}
                    </span>
                    {item.scope === 'vehicle' && item.rawVehicleDocument && canUpdateVehicleDocs ? (
                      <Button
                        size="sm"
                        variant={item.state === 'valid' ? 'ghost' : 'secondary'}
                        onClick={() => setRenewTarget(item)}
                      >
                        <RefreshCw className="size-3.5" aria-hidden="true" />
                        {t('workspace.extra.fleetPeopleDeep.renewBtn')}
                      </Button>
                    ) : (
                      <ButtonLink size="sm" variant="secondary" to={titleHref}>
                        {t('workspace.extra.fleetPeopleDeep.updateBtn')}
                      </ButtonLink>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
          <ListPagination
            page={page}
            pageCount={pageCount}
            total={filtered.length}
            noun="record"
            onPageChange={setPage}
          />
        </Card>
      )}

      {renewTarget !== null ? (
        <RenewVehicleDocumentDialog
          key={renewTarget.id}
          item={renewTarget}
          onClose={() => setRenewTarget(null)}
        />
      ) : null}
    </div>
  )
}
