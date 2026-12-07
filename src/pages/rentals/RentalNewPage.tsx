import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, Check, TriangleAlert, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'

import { paths, rentalDetailPath } from '@/app/routes/paths'
import {
  Alert,
  Button,
  ButtonLink,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  PageHeader,
  Select,
  Textarea,
  useToast,
} from '@/components/ui'
import { DriverLicenceBadge } from '@/features/customers/components/CustomerBadges'
import { recordPayment } from '@/features/rentals/api'
import { AddChargeForm } from '@/features/rentals/components/AddChargeForm'
import { CustomerPicker } from '@/features/rentals/components/CustomerPicker'
import { QuoteSummary } from '@/features/rentals/components/QuoteSummary'
import { VehiclePicker } from '@/features/rentals/components/VehiclePicker'
import {
  baseRentalLine,
  billableDays,
  describeDayRounding,
  formatTaxRate,
  parseTaxRatePercent,
  quoteFromLines,
  type QuoteLine,
} from '@/features/rentals/pricing'
import {
  invalidateRentals,
  useAvailableVehicles,
  useCreateRental,
  usePeriodConflicts,
} from '@/features/rentals/queries'
import { PAYMENT_METHOD_OPTIONS } from '@/features/rentals/schemas'
import { useVehicle } from '@/features/vehicles/queries'
import { useOrganizationSettings } from '@/features/workspace/useOrganizationSettings'
import { useComplianceOptions } from '@/features/workspace/useOrganizationSettings'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { formatDateTime } from '@/lib/datetime/format'
import {
  addDaysInTimeZone,
  fromDateTimeLocalValue,
  toDateTimeLocalValue,
} from '@/lib/datetime/timezone'
import { isAgencyTaxEnabled, resolveDefaultTaxLabel, shouldSplitIndiaGst } from '@/lib/money/tax'
import { formatMoney, minorToDecimalString, parseMoneyToMinor } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import { cn } from '@/lib/utils/cn'
import type { CustomerDirectoryEntry, PaymentMethod, VehicleFleetEntry } from '@/types/database'

/**
 * Writing a new rental.
 *
 * The order of the steps is the order the facts actually depend on each other:
 * the period decides which vehicles are free, the vehicle sets the rate, the
 * people decide who may drive, and only then is there something to price. A
 * single long form would let somebody pick a car before saying when they want
 * it, and then quietly take it away again.
 */

type Step = 'period' | 'vehicle' | 'people' | 'pricing' | 'review'

interface Prefill {
  readonly vehicleId: string | null
  readonly startsAt: Date | null
  readonly endsAt: Date | null
}

/**
 * Context handed over from the Calendar.
 *
 * Only a vehicle id and two timestamps travel — nothing about a customer — and
 * every one of them is treated as a suggestion. The period is re-validated
 * here, the vehicle has to survive the same availability check any other choice
 * would, and if it does not the flow says so rather than booking something the
 * database would refuse.
 */
function readPrefill(params: URLSearchParams): Prefill {
  const parse = (value: string | null): Date | null => {
    if (!value) return null
    const instant = new Date(value)
    return Number.isNaN(instant.getTime()) ? null : instant
  }

  const startsAt = parse(params.get('from'))
  const endsAt = parse(params.get('to'))
  const isValidPeriod = startsAt !== null && endsAt !== null && endsAt > startsAt

  return {
    vehicleId: params.get('vehicle'),
    startsAt: isValidPeriod ? startsAt : null,
    endsAt: isValidPeriod ? endsAt : null,
  }
}

const STEPS: ReadonlyArray<{ key: Step; label: string; hint: string }> = [
  { key: 'period', label: 'Period', hint: 'When the vehicle goes out and comes back' },
  { key: 'vehicle', label: 'Vehicle', hint: 'What is free for those dates' },
  { key: 'people', label: 'People', hint: 'Who is renting and who is driving' },
  { key: 'pricing', label: 'Pricing', hint: 'What the customer is charged' },
  { key: 'review', label: 'Review', hint: 'Check it, then book it' },
]

