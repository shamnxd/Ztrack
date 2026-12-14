import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Sparkles } from 'lucide-react'
import { type FormEvent, useMemo, useRef, useState } from 'react'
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
import { resolveExpenseCategoryId } from '@/features/expenses/allocation'
import { useDrivers } from '@/features/drivers/queries'
import { useExpenseCategories, useVehicleOptions } from '@/features/expenses/queries'
import { useApBills, useCreateApBill } from '@/features/finance/queries'
import { findMovementMatchForToll } from '@/features/movements/domain'
import { useVehicleMovementsForMatching } from '@/features/movements/queries'
import {
  useOrgRentalVehicleAssignments,
  useRentalBoardEntry,
  useRentalList,
} from '@/features/rentals/queries'
import { billTollFineToRental, fetchVehicleRentalsForMatching } from '@/features/tolls/api'
import {
  type DisplayMatchKind,
  MatchedCustomerCard,
} from '@/features/tolls/components/MatchedCustomerCard'
import {
  TOLL_KIND_OPTIONS,
  TOLL_STATUS_OPTIONS,
  findRentalMatchesForToll,
} from '@/features/tolls/domain'
import {
  tollKeys,
  useCreateTollOrFine,
  useTollOrFine,
  useUpdateTollOrFine,
  useVehicleRentalsForMatching,
} from '@/features/tolls/queries'
import {
  useOrganization,
  usePermission,
  usePlanFeature,
} from '@/features/workspace/workspace-context'
import {
  fromDateTimeLocalValue,
  toDateTimeLocalValue,
  toIsoDateInTimeZone,
} from '@/lib/datetime/timezone'
import { useAppTranslation } from '@/lib/i18n/i18n'
import {
  formatCurrencyZeroPlaceholder,
  getCurrencySymbol,
  minorToDecimalString,
  parseMoneyToMinor,
} from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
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

