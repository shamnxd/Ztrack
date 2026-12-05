import {
  AlertTriangle,
  CheckCircle2,
  Pencil,
  Plus,
  Receipt,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { rentalDetailPath, vehicleDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  SkeletonTable,
  Textarea,
  useToast,
} from '@/components/ui'
import { useDrivers } from '@/features/drivers/queries'
import { useVehicleOptions } from '@/features/expenses/queries'
import { KpiStrip } from '@/features/finance/components/KpiStrip'
import { sumByCurrency } from '@/features/finance/domain'
import { useRentalList } from '@/features/rentals/queries'
import {
  TOLL_KIND_LABELS,
  TOLL_KIND_OPTIONS,
  TOLL_STATUS_LABELS,
  TOLL_STATUS_OPTIONS,
  TOLL_STATUS_TONES,
  findMatchingRentalForTimestamp,
} from '@/features/tolls/domain'
import {
  useBillTollToRental,
  useCreateTollOrFine,
  useDeleteTollOrFine,
  useTollsAndFines,
  useUpdateTollOrFine,
} from '@/features/tolls/queries'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { formatDate } from '@/lib/datetime/format'
import { fromDateTimeLocalValue, toDateTimeLocalValue } from '@/lib/datetime/timezone'
import { formatMoney, minorToDecimalString, parseMoneyToMinor } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import { useNow } from '@/lib/utils/useNow'
import type { RentalBoardEntry, TollAndFine, TollFineKind, TollFineStatus } from '@/types/database'

interface TollFormValues {
  vehicleId: string
  rentalId: string
  driverId: string
  kind: TollFineKind
  status: TollFineStatus
  occurredAtLocal: string
  dueOn: string
  referenceNumber: string
  authorityOrPlaza: string
  description: string
  amount: string
  notes: string
}

function emptyTollForm(nowLocal: string): TollFormValues {
  return {
    vehicleId: '',
    rentalId: '',
    driverId: '',
    kind: 'toll',
    status: 'unbilled',
    occurredAtLocal: nowLocal,
    dueOn: '',
    referenceNumber: '',
    authorityOrPlaza: '',
    description: '',
    amount: '',
    notes: '',
  }
}

function tollToForm(record: TollAndFine, timeZone: string): TollFormValues {
  return {
    vehicleId: record.vehicle_id,
    rentalId: record.rental_id ?? '',
    driverId: record.driver_id ?? '',
    kind: record.kind,
    status: record.status,
    occurredAtLocal: toDateTimeLocalValue(new Date(record.occurred_at), timeZone),
    dueOn: record.due_on ?? '',
    referenceNumber: record.reference_number ?? '',
    authorityOrPlaza: record.authority_or_plaza ?? '',
    description: record.description,
    amount: minorToDecimalString(record.amount_minor, record.currency),
    notes: record.notes ?? '',
  }
}

function TollDialog({
  target,
  rentals,
  onClose,
}: {
  target: TollAndFine | 'new' | null
  rentals: readonly RentalBoardEntry[]
  onClose: () => void
}) {
  const organization = useOrganization()
  const toast = useToast()
  const nowMs = useNow()
  const nowLocal = useMemo(
    () => toDateTimeLocalValue(new Date(nowMs), organization.time_zone),
    [nowMs, organization.time_zone],
  )
  const vehiclesQuery = useVehicleOptions(target !== null)
  const driversQuery = useDrivers(false)
  const createToll = useCreateTollOrFine()
  const updateToll = useUpdateTollOrFine()

  const existing = target && target !== 'new' ? target : null
  const currency = existing?.currency ?? organization.default_currency

  const [form, setForm] = useState<TollFormValues>(() =>
    existing ? tollToForm(existing, organization.time_zone) : emptyTollForm(nowLocal),
  )
  const [matchedHint, setMatchedHint] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const vehicles = vehiclesQuery.data ?? []
  const drivers = driversQuery.data ?? []
  const isSaving = createToll.isPending || updateToll.isPending

  const runAutoMatch = (vehicleId: string, occurredAtLocal: string) => {
    const instant = fromDateTimeLocalValue(occurredAtLocal, organization.time_zone)
    if (!vehicleId || !instant) {
      setMatchedHint(null)
      return
    }
    const matched = findMatchingRentalForTimestamp(rentals, vehicleId, instant.toISOString())
    if (matched) {
      setForm((prev) => ({ ...prev, rentalId: matched.id }))
      setMatchedHint(`Matched contract ${matched.reference} (${matched.customer_name})`)
    } else {
      setMatchedHint('No rental contract covered that vehicle at this timestamp.')
    }
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)

    if (!form.vehicleId) {
      setError('Select the vehicle.')
      return
    }
    const instant = fromDateTimeLocalValue(form.occurredAtLocal, organization.time_zone)
    if (!instant) {
      setError('Enter a valid date and time for when the toll or fine occurred.')
      return
    }
    const description = form.description.trim()
    if (!description) {
      setError('Enter a short description (e.g. "Airport expressway toll" or "Speeding notice").')
      return
    }
    const amountMinor = parseMoneyToMinor(form.amount, currency)
    if (amountMinor === null || amountMinor <= 0) {
      setError('Enter an amount greater than zero.')
      return
    }

    const input = {
      vehicleId: form.vehicleId,
      rentalId: form.rentalId || null,
      driverId: form.driverId || null,
      kind: form.kind,
      status: form.status,
      occurredAt: instant.toISOString(),
      dueOn: form.dueOn || null,
      referenceNumber: form.referenceNumber.trim() || null,
      authorityOrPlaza: form.authorityOrPlaza.trim() || null,
      description,
      currency,
      amountMinor,
      notes: form.notes.trim() || null,
    }

    try {
      if (existing) {
        await updateToll.mutateAsync({ recordId: existing.id, input })
        toast.success('Entry updated', description)
      } else {
        await createToll.mutateAsync(input)
        toast.success('Toll / fine logged', description)
      }
      onClose()
    } catch (cause) {
      setError(toErrorMessage(cause))
    }
  }

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title={existing ? 'Edit toll or fine' : 'Log toll or traffic fine'}
        description="Match the date/time to a rental contract so the charge can be passed through cleanly."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={onClose} disabled={isSaving}>
              Cancel
            </Button>
            <Button type="submit" form="toll-form" variant="primary" isLoading={isSaving}>
              {existing ? 'Save entry' : 'Save toll / fine'}
            </Button>
          </>
        }
      >
        <form id="toll-form" onSubmit={(e) => void submit(e)} className="space-y-4">
          {error ? <Alert tone="critical">{error}</Alert> : null}

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Vehicle" required className="sm:col-span-2">
              <Select
                value={form.vehicleId}
                options={[
                  { value: '', label: 'Select vehicle' },
                  ...vehicles
                    .filter((v) => !v.archived_at || v.id === existing?.vehicle_id)
                    .map((v) => ({
                      value: v.id,
                      label: `${v.registration_plate} — ${v.make} ${v.model}`,
                    })),
                ]}
                onChange={(e) => {
                  const vehicleId = e.target.value
                  setForm((f) => ({ ...f, vehicleId }))
                  runAutoMatch(vehicleId, form.occurredAtLocal)
                }}
              />
            </Field>
            <Field label="Type" required>
              <Select
                value={form.kind}
                options={TOLL_KIND_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value as TollFineKind }))}
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Occurred at" required>
              <Input
                type="datetime-local"
                value={form.occurredAtLocal}
                onChange={(e) => {
                  const occurredAtLocal = e.target.value
                  setForm((f) => ({ ...f, occurredAtLocal }))
                  runAutoMatch(form.vehicleId, occurredAtLocal)
                }}
              />
            </Field>
            <Field label="Rental contract">
              <div className="flex items-center gap-2">
                <Select
                  className="flex-1"
                  value={form.rentalId}
                  options={[
                    { value: '', label: 'Unassigned' },
                    ...rentals
                      .filter((r) => !form.vehicleId || r.vehicle_id === form.vehicleId)
                      .map((r) => ({
                        value: r.id,
                        label: `${r.reference} — ${r.customer_name}`,
                      })),
                  ]}
                  onChange={(e) => setForm((f) => ({ ...f, rentalId: e.target.value }))}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => runAutoMatch(form.vehicleId, form.occurredAtLocal)}
                >
                  <Sparkles className="size-3.5" aria-hidden="true" />
                  Match
                </Button>
              </div>
              {matchedHint ? <p className="text-ink-subtle mt-1 text-xs">{matchedHint}</p> : null}
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={`Amount (${currency})`} required>
              <Input
                inputMode="decimal"
                value={form.amount}
                onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                placeholder="0.00"
              />
            </Field>
            <Field label="Status" required>
              <Select
                value={form.status}
                options={TOLL_STATUS_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                onChange={(e) =>
                  setForm((f) => ({ ...f, status: e.target.value as TollFineStatus }))
                }
              />
            </Field>
            <Field label="Due date (if fine)">
              <Input
                type="date"
                value={form.dueOn}
                onChange={(e) => setForm((f) => ({ ...f, dueOn: e.target.value }))}
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Authority / toll plaza">
              <Input
                maxLength={160}
                value={form.authorityOrPlaza}
                onChange={(e) => setForm((f) => ({ ...f, authorityOrPlaza: e.target.value }))}
                placeholder="City Traffic Dept / NHAI Plaza"
              />
            </Field>
            <Field label="Citation / FASTag txn #">
              <Input
                maxLength={80}
                value={form.referenceNumber}
                onChange={(e) => setForm((f) => ({ ...f, referenceNumber: e.target.value }))}
                placeholder="CH-2026-8831"
              />
            </Field>
            <Field label="Driver (if assigned)">
              <Select
                value={form.driverId}
                options={[
                  { value: '', label: 'None' },
                  ...drivers.map((d) => ({ value: d.id, label: d.full_name })),
                ]}
                onChange={(e) => setForm((f) => ({ ...f, driverId: e.target.value }))}
              />
            </Field>
          </div>

          <Field label="Description" required>
            <Input
              maxLength={400}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="e.g. Ring Road toll crossing or red light violation"
            />
          </Field>

          <Field label="Notes">
            <Textarea
              rows={2}
              maxLength={1000}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Evidence link, dispute reason, or customer notice date"
            />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function TollsFinesPage() {
  const organization = useOrganization()
  const toast = useToast()
  const canCreate = usePermission('tolls.create')
  const canUpdate = usePermission('tolls.update')
  const canUpdateRentals = usePermission('rentals.update')
  const canBill = canUpdate && canUpdateRentals
  const canDelete = usePermission('tolls.delete')

  const [search, setSearch] = useState('')
  const [kindFilter, setKindFilter] = useState<'' | TollFineKind>('')
  const [statusFilter, setStatusFilter] = useState<'' | TollFineStatus>('')
  const [editing, setEditing] = useState<TollAndFine | 'new' | null>(null)
  const [deleting, setDeleting] = useState<TollAndFine | null>(null)

  const tollsQuery = useTollsAndFines()
  const vehiclesQuery = useVehicleOptions()
  const rentalsQuery = useRentalList({ status: 'all', pageSize: 100, sort: 'starting_desc' })
  const billToRental = useBillTollToRental()
  const deleteToll = useDeleteTollOrFine()

  const records = useMemo(() => tollsQuery.data ?? [], [tollsQuery.data])
  const vehicles = useMemo(() => vehiclesQuery.data ?? [], [vehiclesQuery.data])
  const rentals = useMemo(() => rentalsQuery.data?.rows ?? [], [rentalsQuery.data])
  const vehicleMap = useMemo(() => new Map(vehicles.map((v) => [v.id, v])), [vehicles])
  const rentalMap = useMemo(() => new Map(rentals.map((r) => [r.id, r])), [rentals])

  const formatMultiCurrency = (map: ReadonlyMap<string, number>) => {
    if (map.size === 0) {
      return formatMoney(0, organization.default_currency, { locale: organization.locale })
    }
    return Array.from(map.entries())
      .map(([currency, amount]) => formatMoney(amount, currency, { locale: organization.locale }))
      .join(' · ')
  }

  const kpis = useMemo(() => {
    const unbilled = records.filter((r) => r.status === 'unbilled')
    const billed = records.filter((r) => r.status === 'billed_to_rental')
    const disputed = records.filter((r) => r.status === 'disputed')
    const absorbed = records.filter((r) => r.status === 'paid_by_agency')
    return {
      unbilledCount: unbilled.length,
      unbilledTotal: sumByCurrency(unbilled, (r) => r.amount_minor),
      billedTotal: sumByCurrency(billed, (r) => r.amount_minor),
      disputedCount: disputed.length,
      absorbedTotal: sumByCurrency(absorbed, (r) => r.amount_minor),
    }
  }, [records])

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return records.filter((record) => {
      if (kindFilter && record.kind !== kindFilter) return false
      if (statusFilter && record.status !== statusFilter) return false
      if (!needle) return true
      const vehicle = vehicleMap.get(record.vehicle_id)
      const rental = record.rental_id ? rentalMap.get(record.rental_id) : undefined
      return (
        record.description.toLowerCase().includes(needle) ||
        (record.reference_number ?? '').toLowerCase().includes(needle) ||
        (record.authority_or_plaza ?? '').toLowerCase().includes(needle) ||
        (vehicle?.registration_plate ?? '').toLowerCase().includes(needle) ||
        (rental?.reference ?? '').toLowerCase().includes(needle) ||
        (rental?.customer_name ?? '').toLowerCase().includes(needle)
      )
    })
  }, [records, search, kindFilter, statusFilter, vehicleMap, rentalMap])

  const handleBill = async (record: TollAndFine) => {
    const matched =
      (record.rental_id ? rentalMap.get(record.rental_id) : null) ??
      findMatchingRentalForTimestamp(rentals, record.vehicle_id, record.occurred_at)

    if (!matched) {
      setEditing(record)
      toast.toast({
        tone: 'info',
        title: 'Select a rental first',
        description: 'No contract matched that timestamp automatically — choose one in the dialog.',
      })
      return
    }

    try {
      await billToRental.mutateAsync({ record, rentalId: matched.id })
      toast.success(
        'Billed to rental',
        `${formatMoney(record.amount_minor, record.currency, { locale: organization.locale })} added to ${matched.reference}.`,
      )
    } catch (cause) {
      toast.error('Could not bill charge to rental', toErrorMessage(cause))
    }
  }

  const handleDelete = async () => {
    if (!deleting) return
    try {
      await deleteToll.mutateAsync(deleting.id)
      toast.success('Entry deleted', deleting.description)
      setDeleting(null)
    } catch (cause) {
      toast.error('Could not delete entry', toErrorMessage(cause))
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tolls & traffic fines"
        description="Log highway tolls and traffic citations, auto-match them by timestamp, and pass them through to rental contracts."
        actions={
          canCreate ? (
            <Button variant="primary" size="sm" onClick={() => setEditing('new')}>
              <Plus className="size-4" aria-hidden="true" />
              Log toll or fine
            </Button>
          ) : undefined
        }
      />

      <KpiStrip
        isLoading={tollsQuery.isLoading}
        items={[
          {
            label: 'Unbilled recovery',
            value: formatMultiCurrency(kpis.unbilledTotal),
            hint: `${kpis.unbilledCount} entries awaiting pass-through`,
            icon: Receipt,
            tone: kpis.unbilledCount > 0 ? 'caution' : 'default',
          },
          {
            label: 'Billed to rentals',
            value: formatMultiCurrency(kpis.billedTotal),
            hint: 'Posted onto rental contract line items',
            icon: CheckCircle2,
            tone: 'positive',
          },
          {
            label: 'Disputed',
            value: String(kpis.disputedCount),
            hint: 'Under review with authority or customer',
            icon: AlertTriangle,
            tone: kpis.disputedCount > 0 ? 'critical' : 'default',
          },
          {
            label: 'Absorbed by agency',
            value: formatMultiCurrency(kpis.absorbedTotal),
            hint: 'Written off or non-recoverable fines',
            icon: Receipt,
          },
        ]}
      />

      <Card>
        <CardBody className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[14rem] flex-1">
            <Search
              className="text-ink-subtle pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
              aria-hidden="true"
            />
            <Input
              className="ps-9"
              placeholder="Search plate, contract #, citation #, plaza, or customer..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Select
            className="w-44"
            value={kindFilter}
            options={[
              { value: '', label: 'All types' },
              ...TOLL_KIND_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
            ]}
            onChange={(e) => setKindFilter(e.target.value as '' | TollFineKind)}
          />
          <Select
            className="w-44"
            value={statusFilter}
            options={[
              { value: '', label: 'All statuses' },
              ...TOLL_STATUS_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
            ]}
            onChange={(e) => setStatusFilter(e.target.value as '' | TollFineStatus)}
          />
        </CardBody>
      </Card>

      {tollsQuery.isLoading ? (
        <SkeletonTable rows={5} columns={6} />
      ) : tollsQuery.isError ? (
        <Card>
          <CardBody>
            <ErrorState
              error={tollsQuery.error}
              title="Tolls & fines could not be loaded"
              onRetry={() => void tollsQuery.refetch()}
            />
          </CardBody>
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={Receipt}
              title={
                records.length === 0 ? 'No tolls or fines logged' : 'No entries match these filters'
              }
              description={
                records.length === 0
                  ? 'Record FASTag tolls, parking tickets, or speeding notices and bill them straight to the active renter.'
                  : 'Clear the search or adjust status filters to view other records.'
              }
              action={
                records.length === 0 && canCreate ? (
                  <Button variant="primary" size="sm" onClick={() => setEditing('new')}>
                    Log first toll or fine
                  </Button>
                ) : undefined
              }
            />
          </CardBody>
        </Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[58rem] text-[0.8125rem]">
              <thead>
                <tr className="border-line text-ink-subtle text-2xs border-b tracking-wide uppercase">
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Vehicle & date
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Details
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Matched rental
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-end font-medium">
                    Amount
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-end font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-line divide-y">
                {filtered.map((record) => {
                  const vehicle = vehicleMap.get(record.vehicle_id)
                  const rental = record.rental_id ? rentalMap.get(record.rental_id) : undefined
                  const suggested =
                    !rental && record.status === 'unbilled'
                      ? findMatchingRentalForTimestamp(
                          rentals,
                          record.vehicle_id,
                          record.occurred_at,
                        )
                      : null

                  return (
                    <tr key={record.id} className="hover:bg-surface-muted/50">
                      <td className="px-4 py-2.5">
                        {vehicle ? (
                          <Link
                            to={vehicleDetailPath(vehicle.id)}
                            className="text-ink hover:text-brand-700 font-medium underline-offset-2 hover:underline"
                          >
                            {vehicle.registration_plate}
                          </Link>
                        ) : (
                          <span className="text-ink-subtle">Unknown</span>
                        )}
                        <p className="text-ink-subtle text-xs">
                          {formatDate(new Date(record.occurred_at), {
                            locale: organization.locale,
                            timeZone: organization.time_zone,
                          })}
                        </p>
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="text-ink font-medium">{record.description}</p>
                        <p className="text-ink-subtle text-xs">
                          {TOLL_KIND_LABELS[record.kind]}
                          {record.authority_or_plaza ? ` · ${record.authority_or_plaza}` : ''}
                          {record.reference_number ? ` · #${record.reference_number}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 text-xs">
                        {rental ? (
                          <>
                            <Link
                              to={rentalDetailPath(rental.id)}
                              className="text-ink hover:text-brand-700 font-medium underline-offset-2 hover:underline"
                            >
                              {rental.reference}
                            </Link>
                            <p className="text-ink-subtle">{rental.customer_name}</p>
                          </>
                        ) : suggested ? (
                          <div>
                            <span className="text-brand-700 font-medium">
                              Suggested: {suggested.reference}
                            </span>
                            <p className="text-ink-subtle">{suggested.customer_name}</p>
                          </div>
                        ) : (
                          <span className="text-ink-subtle">Unlinked</span>
                        )}
                      </td>
                      <td className="numeric px-4 py-2.5 text-end font-medium">
                        {formatMoney(record.amount_minor, record.currency, {
                          locale: organization.locale,
                        })}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge tone={TOLL_STATUS_TONES[record.status]}>
                          {TOLL_STATUS_LABELS[record.status]}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-end">
                        <div className="inline-flex items-center justify-end gap-1">
                          {canBill &&
                          record.status === 'unbilled' &&
                          !record.rental_line_item_id ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              isLoading={billToRental.isPending}
                              onClick={() => void handleBill(record)}
                            >
                              Bill to rental
                            </Button>
                          ) : null}
                          {canUpdate ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Edit ${record.description}`}
                              onClick={() => setEditing(record)}
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                            </Button>
                          ) : null}
                          {canDelete ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Delete ${record.description}`}
                              onClick={() => setDeleting(record)}
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {editing !== null ? (
        <TollDialog
          key={editing === 'new' ? 'new' : editing.id}
          target={editing}
          rentals={rentals}
          onClose={() => setEditing(null)}
        />
      ) : null}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete toll or fine"
        description={
          deleting
            ? `Remove "${deleting.description}"? Any line item already posted to a contract remains on the contract.`
            : ''
        }
        confirmLabel="Delete entry"
        tone="danger"
        isPending={deleteToll.isPending}
        onConfirm={() => void handleDelete()}
      />
    </div>
  )
}