export function RentalNewPage() {
  const organization = useOrganization()
  const canRecordPayment = usePermission('payments.create')
  const queryClient = useQueryClient()
  const compliance = useComplianceOptions()
  const settingsQuery = useOrganizationSettings()
  const navigate = useNavigate()
  const toast = useToast()
  const createRental = useCreateRental()

  const zone = organization.time_zone
  const locale = organization.locale
  const currency = organization.default_currency

  const [searchParams] = useSearchParams()
  const [prefill] = useState<Prefill>(() => readPrefill(searchParams))

  // Arriving from the board with a slot chosen, the period is already answered,
  // so the flow opens on the vehicle — where its availability is re-checked.
  const [step, setStep] = useState<Step>(prefill.startsAt ? 'vehicle' : 'period')

  // Sensible opening dates: tomorrow morning, back three days later. Typed in
  // the agency's own zone, which is the only zone the desk thinks in.
  const [startsAtLocal, setStartsAtLocal] = useState(() =>
    prefill.startsAt
      ? toDateTimeLocalValue(prefill.startsAt, zone)
      : toDateTimeLocalValue(addDaysInTimeZone(new Date(), zone, 1), zone)
          .slice(0, 11)
          .concat('09:00'),
  )
  const [endsAtLocal, setEndsAtLocal] = useState(() =>
    prefill.endsAt
      ? toDateTimeLocalValue(prefill.endsAt, zone)
      : toDateTimeLocalValue(addDaysInTimeZone(new Date(), zone, 4), zone)
          .slice(0, 11)
          .concat('09:00'),
  )
  const [pickupLocation, setPickupLocation] = useState('')
  const [returnLocation, setReturnLocation] = useState('')

  const [vehicle, setVehicle] = useState<VehicleFleetEntry | null>(null)
  const [renter, setRenter] = useState<CustomerDirectoryEntry | null>(null)
  const [primaryDriver, setPrimaryDriver] = useState<CustomerDirectoryEntry | null>(null)
  const [additionalDrivers, setAdditionalDrivers] = useState<CustomerDirectoryEntry[]>([])

  const [dailyRate, setDailyRate] = useState('')
  const [deposit, setDeposit] = useState('')
  const [taxPercent, setTaxPercent] = useState('')
  const [taxLabel, setTaxLabel] = useState('')
  const [extraLines, setExtraLines] = useState<QuoteLine[]>([])
  const [notes, setNotes] = useState('')
  const [advanceAmount, setAdvanceAmount] = useState('')
  const [advanceMethod, setAdvanceMethod] = useState<PaymentMethod>('cash')
  const [advanceReference, setAdvanceReference] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [hasTouchedRate, setHasTouchedRate] = useState(false)
  const [hasTouchedDeposit, setHasTouchedDeposit] = useState(false)
  const [hasTouchedTax, setHasTouchedTax] = useState(false)
  const [ackExpiredVehicle, setAckExpiredVehicle] = useState(false)
  const [prefillResolved, setPrefillResolved] = useState(prefill.vehicleId === null)

  const startsAt = useMemo(() => fromDateTimeLocalValue(startsAtLocal, zone), [startsAtLocal, zone])
  const endsAt = useMemo(() => fromDateTimeLocalValue(endsAtLocal, zone), [endsAtLocal, zone])
  const periodIsValid = Boolean(startsAt && endsAt && endsAt > startsAt)

  const settings = settingsQuery.data
  const taxEnabled = isAgencyTaxEnabled(settings)

  // Agency defaults fill the fields until somebody types over them. Following
  // the source afterwards would overwrite a deliberate figure.
  if (settings && !hasTouchedDeposit && deposit === '' && settings.default_deposit_minor > 0) {
    setDeposit(minorToDecimalString(settings.default_deposit_minor, currency))
  }
  if (settings && !hasTouchedTax && taxPercent === '' && taxEnabled && settings.tax_rate_bps > 0) {
    setTaxPercent(String(settings.tax_rate_bps / 100))
    setTaxLabel(resolveDefaultTaxLabel(organization.country_code, settings.tax_label))
  }
  if (vehicle && !hasTouchedRate && dailyRate === '') {
    setDailyRate(minorToDecimalString(vehicle.daily_rate_minor, currency))
  }

  const days = periodIsValid && startsAt && endsAt ? billableDays(startsAt, endsAt) : 0
  const dailyRateMinor = parseMoneyToMinor(dailyRate || '0', currency) ?? 0
  const depositMinor = parseMoneyToMinor(deposit || '0', currency) ?? 0
  const taxRateBps = taxEnabled || hasTouchedTax ? (parseTaxRatePercent(taxPercent) ?? 0) : 0

  const lines = useMemo<QuoteLine[]>(
    () =>
      days > 0 && dailyRateMinor > 0
        ? [baseRentalLine(days, dailyRateMinor), ...extraLines]
        : [...extraLines],
    [days, dailyRateMinor, extraLines],
  )

  const quote = useMemo(
    () => quoteFromLines(lines, currency, taxRateBps),
    [lines, currency, taxRateBps],
  )

  const trimmedAdvance = advanceAmount.trim()
  const parsedAdvanceMinor = trimmedAdvance === '' ? 0 : parseMoneyToMinor(trimmedAdvance, currency)
  const advanceError =
    trimmedAdvance === ''
      ? null
      : parsedAdvanceMinor === null || parsedAdvanceMinor <= 0
        ? 'Enter an advance above zero, or clear the field.'
        : parsedAdvanceMinor > quote.totalMinor
          ? 'Advance cannot exceed the rental total.'
          : null
  const advanceMinor = advanceError === null && parsedAdvanceMinor ? parsedAdvanceMinor : 0
  const advanceMethodLabel =
    PAYMENT_METHOD_OPTIONS.find((option) => option.value === advanceMethod)?.label ?? advanceMethod

  /**
   * Resolving a vehicle handed over by the Calendar.
   *
   * The id is checked against `vehicles_available_between()` for the period
   * actually in the form — not the one that was in the link — so a car taken by
   * somebody else in the meantime is not silently pre-selected. Applied once;
   * afterwards the desk's own choice stands.
   */
  const prefillAvailability = useAvailableVehicles(
    prefill.vehicleId && periodIsValid && startsAt ? startsAt.toISOString() : null,
    prefill.vehicleId && periodIsValid && endsAt ? endsAt.toISOString() : null,
  )
  // Fetched by id rather than looked for in a page of the fleet: an agency with
  // more than a hundred vehicles would otherwise be told a perfectly free car
  // was no longer available, purely because it was not on the first page.
  const prefillVehicle = useVehicle(prefill.vehicleId ?? undefined)

  if (
    !prefillResolved &&
    prefill.vehicleId &&
    prefillAvailability.data !== undefined &&
    (prefillVehicle.data !== undefined || prefillVehicle.isError)
  ) {
    setPrefillResolved(true)
    if (prefillAvailability.data.includes(prefill.vehicleId) && prefillVehicle.data) {
      setVehicle(prefillVehicle.data)
    }
  }

  const prefillVehicleLost =
    prefillResolved && prefill.vehicleId !== null && vehicle === null && step === 'vehicle'

  const conflictsQuery = usePeriodConflicts(
    vehicle?.vehicle_id ?? null,
    startsAt?.toISOString() ?? null,
    endsAt?.toISOString() ?? null,
  )
  const conflicts = conflictsQuery.data ?? []

  const todayIso = new Date().toISOString().slice(0, 10)
  const vehicleExpiredAlerts = vehicle
    ? [
        vehicle.insurance_expires_on && vehicle.insurance_expires_on < todayIso
          ? `Insurance expired on ${vehicle.insurance_expires_on}`
          : null,
        vehicle.inspection_expires_on && vehicle.inspection_expires_on < todayIso
          ? `Inspection expired on ${vehicle.inspection_expires_on}`
          : null,
        vehicle.registration_expires_on && vehicle.registration_expires_on < todayIso
          ? `Registration expired on ${vehicle.registration_expires_on}`
          : null,
      ].filter((item): item is string => item !== null)
    : []

  const minDriverAge = settings?.minimum_driver_age ?? 18
  const driverAge = (dob: string | null | undefined): number | null => {
    if (!dob) return null
    const parsed = new Date(`${dob}T00:00:00Z`)
    if (Number.isNaN(parsed.getTime())) return null
    const now = new Date()
    let age = now.getUTCFullYear() - parsed.getUTCFullYear()
    const mDiff = now.getUTCMonth() - parsed.getUTCMonth()
    if (mDiff < 0 || (mDiff === 0 && now.getUTCDate() < parsed.getUTCDate())) {
      age -= 1
    }
    return age
  }
  const renterAge = driverAge(renter?.date_of_birth)
  const primaryDriverAge = driverAge(primaryDriver?.date_of_birth)
  const underageIssues = [
    renterAge !== null && renterAge < minDriverAge
      ? `${renter?.display_name ?? 'Renter'} is ${renterAge} years old (minimum required age is ${minDriverAge}).`
      : null,
    primaryDriverAge !== null &&
    primaryDriverAge < minDriverAge &&
    primaryDriver?.customer_id !== renter?.customer_id
      ? `${primaryDriver?.display_name ?? 'Primary driver'} is ${primaryDriverAge} years old (minimum required age is ${minDriverAge}).`
      : null,
  ].filter((item): item is string => item !== null)

  const canLeavePeriod = periodIsValid
  const canLeaveVehicle =
    vehicle !== null && (vehicleExpiredAlerts.length === 0 || ackExpiredVehicle)
  const canLeavePeople = renter !== null && primaryDriver !== null && underageIssues.length === 0
  const canLeavePricing = quote.totalMinor >= 0 && days > 0 && advanceError === null

  const stepIndex = STEPS.findIndex((entry) => entry.key === step)

  const goNext = () => {
    const next = STEPS[stepIndex + 1]
    if (next) setStep(next.key)
  }
  const goBack = () => {
    const previous = STEPS[stepIndex - 1]
    if (previous) setStep(previous.key)
  }

  const submit = async (confirm: boolean) => {
    if (!startsAt || !endsAt || !vehicle || !renter || !primaryDriver || advanceError !== null) {
      return
    }

    setIsSubmitting(true)
    try {
      const rental = await createRental.mutateAsync({
        vehicleId: vehicle.vehicle_id,
        customerId: renter.customer_id,
        primaryDriverId: primaryDriver.customer_id,
        additionalDriverIds: additionalDrivers.map((driver) => driver.customer_id),
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        pickupLocation: pickupLocation.trim() || null,
        returnLocation: returnLocation.trim() || null,
        currency,
        dailyRateMinor,
        billableDays: days,
        depositMinor,
        taxRateBps,
        taxLabel: taxLabel.trim() || null,
        notes: notes.trim() || null,
        lines,
        confirm,
      })

      if (canRecordPayment && advanceMinor > 0) {
        try {
          await recordPayment({
            rentalId: rental.id,
            amountMinor: advanceMinor,
            direction: 'inbound',
            purpose: 'rental_charge',
            method: advanceMethod,
            paidAt: new Date().toISOString(),
            reference: advanceReference.trim() || null,
            notes: 'Advance payment recorded at booking',
          })
          await invalidateRentals(queryClient, organization.id)
          toast.success(
            confirm ? 'Reservation confirmed' : 'Draft saved',
            `${confirm ? `${vehicle.registration_plate} is held for ${renter.display_name}.` : 'Saved as draft.'} ${formatMoney(advanceMinor, currency, { locale })} advance recorded.`,
          )
        } catch (advanceFailure) {
          toast.error(
            'Booking saved, advance not recorded',
            `${toErrorMessage(advanceFailure)} Record it from the Money card on this rental.`,
          )
        }
      } else {
        toast.success(
          confirm ? 'Reservation confirmed' : 'Draft saved',
          confirm
            ? `${vehicle.registration_plate} is held for ${renter.display_name}.`
            : 'The vehicle is not held until you confirm this contract.',
        )
      }

      void navigate(rentalDetailPath(rental.id))
    } catch (error) {
      toast.error('Could not book this', toErrorMessage(error))
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="New rental"
        description="Choose dates, vehicle, people, and pricing."
        actions={
          <ButtonLink variant="ghost" leadingIcon={<X />} to={paths.rentals}>
            Cancel
          </ButtonLink>
        }
      />

      <ol className="flex flex-wrap gap-1.5">
        {STEPS.map((entry, index) => {
          const isCurrent = entry.key === step
          const isDone = index < stepIndex

          return (
            <li key={entry.key}>
              <button
                type="button"
                onClick={() => (index <= stepIndex ? setStep(entry.key) : undefined)}
                disabled={index > stepIndex}
                aria-current={isCurrent ? 'step' : undefined}
                className={cn(
                  'flex items-center gap-2 rounded-full border px-3 py-1.5 text-[0.75rem] transition-colors',
                  isCurrent
                    ? 'border-brand-400 bg-brand-50 text-brand-700 font-medium'
                    : isDone
                      ? 'border-line text-ink-muted hover:border-line-strong'
                      : 'border-line text-ink-subtle cursor-not-allowed',
                )}
              >
                {isDone ? (
                  <Check className="size-3" aria-hidden="true" />
                ) : (
                  <span data-numeric="">{index + 1}</span>
                )}
                {entry.label}
              </button>
            </li>
          )
        })}
      </ol>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          {step === 'period' ? (
            <Card>
              <CardHeader title="Period" description="Agency local time." />
              <CardBody className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Collection" required>
                    <Input
                      type="datetime-local"
                      value={startsAtLocal}
                      onChange={(event) => setStartsAtLocal(event.target.value)}
                    />
                  </Field>
                  <Field
                    label="Return"
                    required
                    {...(periodIsValid
                      ? {}
                      : { error: 'The return must be after the collection.' })}
                  >
                    <Input
                      type="datetime-local"
                      value={endsAtLocal}
                      onChange={(event) => setEndsAtLocal(event.target.value)}
                    />
                  </Field>
                </div>

                {periodIsValid && startsAt && endsAt ? (
                  <p className="text-ink-muted text-[0.8125rem]">
                    {describeDayRounding(startsAt, endsAt)}
                  </p>
                ) : null}

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Collected from" hint="Leave blank for your usual desk.">
                    <Input
                      value={pickupLocation}
                      onChange={(event) => setPickupLocation(event.target.value)}
                      maxLength={160}
                      placeholder="Airport terminal 1"
                    />
                  </Field>
                  <Field label="Returned to">
                    <Input
                      value={returnLocation}
                      onChange={(event) => setReturnLocation(event.target.value)}
                      maxLength={160}
                      placeholder="Same as collection"
                    />
                  </Field>
                </div>
              </CardBody>
            </Card>
          ) : null}

          {step === 'vehicle' ? (
            <Card>
              <CardHeader
                title="Vehicle"
                description="Available for these dates."
                actions={
                  <Button variant="ghost" size="sm" onClick={() => setStep('period')}>
                    Change dates
                  </Button>
                }
              />
              <CardBody className="space-y-3">
                {startsAt && endsAt ? (
                  <p className="border-line bg-surface-muted text-ink-muted rounded-md border px-3 py-2 text-[0.8125rem]">
                    <span className="text-ink font-medium">
                      {formatDateTime(startsAt, { locale, timeZone: zone })} →{' '}
                      {formatDateTime(endsAt, { locale, timeZone: zone })}
                    </span>{' '}
                    · {describeDayRounding(startsAt, endsAt)}
                  </p>
                ) : null}
                {prefillVehicleLost ? (
                  <Alert tone="caution" title="That vehicle is no longer free">
                    Somebody has booked it for this period since the board was drawn. Choose another
                    vehicle, or change the dates.
                  </Alert>
                ) : null}

                <VehiclePicker
                  from={startsAt?.toISOString() ?? null}
                  to={endsAt?.toISOString() ?? null}
                  selectedId={vehicle?.vehicle_id ?? null}
                  onSelect={(nextVehicle) => {
                    setVehicle(nextVehicle)
                    setAckExpiredVehicle(false)
                  }}
                  locale={locale}
                />

                {vehicleExpiredAlerts.length > 0 ? (
                  <Alert tone="critical" title="Vehicle compliance alert">
                    <div className="space-y-2">
                      <p>
                        {vehicleExpiredAlerts.join(' · ')}. Renew before dispatch or confirm if you
                        still want to book this vehicle.
                      </p>
                      <label className="text-ink flex items-center gap-2 text-[0.8125rem] font-medium">
                        <input
                          type="checkbox"
                          checked={ackExpiredVehicle}
                          onChange={(event) => setAckExpiredVehicle(event.target.checked)}
                          className="accent-brand-600 size-4 rounded"
                        />
                        I acknowledge the expired compliance record and want to continue
                      </label>
                    </div>
                  </Alert>
                ) : null}
              </CardBody>
            </Card>
          ) : null}

          {step === 'people' ? (
            <div className="space-y-4">
              <Card>
                <CardHeader title="Renter" description="Contract holder and payer." />
                <CardBody className="space-y-3">
                  {renter ? (
                    <SelectedPerson
                      customer={renter}
                      onClear={() => setRenter(null)}
                      compliance={compliance}
                    />
                  ) : (
                    <CustomerPicker
                      selectedIds={[]}
                      compliance={compliance}
                      onSelect={(customer) => {
                        setRenter(customer)
                        // Most of the time the renter drives. Offering that as
                        // the default saves a search and stays overridable.
                        if (!primaryDriver) setPrimaryDriver(customer)
                      }}
                    />
                  )}
                </CardBody>
              </Card>

              <Card>
                <CardHeader title="Primary driver" description="Driver taking the keys." />
                <CardBody className="space-y-3">
                  {primaryDriver ? (
                    <SelectedPerson
                      customer={primaryDriver}
                      onClear={() => setPrimaryDriver(null)}
                      compliance={compliance}
                      showLicence
                    />
                  ) : (
                    <CustomerPicker
                      selectedIds={[]}
                      compliance={compliance}
                      showLicence
                      onSelect={setPrimaryDriver}
                    />
                  )}
                </CardBody>
              </Card>

              <Card>
                <CardHeader title="Additional drivers" description="Other authorised drivers." />
                <CardBody className="space-y-3">
                  {additionalDrivers.length > 0 ? (
                    <ul className="space-y-2">
                      {additionalDrivers.map((driver) => (
                        <li key={driver.customer_id}>
                          <SelectedPerson
                            customer={driver}
                            compliance={compliance}
                            showLicence
                            onClear={() =>
                              setAdditionalDrivers((current) =>
                                current.filter((entry) => entry.customer_id !== driver.customer_id),
                              )
                            }
                          />
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  <CustomerPicker
                    selectedIds={additionalDrivers.map((driver) => driver.customer_id)}
                    compliance={compliance}
                    showLicence
                    onSelect={(customer) =>
                      setAdditionalDrivers((current) =>
                        current.some((entry) => entry.customer_id === customer.customer_id) ||
                        customer.customer_id === primaryDriver?.customer_id
                          ? current
                          : [...current, customer],
                      )
                    }
                  />
                </CardBody>
              </Card>

              {underageIssues.length > 0 ? (
                <Alert tone="critical" title="Minimum age requirement not met">
                  <ul className="list-disc ps-4">
                    {underageIssues.map((msg) => (
                      <li key={msg}>{msg}</li>
                    ))}
                  </ul>
                </Alert>
              ) : null}
            </div>
          ) : null}

          {step === 'pricing' ? (
            <Card>
              <CardHeader title="Pricing" description="Daily rate, deposit, tax, and extras." />
              <CardBody className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label="Daily rate" required>
                    <Input
                      value={dailyRate}
                      inputMode="decimal"
                      onChange={(event) => {
                        setHasTouchedRate(true)
                        setDailyRate(event.target.value)
                      }}
                    />
                  </Field>
                  <Field label="Deposit" hint="Held, then returned. Never counted as revenue.">
                    <Input
                      value={deposit}
                      inputMode="decimal"
                      onChange={(event) => {
                        setHasTouchedDeposit(true)
                        setDeposit(event.target.value)
                      }}
                    />
                  </Field>
                  {taxEnabled ? (
                    <Field label="Tax rate" hint={`Applied as ${formatTaxRate(taxRateBps)}.`}>
                      <Input
                        value={taxPercent}
                        inputMode="decimal"
                        placeholder="0"
                        onChange={(event) => {
                          setHasTouchedTax(true)
                          setTaxPercent(event.target.value)
                        }}
                      />
                    </Field>
                  ) : null}
                </div>

                {taxEnabled ? (
                  <Field
                    label="What the tax is called"
                    hint={
                      shouldSplitIndiaGst({
                        countryCode: organization.country_code,
                        taxLabel: taxLabel || settings?.tax_label || 'GST',
                      })
                        ? 'Splits automatically into CGST and SGST on the quote and contract.'
                        : 'Printed on the contract, e.g. VAT or GST.'
                    }
                  >
                    <Input
                      value={taxLabel}
                      onChange={(event) => setTaxLabel(event.target.value)}
                      maxLength={40}
                    />
                  </Field>
                ) : null}

                <AddChargeForm
                  currency={currency}
                  locale={locale}
                  maxDiscountMinor={Math.max(
                    quote.subtotalMinor + quote.extrasMinor - quote.discountMinor,
                    0,
                  )}
                  onAdd={(line) => setExtraLines((current) => [...current, line])}
                />

                {quote.totalMinor < 0 ? (
                  <Alert tone="critical" title="Quote total cannot be negative">
                    Discounts currently exceed total charges. Remove or reduce the discount to
                    continue.
                  </Alert>
                ) : null}

                {canRecordPayment ? (
                  <div className="border-line bg-surface-muted space-y-3 rounded-lg border p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-ink flex items-center gap-2 text-[0.875rem] font-semibold">
                          <span>Advance</span>
                          <span className="border-brand-200 bg-brand-50 text-brand-800 rounded-full border px-2 py-0.5 text-xs font-medium">
                            Optional
                          </span>
                        </p>
                        <p className="text-ink-subtle text-[0.75rem]">
                          Deducted immediately from the balance due. Leave blank if paid later.
                        </p>
                      </div>
                      {quote.totalMinor > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setAdvanceAmount(minorToDecimalString(quote.totalMinor, currency))
                            }
                            className="border-line bg-surface text-ink hover:border-brand-500 hover:text-brand-700 rounded-full border px-2.5 py-0.5 text-[0.75rem] font-medium transition-colors"
                          >
                            Pay full total
                          </button>
                          {advanceAmount ? (
                            <button
                              type="button"
                              onClick={() => {
                                setAdvanceAmount('')
                                setAdvanceReference('')
                              }}
                              className="text-ink-subtle hover:text-ink px-1.5 py-0.5 text-[0.75rem]"
                            >
                              Clear
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    <div className="grid gap-3 sm:grid-cols-3">
                      <Field label="Advance" {...(advanceError ? { error: advanceError } : {})}>
                        <Input
                          value={advanceAmount}
                          inputMode="decimal"
                          placeholder="0.00"
                          onChange={(event) => setAdvanceAmount(event.target.value)}
                        />
                      </Field>
                      <Field label="Method">
                        <Select
                          value={advanceMethod}
                          onChange={(event) =>
                            setAdvanceMethod(event.target.value as PaymentMethod)
                          }
                          options={PAYMENT_METHOD_OPTIONS}
                        />
                      </Field>
                      <Field label="Receipt / reference">
                        <Input
                          value={advanceReference}
                          maxLength={80}
                          placeholder="UPI, receipt, UTR…"
                          onChange={(event) => setAdvanceReference(event.target.value)}
                        />
                      </Field>
                    </div>
                  </div>
                ) : null}

                <Field label="Notes" hint="Anything the desk should know. Printed on the contract.">
                  <Textarea
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    rows={3}
                    maxLength={4000}
                  />
                </Field>
              </CardBody>
            </Card>
          ) : null}

          {step === 'review' ? (
            <Card>
              <CardHeader title="Review" description="Confirm contract details." />
              <CardBody className="space-y-4">
                <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                  <Detail label="Collection">
                    {startsAt ? formatDateTime(startsAt, { locale, timeZone: zone }) : '—'}
                  </Detail>
                  <Detail label="Return">
                    {endsAt ? formatDateTime(endsAt, { locale, timeZone: zone }) : '—'}
                  </Detail>
                  <Detail label="Vehicle">
                    {vehicle
                      ? `${vehicle.make} ${vehicle.model} · ${vehicle.registration_plate}`
                      : '—'}
                  </Detail>
                  <Detail label="Days charged">{days}</Detail>
                  <Detail label="Renter">{renter?.display_name ?? '—'}</Detail>
                  <Detail label="Primary driver">{primaryDriver?.display_name ?? '—'}</Detail>
                  {additionalDrivers.length > 0 ? (
                    <Detail label="Also driving">
                      {additionalDrivers.map((driver) => driver.display_name).join(', ')}
                    </Detail>
                  ) : null}
                  {advanceMinor > 0 ? (
                    <Detail label="Advance paid now">
                      {formatMoney(advanceMinor, currency, { locale })} via {advanceMethodLabel}
                      {advanceReference.trim() ? ` · ${advanceReference.trim()}` : ''}
                    </Detail>
                  ) : null}
                </dl>

                {conflicts.length > 0 ? (
                  <Alert tone="critical" title="This vehicle is committed elsewhere">
                    {conflicts.map((conflict) => (
                      <p key={conflict.rental_id}>
                        {conflict.reference} holds it from{' '}
                        {formatDateTime(new Date(conflict.starts_at), { locale, timeZone: zone })}{' '}
                        to {formatDateTime(new Date(conflict.ends_at), { locale, timeZone: zone })}.
                      </p>
                    ))}
                  </Alert>
                ) : null}

                <Alert tone="info" title="Confirming holds the vehicle">
                  A draft reserves nothing. The moment you confirm, this vehicle is held for these
                  dates and cannot be booked by anyone else.
                </Alert>
              </CardBody>
            </Card>
          ) : null}

          <div className="hidden flex-wrap items-center justify-between gap-3 lg:flex">
            <Button
              variant="ghost"
              leadingIcon={<ArrowLeft />}
              onClick={goBack}
              disabled={stepIndex === 0}
            >
              Back
            </Button>

            {step === 'review' ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  onClick={() => void submit(false)}
                  isLoading={isSubmitting || createRental.isPending}
                >
                  Save as draft
                </Button>
                <Button
                  variant="primary"
                  leadingIcon={<Check />}
                  onClick={() => void submit(true)}
                  isLoading={isSubmitting || createRental.isPending}
                >
                  Confirm reservation
                </Button>
              </div>
            ) : (
              <Button
                variant="primary"
                trailingIcon={<ArrowRight />}
                onClick={goNext}
                disabled={
                  (step === 'period' && !canLeavePeriod) ||
                  (step === 'vehicle' && !canLeaveVehicle) ||
                  (step === 'people' && !canLeavePeople) ||
                  (step === 'pricing' && !canLeavePricing)
                }
              >
                Continue
              </Button>
            )}
          </div>
        </div>

        <aside className="min-w-0 space-y-4">
          <Card>
            <CardHeader title="Quote" />
            <CardBody>
              {days > 0 ? (
                <QuoteSummary
                  quote={quote}
                  locale={locale}
                  depositMinor={depositMinor}
                  advanceMinor={advanceMinor}
                  taxLabel={taxLabel || settings?.tax_label || null}
                  countryCode={organization.country_code}
                  onRemoveLine={(index) =>
                    setExtraLines((current) =>
                      current.filter((_, position) => position !== index - 1),
                    )
                  }
                  // The hire itself is derived from the period and the rate;
                  // removing it by hand would leave a contract that charges for
                  // extras and nothing for the car.
                  isRemovable={(index) => index > 0}
                />
              ) : (
                <p className="text-ink-subtle text-[0.8125rem]">
                  Set the period and the daily rate to see what this contract comes to.
                </p>
              )}
            </CardBody>
          </Card>

          {vehicle ? (
            <Card>
              <CardHeader title="Chosen vehicle" />
              <CardBody className="space-y-1">
                <p className="text-ink text-[0.875rem] font-medium">
                  {vehicle.make} {vehicle.model}
                </p>
                <p className="identifier text-ink-subtle text-[0.75rem]">
                  {vehicle.registration_plate}
                </p>
                <p className="text-ink-muted text-[0.75rem]">
                  Listed at {formatMoney(vehicle.daily_rate_minor, vehicle.currency, { locale })} a
                  day
                </p>
              </CardBody>
            </Card>
          ) : null}

          {primaryDriver ? (
            <Card>
              <CardHeader title="Driving" />
              <CardBody className="space-y-2">
                <p className="text-ink text-[0.875rem] font-medium">{primaryDriver.display_name}</p>
                <DriverLicenceBadge customer={primaryDriver} compliance={compliance} />
                {!primaryDriver.has_driver_license ? (
                  <p className="text-ink-muted flex items-start gap-1.5 text-[0.75rem]">
                    <TriangleAlert
                      className="text-caution-600 mt-0.5 size-3 shrink-0"
                      aria-hidden="true"
                    />
                    You can still book this, but record a licence before handing over the keys.
                  </p>
                ) : null}
              </CardBody>
            </Card>
          ) : null}
        </aside>
      </div>

      <div className="border-line bg-surface/95 sticky bottom-0 z-30 -mx-4 flex items-center justify-between gap-2 border-t px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md sm:-mx-6 sm:px-6 lg:hidden">
        <Button
          variant="ghost"
          leadingIcon={<ArrowLeft />}
          onClick={goBack}
          disabled={stepIndex === 0}
        >
          Back
        </Button>

        {step === 'review' ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void submit(false)}
              isLoading={isSubmitting || createRental.isPending}
            >
              Save draft
            </Button>
            <Button
              variant="primary"
              leadingIcon={<Check />}
              onClick={() => void submit(true)}
              isLoading={isSubmitting || createRental.isPending}
            >
              Confirm
            </Button>
          </div>
        ) : (
          <Button
            variant="primary"
            className="min-w-[8rem]"
            trailingIcon={<ArrowRight />}
            onClick={goNext}
            disabled={
              (step === 'period' && !canLeavePeriod) ||
              (step === 'vehicle' && !canLeaveVehicle) ||
              (step === 'people' && !canLeavePeople) ||
              (step === 'pricing' && !canLeavePricing)
            }
          >
            Continue
          </Button>
        )}
      </div>
    </div>
  )
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-ink-subtle text-[0.75rem]">{label}</dt>
      <dd className="text-ink mt-0.5 text-[0.8125rem]">{children}</dd>
    </div>
  )
}

function SelectedPerson({
  customer,
  onClear,
  compliance,
  showLicence = false,
}: {
  customer: CustomerDirectoryEntry
  onClear: () => void
  compliance: ReturnType<typeof useComplianceOptions>
  showLicence?: boolean
}) {
  return (
    <div className="border-line flex items-center gap-3 rounded-md border px-3 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="text-ink truncate text-[0.8125rem] font-medium">{customer.display_name}</p>
        <p className="text-ink-subtle truncate text-[0.75rem]">
          {[customer.city, customer.country_code].filter(Boolean).join(', ') ||
            'No address on file'}
        </p>
      </div>
      {showLicence ? <DriverLicenceBadge customer={customer} compliance={compliance} /> : null}
      <Button variant="ghost" size="sm" onClick={onClear} aria-label="Choose someone else">
        <X className="size-3.5" aria-hidden="true" />
      </Button>
    </div>
  )
}