function mergeVehicleRentals(
  vehicleId: string,
  fetched: readonly RentalBoardEntry[],
  fallbackList: readonly RentalBoardEntry[],
  linkedEntry?: RentalBoardEntry | null,
): RentalBoardEntry[] {
  if (!vehicleId) return []
  const byId = new Map<string, RentalBoardEntry>()
  for (const rental of fetched) {
    byId.set(rental.id, rental)
  }
  for (const rental of fallbackList) {
    if (rental.vehicle_id === vehicleId && !byId.has(rental.id)) {
      byId.set(rental.id, rental)
    }
  }
  if (linkedEntry && linkedEntry.vehicle_id === vehicleId) {
    byId.set(linkedEntry.id, linkedEntry)
  }
  return Array.from(byId.values())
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
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const locale = activeLocale || organization.locale
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const toast = useToast()
  const hasPayables = usePlanFeature('accounts_payable')
  const canCreatePayable = usePermission('payables.create') && hasPayables
  const canViewPayables = usePermission('payables.view') && hasPayables
  const vehiclesQuery = useVehicleOptions(true)
  const driversQuery = useDrivers(false)
  const rentalsQuery = useRentalList({ status: 'all', pageSize: 100, sort: 'starting_desc' })
  const categoriesQuery = useExpenseCategories()
  const apBillsQuery = useApBills(canViewPayables)
  const createToll = useCreateTollOrFine()
  const updateToll = useUpdateTollOrFine()
  const createApBill = useCreateApBill()

  const currency = existing?.currency ?? organization.default_currency

  const [form, setForm] = useState<TollFormValues>(() =>
    existing
      ? tollToForm(existing, organization.time_zone)
      : {
          ...emptyTollForm(toDateTimeLocalValue(new Date(), organization.time_zone)),
          vehicleId: initialVehicleId ?? '',
          rentalId: initialRentalId ?? '',
        },
  )
  const existingPayable = useMemo(
    () =>
      existing
        ? ((apBillsQuery.data ?? []).find(
            (bill) => bill.toll_fine_id === existing.id && bill.status !== 'voided',
          ) ?? null)
        : null,
    [apBillsQuery.data, existing],
  )
  const [recordAsPayable, setRecordAsPayable] = useState<boolean>(() => !existing)
  const [matchChecked, setMatchChecked] = useState<boolean>(() =>
    Boolean(existing?.vehicle_id || initialVehicleId || existing?.rental_id || initialRentalId),
  )
  const [matchPromptHint, setMatchPromptHint] = useState<string | null>(null)
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const matchSeqRef = useRef(0)

  const vehicles = useMemo(() => vehiclesQuery.data ?? [], [vehiclesQuery.data])
  const drivers = driversQuery.data ?? []
  const rentals = useMemo(() => rentalsQuery.data?.rows ?? [], [rentalsQuery.data])
  const categories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data])
  const vehicleRentalsQuery = useVehicleRentalsForMatching(form.vehicleId || undefined)
  const vehicleMovementsQuery = useVehicleMovementsForMatching(form.vehicleId || undefined)
  const orgAssignmentsQuery = useOrgRentalVehicleAssignments()
  const linkedBoardQuery = useRentalBoardEntry(form.rentalId || undefined)
  const isSaving = createToll.isPending || updateToll.isPending || createApBill.isPending

  const vehicleRentals = useMemo(
    () =>
      mergeVehicleRentals(
        form.vehicleId,
        vehicleRentalsQuery.data ?? [],
        rentals,
        linkedBoardQuery.data,
      ),
    [form.vehicleId, linkedBoardQuery.data, rentals, vehicleRentalsQuery.data],
  )

  const selectedVehicle = useMemo(
    () => vehicles.find((v) => v.id === form.vehicleId),
    [form.vehicleId, vehicles],
  )

  const occurredInstant = useMemo(
    () => fromDateTimeLocalValue(form.occurredAtLocal, organization.time_zone),
    [form.occurredAtLocal, organization.time_zone],
  )
  const occurredIso = occurredInstant?.toISOString() ?? null

  const liveMatch = useMemo(() => {
    if (!form.vehicleId || !occurredIso) {
      return { kind: 'none' as const, rental: null, sameDayRentals: [] as RentalBoardEntry[] }
    }
    return findRentalMatchesForToll(
      vehicleRentals,
      form.vehicleId,
      occurredIso,
      organization.time_zone,
      orgAssignmentsQuery.data,
    )
  }, [
    form.vehicleId,
    occurredIso,
    orgAssignmentsQuery.data,
    organization.time_zone,
    vehicleRentals,
  ])

  const movementMatch = useMemo(() => {
    if (!form.vehicleId || !occurredIso) {
      return { movement: null, kind: 'none' as const }
    }
    return findMovementMatchForToll(
      vehicleMovementsQuery.data ?? [],
      form.vehicleId,
      occurredIso,
      organization.time_zone,
    )
  }, [form.vehicleId, occurredIso, organization.time_zone, vehicleMovementsQuery.data])

  const triggerAutoMatch = async (
    nextVehicleId: string,
    nextOccurredAtLocal: string,
    localRentals: readonly RentalBoardEntry[],
  ) => {
    const seq = ++matchSeqRef.current
    const instant = fromDateTimeLocalValue(nextOccurredAtLocal, organization.time_zone)
    setMatchPromptHint(null)
    setSelectedCandidateId(null)
    if (!nextVehicleId || !instant) {
      setForm((prev) => ({ ...prev, rentalId: '' }))
      return
    }
    setMatchChecked(true)
    const instantIso = instant.toISOString()
    const quick = findRentalMatchesForToll(
      localRentals,
      nextVehicleId,
      instantIso,
      organization.time_zone,
      orgAssignmentsQuery.data,
    )
    setForm((prev) => ({
      ...prev,
      rentalId: quick.kind === 'exact' && quick.rental ? quick.rental.id : '',
    }))

    try {
      const fetched = await queryClient.ensureQueryData({
        queryKey: tollKeys.vehicleRentals(organization.id, nextVehicleId),
        queryFn: () => fetchVehicleRentalsForMatching(organization.id, nextVehicleId),
        staleTime: 15_000,
      })
      if (matchSeqRef.current !== seq) return
      const merged = mergeVehicleRentals(nextVehicleId, fetched, rentals, linkedBoardQuery.data)
      const resolved = findRentalMatchesForToll(
        merged,
        nextVehicleId,
        instantIso,
        organization.time_zone,
        orgAssignmentsQuery.data,
      )
      setForm((prev) => ({
        ...prev,
        rentalId: resolved.kind === 'exact' && resolved.rental ? resolved.rental.id : '',
      }))
    } catch {
      // Query hook displays/handles fetch status; keep local match result.
    }
  }

  const handleMatchClick = async () => {
    if (!form.vehicleId || !occurredInstant || !occurredIso) {
      setMatchPromptHint(t('workspace.extra.opsFinancingDeep.selectVehicleAndTimeHint'))
      setMatchChecked(false)
      return
    }
    const seq = ++matchSeqRef.current
    setMatchPromptHint(null)
    setSelectedCandidateId(null)
    setMatchChecked(true)

    const latest =
      vehicleRentalsQuery.data && !vehicleRentalsQuery.isStale
        ? vehicleRentalsQuery.data
        : ((await vehicleRentalsQuery.refetch()).data ?? [])
    if (matchSeqRef.current !== seq) return
    const merged = mergeVehicleRentals(form.vehicleId, latest, rentals, linkedBoardQuery.data)
    const result = findRentalMatchesForToll(
      merged,
      form.vehicleId,
      occurredIso,
      organization.time_zone,
      orgAssignmentsQuery.data,
    )
    if (result.kind === 'exact' && result.rental) {
      setForm((prev) => ({ ...prev, rentalId: result.rental!.id }))
    } else {
      setForm((prev) => ({ ...prev, rentalId: '' }))
    }
  }

  const matchCardState = useMemo<{
    rental: RentalBoardEntry | null
    matchKind: DisplayMatchKind
    alternates: readonly RentalBoardEntry[]
    isLoading: boolean
  }>(() => {
    if (form.rentalId) {
      const selected =
        vehicleRentals.find((r) => r.id === form.rentalId) ??
        rentals.find((r) => r.id === form.rentalId) ??
        (linkedBoardQuery.data?.id === form.rentalId ? linkedBoardQuery.data : null)
      const isExact = liveMatch.kind === 'exact' && liveMatch.rental?.id === form.rentalId
      return {
        rental: selected,
        matchKind: isExact ? 'exact' : 'linked',
        alternates: [],
        isLoading: !selected && (linkedBoardQuery.isLoading || vehicleRentalsQuery.isLoading),
      }
    }

    if (!matchChecked || !form.vehicleId || !occurredIso) {
      return { rental: null, matchKind: 'none', alternates: [], isLoading: false }
    }

    if (vehicleRentalsQuery.isLoading && vehicleRentals.length === 0) {
      return { rental: null, matchKind: 'none', alternates: [], isLoading: true }
    }

    const pickedCandidate = selectedCandidateId
      ? (liveMatch.sameDayRentals.find((r) => r.id === selectedCandidateId) ?? liveMatch.rental)
      : liveMatch.rental

    return {
      rental: pickedCandidate,
      matchKind: liveMatch.kind,
      alternates: liveMatch.sameDayRentals,
      isLoading: false,
    }
  }, [
    form.rentalId,
    form.vehicleId,
    linkedBoardQuery.data,
    linkedBoardQuery.isLoading,
    liveMatch,
    matchChecked,
    occurredIso,
    rentals,
    selectedCandidateId,
    vehicleRentals,
    vehicleRentalsQuery.isLoading,
  ])

  const contractOptions = form.vehicleId ? vehicleRentals : rentals

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)

    if (!form.vehicleId) {
      setError(t('workspace.extra.opsFinancingDeep.selectVehicleError'))
      return
    }
    const instant = fromDateTimeLocalValue(form.occurredAtLocal, organization.time_zone)
    if (!instant) {
      setError(t('workspace.extra.opsFinancingDeep.validOccurredAtError'))
      return
    }
    if (instant.getTime() > Date.now() + 5 * 60_000) {
      setError(t('workspace.extra.opsFinancingDeep.futureOccurredAtError'))
      return
    }
    if (form.status === 'billed_to_rental' && !form.rentalId) {
      setError(t('workspace.extra.opsFinancingDeep.selectRentalBeforeBilledError'))
      return
    }
    const description = form.description.trim()
    if (!description) {
      setError(t('workspace.extra.opsFinancingDeep.enterShortDescError'))
      return
    }
    const amountMinor = parseMoneyToMinor(form.amount, currency)
    if (amountMinor === null || amountMinor <= 0) {
      setError(t('workspace.extra.opsFinancingDeep.enterAmountPositiveError'))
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

    const isAgencyUnpaid = form.status !== 'paid_by_agency' && form.status !== 'waived'
    const shouldQueuePayable =
      canCreatePayable && isAgencyUnpaid && !existingPayable && recordAsPayable
    const issuedOn = toIsoDateInTimeZone(instant, organization.time_zone)
    if (shouldQueuePayable && form.dueOn && form.dueOn < issuedOn) {
      setError(t('workspace.extra.opsFinancingDeep.dueAfterIncidentError'))
      return
    }

    try {
      const saved = existing
        ? await updateToll.mutateAsync({ recordId: existing.id, input })
        : await createToll.mutateAsync(input)

      if (form.status === 'billed_to_rental' && form.rentalId && !saved.rental_line_item_id) {
        await billTollFineToRental(organization.id, saved, form.rentalId)
      }

      if (shouldQueuePayable) {
        const preferredKeys =
          form.kind === 'toll'
            ? ['tolls', 'parking', 'other']
            : form.kind === 'parking_fine'
              ? ['fines', 'parking']
              : ['fines', 'tolls']
        const categoryId = resolveExpenseCategoryId(categories, preferredKeys)
        await createApBill.mutateAsync({
          vendorId: null,
          driverId: form.driverId || null,
          vehicleId: form.vehicleId,
          categoryId,
          tollFineId: saved.id,
          payeeName:
            form.authorityOrPlaza.trim() ||
            t('workspace.extra.opsFinancingDeep.defaultTollAuthorityPayee'),
          billNumber: form.referenceNumber.trim() || null,
          description,
          currency,
          issuedOn,
          dueOn: form.dueOn || issuedOn,
          totalMinor: amountMinor,
          notes: form.notes.trim() || null,
        })
        toast.success(
          existing
            ? t('workspace.extra.opsFinancingDeep.updatedAddedPayablesToast')
            : t('workspace.extra.opsFinancingDeep.loggedAddedPayablesToast'),
          t('workspace.extra.opsFinancingDeep.queuedInApUnpaidDesc', { description }),
        )
      } else {
        toast.success(
          existing
            ? t('workspace.extra.opsFinancingDeep.entryUpdatedToast')
            : t('workspace.extra.opsFinancingDeep.tollFineLoggedToast'),
          description,
        )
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
          title={t('workspace.extra.opsFinancingDeep.incidentContractMatchTitle')}
          description={t('workspace.extra.opsFinancingDeep.incidentContractMatchDesc')}
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field
              label={t('workspace.extra.opsFinancingDeep.vehicleLabel')}
              required
              className="sm:col-span-2"
            >
              <Select
                value={form.vehicleId}
                options={[
                  { value: '', label: t('workspace.extra.opsFinancingDeep.selectVehicleOption') },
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
                  void triggerAutoMatch(vehicleId, form.occurredAtLocal, rentals)
                }}
              />
            </Field>
            <Field label={t('workspace.extra.opsFinancingDeep.typeLabel')} required>
              <Select
                value={form.kind}
                options={TOLL_KIND_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value as TollFineKind }))}
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('workspace.extra.opsFinancingDeep.occurredAtLabel')} required>
              <Input
                type="datetime-local"
                value={form.occurredAtLocal}
                onChange={(e) => {
                  const occurredAtLocal = e.target.value
                  setForm((f) => ({ ...f, occurredAtLocal }))
                  void triggerAutoMatch(form.vehicleId, occurredAtLocal, vehicleRentals)
                }}
              />
            </Field>
            <Field label={t('workspace.extra.opsFinancingDeep.rentalContractLabel')}>
              <div className="flex items-center gap-2">
                <Select
                  containerClassName="min-w-0 flex-1"
                  value={form.rentalId}
                  options={[
                    { value: '', label: t('workspace.extra.opsFinancingDeep.unassignedOption') },
                    ...contractOptions.map((r) => ({
                      value: r.id,
                      label: `${r.reference} — ${r.customer_name}`,
                    })),
                  ]}
                  onChange={(e) => {
                    setMatchPromptHint(null)
                    setForm((f) => ({ ...f, rentalId: e.target.value }))
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  isLoading={vehicleRentalsQuery.isFetching}
                  onClick={() => void handleMatchClick()}
                >
                  <Sparkles className="size-3.5" aria-hidden="true" />
                  {t('workspace.extra.opsFinancingDeep.matchBtn')}
                </Button>
              </div>
              {matchPromptHint ? (
                <p className="text-ink-subtle mt-1 text-xs">{matchPromptHint}</p>
              ) : null}
            </Field>
          </div>

          {matchChecked || form.rentalId ? (
            <MatchedCustomerCard
              rental={matchCardState.rental}
              matchKind={matchCardState.matchKind}
              matchedMovement={movementMatch.movement}
              movementMatchKind={movementMatch.kind}
              isLoading={matchCardState.isLoading || vehicleMovementsQuery.isLoading}
              vehicleLabel={selectedVehicle?.registration_plate}
              occurredAtIso={occurredIso}
              alternateRentals={matchCardState.alternates}
              onSelectRental={(picked) => setSelectedCandidateId(picked.id)}
              showUseContractAction={matchCardState.matchKind === 'same_day' && !form.rentalId}
              onUseContract={(picked) => setForm((prev) => ({ ...prev, rentalId: picked.id }))}
            />
          ) : null}

          <div className="sm:max-w-sm">
            <Field label={t('workspace.extra.opsFinancingDeep.driverIfAssignedLabel')}>
              <Select
                value={form.driverId}
                options={[
                  { value: '', label: t('workspace.extra.opsFinancingDeep.noneOption') },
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
          title={t('workspace.extra.opsFinancingDeep.authorityAndAmountTitle')}
          description={t('workspace.extra.opsFinancingDeep.authorityAndAmountDesc')}
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field
              label={t('workspace.extra.opsFinancingDeep.amountCurrencyLabel', { currency })}
              required
            >
              <Input
                inputMode="decimal"
                prefix={getCurrencySymbol(currency, locale)}
                value={form.amount}
                onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                placeholder={formatCurrencyZeroPlaceholder(currency)}
              />
            </Field>
            <Field label={t('workspace.extra.opsFinancingDeep.statusLabel')} required>
              <Select
                value={form.status}
                options={TOLL_STATUS_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                onChange={(e) =>
                  setForm((f) => ({ ...f, status: e.target.value as TollFineStatus }))
                }
              />
            </Field>
            <Field label={t('workspace.extra.opsFinancingDeep.dueDateIfFineLabel')}>
              <Input
                type="date"
                value={form.dueOn}
                onChange={(e) => setForm((f) => ({ ...f, dueOn: e.target.value }))}
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('workspace.extra.opsFinancingDeep.authorityTollPlazaLabel')}>
              <Input
                maxLength={160}
                value={form.authorityOrPlaza}
                onChange={(e) => setForm((f) => ({ ...f, authorityOrPlaza: e.target.value }))}
                placeholder={t('workspace.extra.opsFinancingDeep.authorityPlaceholder')}
              />
            </Field>
            <Field label={t('workspace.extra.opsFinancingDeep.citationFastagLabel')}>
              <Input
                maxLength={80}
                value={form.referenceNumber}
                onChange={(e) => setForm((f) => ({ ...f, referenceNumber: e.target.value }))}
                placeholder="CH-2026-8831"
              />
            </Field>
          </div>

          {canCreatePayable && form.status !== 'paid_by_agency' && form.status !== 'waived' ? (
            existingPayable ? (
              <p className="bg-surface-muted border-line text-ink-muted rounded-md border px-3 py-2 text-xs">
                {t('workspace.extra.opsFinancingDeep.alreadyTrackedApPrefix')}
                <Link to={paths.payables} className="text-brand-700 font-medium hover:underline">
                  {t('workspace.extra.opsFinancingDeep.accountsPayableLink')}
                </Link>
                .
              </p>
            ) : (
              <label className="bg-surface-muted border-line flex items-start gap-2.5 rounded-md border p-3 text-[0.8125rem]">
                <input
                  type="checkbox"
                  checked={recordAsPayable}
                  onChange={(e) => setRecordAsPayable(e.target.checked)}
                  className="accent-brand-600 mt-0.5 size-4 rounded"
                />
                <span>
                  <span className="text-ink block font-medium">
                    {t('workspace.extra.opsFinancingDeep.unpaidShowInApLabel')}
                  </span>
                  <span className="text-ink-subtle text-xs">
                    {t('workspace.extra.opsFinancingDeep.unpaidShowInApHint')}
                  </span>
                </span>
              </label>
            )
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t('workspace.extra.opsFinancingDeep.descriptionNotesTitle')} />
        <CardBody className="space-y-4">
          <Field label={t('workspace.extra.opsFinancingDeep.descriptionLabel')} required>
            <Input
              maxLength={400}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder={t('workspace.extra.opsFinancingDeep.tollDescriptionPlaceholder')}
            />
          </Field>

          <Field label={t('workspace.extra.opsFinancingDeep.notesLabel')}>
            <Textarea
              rows={2}
              maxLength={1000}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder={t('workspace.extra.opsFinancingDeep.tollNotesPlaceholder')}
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
          {t('workspace.extra.opsFinancingDeep.cancelBtn')}
        </Button>
        <Button type="submit" variant="primary" isLoading={isSaving}>
          {existing
            ? t('workspace.extra.opsFinancingDeep.saveEntryBtn')
            : t('workspace.extra.opsFinancingDeep.saveTollFineBtn')}
        </Button>
      </div>
    </form>
  )
}

export function TollFineFormPage() {
  const { t } = useAppTranslation()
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
          {t('workspace.extra.opsFinancingDeep.tollsBackLink')}
        </Link>
        <Card>
          <CardBody>
            <ErrorState
              error={recordQuery.error}
              title={t('workspace.extra.opsFinancingDeep.tollLoadError')}
              onRetry={() => void recordQuery.refetch()}
            />
            <div className="mt-4">
              <Button variant="secondary" onClick={() => void navigate(paths.tollsFines)}>
                {t('workspace.extra.opsFinancingDeep.backToTollsBtn')}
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
          {t('workspace.extra.opsFinancingDeep.tollsBackLink')}
        </Link>
      </div>

      <PageHeader
        title={
          existing
            ? t('workspace.extra.opsFinancingDeep.editTollTitle')
            : t('workspace.extra.opsFinancingDeep.logTollTitle')
        }
        description={t('workspace.extra.opsFinancingDeep.tollFormDesc')}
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
