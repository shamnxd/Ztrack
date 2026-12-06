import { ArrowLeft, Sparkles } from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from '@/components/ui'
import { useDrivers } from '@/features/drivers/queries'
import { useVehicleOptions } from '@/features/expenses/queries'
import { useRentalList } from '@/features/rentals/queries'
import {
  TOLL_KIND_OPTIONS,
  TOLL_STATUS_OPTIONS,
  findMatchingRentalForTimestamp,
} from '@/features/tolls/domain'
import { useCreateTollOrFine, useTollOrFine, useUpdateTollOrFine } from '@/features/tolls/queries'
import { useOrganization } from '@/features/workspace/workspace-context'
import { fromDateTimeLocalValue, toDateTimeLocalValue } from '@/lib/datetime/timezone'
import { minorToDecimalString, parseMoneyToMinor } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import { useNow } from '@/lib/utils/useNow'
import type { TollAndFine, TollFineKind, TollFineStatus } from '@/types/database'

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

function TollFineFormBody({
  existing,
  initialVehicleId,
  initialRentalId,
}: {
  existing: TollAndFine | null
  initialVehicleId?: string
  initialRentalId?: string
}) {
  const organization = useOrganization()
  const navigate = useNavigate()
  const toast = useToast()
  const nowMs = useNow()
  const nowLocal = useMemo(
    () => toDateTimeLocalValue(new Date(nowMs), organization.time_zone),
    [nowMs, organization.time_zone],
  )
  const vehiclesQuery = useVehicleOptions(true)
  const driversQuery = useDrivers(false)
  const rentalsQuery = useRentalList({ status: 'all', pageSize: 100, sort: 'starting_desc' })
  const createToll = useCreateTollOrFine()
  const updateToll = useUpdateTollOrFine()

  const currency = existing?.currency ?? organization.default_currency

  const [form, setForm] = useState<TollFormValues>(() =>
    existing
      ? tollToForm(existing, organization.time_zone)
      : {
          ...emptyTollForm(nowLocal),
          vehicleId: initialVehicleId ?? '',
          rentalId: initialRentalId ?? '',
        },
  )
  const [matchedHint, setMatchedHint] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const vehicles = vehiclesQuery.data ?? []
  const drivers = driversQuery.data ?? []
  const rentals = useMemo(() => rentalsQuery.data?.rows ?? [], [rentalsQuery.data])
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
      void navigate(paths.tollsFines, { replace: true })
    } catch (cause) {
      setError(toErrorMessage(cause))
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-6">
      {error ? <Alert tone="critical">{error}</Alert> : null}

      <Card>
        <CardHeader
          title="Incident & contract match"
          description="Pick the vehicle and timestamp so we can match the active renter automatically."
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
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

          <div className="grid gap-4 sm:grid-cols-2">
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
                  containerClassName="min-w-0 flex-1"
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

          <div className="sm:max-w-sm">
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
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Authority & amount"
          description="Record the fine or toll fee, due date, and official notice reference."
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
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

          <div className="grid gap-4 sm:grid-cols-2">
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
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Description & notes" />
        <CardBody className="space-y-4">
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
        </CardBody>
      </Card>

      <div className="border-line flex items-center justify-end gap-2 border-t pt-4">
        <Button
          type="button"
          variant="ghost"
          onClick={() => void navigate(paths.tollsFines)}
          disabled={isSaving}
        >
          Cancel
        </Button>
        <Button type="submit" variant="primary" isLoading={isSaving}>
          {existing ? 'Save entry' : 'Save toll / fine'}
        </Button>
      </div>
    </form>
  )
}

export function TollFineFormPage() {
  const { recordId } = useParams<{ recordId: string }>()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const initialVehicleId = searchParams.get('vehicleId') ?? undefined
  const initialRentalId = searchParams.get('rentalId') ?? undefined
  const isEdit = Boolean(recordId)
  const recordQuery = useTollOrFine(recordId)

  if (isEdit && recordQuery.isPending) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-72 w-full" />
      </div>
    )
  }

  if (isEdit && (recordQuery.isError || !recordQuery.data)) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <Link
          to={paths.tollsFines}
          className="text-ink-muted hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem]"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Tolls &amp; traffic fines
        </Link>
        <Card>
          <CardBody>
            <ErrorState
              error={recordQuery.error}
              title="Toll or fine entry could not be loaded"
              onRetry={() => void recordQuery.refetch()}
            />
            <div className="mt-4">
              <Button variant="secondary" onClick={() => void navigate(paths.tollsFines)}>
                Back to tolls &amp; fines
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>
    )
  }

  const existing = recordQuery.data ?? null

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link
          to={paths.tollsFines}
          className="text-ink-muted hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem]"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Tolls &amp; traffic fines
        </Link>
      </div>

      <PageHeader
        title={existing ? 'Edit toll or fine' : 'Log toll or traffic fine'}
        description="Match the date and time to a rental contract so the charge can be passed through cleanly."
      />

      <TollFineFormBody
        key={existing?.id ?? `new-${initialVehicleId ?? ''}-${initialRentalId ?? ''}`}
        existing={existing}
        initialVehicleId={initialVehicleId}
        initialRentalId={initialRentalId}
      />
    </div>
  )
}
