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
import { toErrorMessage } from '@/lib/supabase/errors'
import { useNow } from '@/lib/utils/useNow'

function RenewVehicleDocumentDialog({
  item,
  onClose,
}: {
  item: ComplianceItem | null
  onClose: () => void
}) {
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
      setError('Enter the renewed expiry date.')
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
        'Document renewed',
        `${item.documentLabel} updated for ${item.subLabel ?? item.entityLabel}.`,
      )
      onClose()
    } catch (cause) {
      setError(toErrorMessage(cause))
    }
  }

  return (
    <Dialog open={item !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title={item ? `Renew ${item.documentLabel}` : 'Renew document'}
        description={
          item ? `${item.entityLabel}${item.subLabel ? ` (${item.subLabel})` : ''}` : undefined
        }
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={onClose} disabled={renewDoc.isPending}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="renew-doc-form"
              variant="primary"
              isLoading={renewDoc.isPending}
            >
              Save renewal
            </Button>
          </>
        }
      >
        <form id="renew-doc-form" onSubmit={(e) => void submit(e)} className="space-y-4">
          {error ? <Alert tone="critical">{error}</Alert> : null}
          <Field label="New expiry date" required>
            <Input type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Policy / document #">
              <Input
                maxLength={100}
                value={documentNumber}
                onChange={(e) => setDocumentNumber(e.target.value)}
                placeholder="Updated reference number"
              />
            </Field>
            <Field label="Issuer / insurer">
              <Input
                maxLength={120}
                value={issuer}
                onChange={(e) => setIssuer(e.target.value)}
                placeholder="Insurer or transport authority"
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
  const organization = useOrganization()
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
    const needle = search.trim().toLowerCase()
    return items.filter((item) => {
      if (scopeFilter !== 'all' && item.scope !== scopeFilter) return false
      if (stateFilter !== 'all' && item.state !== stateFilter) return false
      if (!needle) return true
      return (
        item.entityLabel.toLowerCase().includes(needle) ||
        (item.subLabel ?? '').toLowerCase().includes(needle) ||
        item.documentLabel.toLowerCase().includes(needle) ||
        (item.documentNumber ?? '').toLowerCase().includes(needle)
      )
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
        title="Compliance & renewals"
        description={`Expiring vehicle documents and driver licences (${DEFAULT_COMPLIANCE_LEAD_DAYS}-day warning).`}
      />

      <KpiStrip
        isLoading={isLoading}
        items={[
          {
            label: 'Expired',
            value: String(kpis.expired),
            hint: 'Immediate renewal required',
            icon: ShieldAlert,
            tone: kpis.expired > 0 ? 'critical' : 'default',
          },
          {
            label: `Due within ${DEFAULT_COMPLIANCE_LEAD_DAYS}d`,
            value: String(kpis.dueSoon),
            hint: 'Upcoming expirations needing action',
            icon: Clock,
            tone: kpis.dueSoon > 0 ? 'caution' : 'default',
          },
          {
            label: 'Missing expiry',
            value: String(kpis.unrecorded),
            hint: 'Records without an expiry date',
            icon: AlertTriangle,
          },
          {
            label: 'Valid',
            value: String(kpis.valid),
            hint: 'Compliant documents & licences',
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
        searchPlaceholder="Search vehicle, plate, driver, policy or licence #..."
        searchAriaLabel="Search compliance records"
        activeFilterCount={activeFilterCount}
        onClearAll={clearAllFilters}
        filterGridClassName="lg:grid-cols-2"
      >
        <Field label="Scope">
          <Select
            aria-label="Filter by compliance scope"
            value={scopeFilter}
            options={[
              { value: 'all', label: 'All scopes' },
              { value: 'vehicle', label: 'Vehicles only' },
              { value: 'driver', label: 'Drivers only' },
            ]}
            onChange={(e) => {
              setScopeFilter(e.target.value as 'all' | 'vehicle' | 'driver')
              if (requestedPage !== 1) setPage(1)
            }}
          />
        </Field>
        <Field label="Status">
          <Select
            aria-label="Filter by compliance status"
            value={stateFilter}
            options={[
              { value: 'all', label: 'All statuses' },
              { value: 'expired', label: 'Expired' },
              { value: 'due-soon', label: 'Due soon' },
              { value: 'unrecorded', label: 'Missing expiry' },
              { value: 'valid', label: 'Valid' },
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
              title="Compliance records could not be loaded"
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
                  ? 'No compliance documents recorded yet'
                  : 'No documents match this filter'
              }
              description={
                items.length === 0
                  ? 'Add vehicle documents on any vehicle detail page or driver licences in Drivers.'
                  : 'Adjust the scope or status filter to inspect other records.'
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
                    Vehicle or driver
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    Document / licence
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    Expiry date
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    Status
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-end font-medium whitespace-nowrap">
                    <span className="sr-only">Actions</span>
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
                            Vehicle · {item.entityLabel}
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
                            Driver{item.subLabel ? ` · ${item.subLabel}` : ''}
                          </p>
                        </>
                      )}
                    </td>
                    <td className="max-w-[14rem] px-3 py-2.5">
                      <p className="text-ink truncate font-medium">{item.documentLabel}</p>
                      <p className="text-ink-subtle truncate text-xs">
                        {item.documentNumber ? `#${item.documentNumber}` : 'No number'}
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
                              locale: organization.locale,
                              timeZone: organization.time_zone,
                            },
                          )}
                        </span>
                      ) : (
                        <span className="text-ink-subtle">Not set</span>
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
                          Renew
                        </Button>
                      ) : (
                        <Link
                          to={
                            item.scope === 'vehicle'
                              ? vehicleDetailPath(item.entityId)
                              : paths.drivers
                          }
                          className="text-brand-700 text-xs font-medium hover:underline"
                        >
                          Update
                        </Link>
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
                        {item.scope === 'vehicle' ? `Vehicle · ${item.entityLabel}` : 'Driver'}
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
                        ? `Expires ${formatDate(
                            parseIsoDate(item.expiresOn, organization.time_zone) ??
                              new Date(item.expiresOn),
                            { locale: organization.locale, timeZone: organization.time_zone },
                          )}`
                        : 'Expiry not set'}
                    </span>
                    {item.scope === 'vehicle' && item.rawVehicleDocument && canUpdateVehicleDocs ? (
                      <Button
                        size="sm"
                        variant={item.state === 'valid' ? 'ghost' : 'secondary'}
                        onClick={() => setRenewTarget(item)}
                      >
                        <RefreshCw className="size-3.5" aria-hidden="true" />
                        Renew
                      </Button>
                    ) : (
                      <Link
                        to={titleHref}
                        className="text-brand-700 text-xs font-medium hover:underline"
                      >
                        Update
                      </Link>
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
