import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, Check, Plus, TriangleAlert, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'

import { paths, rentalDetailPath } from '@/app/routes/paths'
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  Select,
  Textarea,
  useToast,
} from '@/components/ui'
import { DRIVER_TYPE_LABELS, driverLicenseBadge } from '@/features/drivers/domain'
import { useDriverConflicts } from '@/features/drivers/queries'
import {
  setRentalCommission,
  updateRentalAgreementMeta,
  recordPayment,
} from '@/features/rentals/api'
import { AddChargeForm } from '@/features/rentals/components/AddChargeForm'
import { AgreementMetaFields } from '@/features/rentals/components/AgreementMetaFields'
import { CommissionFields } from '@/features/rentals/components/CommissionFields'
import {
  type AgreementMetaDraft,
  type CommissionDraftState,
  computeCommissionBreakdown,
  emptyAgreementMetaDraft,
  emptyCommissionDraft,
} from '@/features/rentals/commission'
import { CustomerPicker } from '@/features/rentals/components/CustomerPicker'
import { DriverPicker } from '@/features/rentals/components/DriverPicker'
import { GracePeriodField } from '@/features/rentals/components/GracePeriodField'
import { QuickCustomerDialog } from '@/features/rentals/components/QuickCustomerDialog'
import { QuickDriverDialog } from '@/features/rentals/components/QuickDriverDialog'
import { QuoteSummary } from '@/features/rentals/components/QuoteSummary'
import { VehiclePicker } from '@/features/rentals/components/VehiclePicker'
import {
  MobileRentalNewWizard,
  type MobileConfirmedRentalSummary,
  type MobileWizardStep,
} from '@/features/rentals/components/MobileRentalNewWizard'
import { useIsMobileV2 } from '@/lib/utils/use-is-desktop'
import {
  baseRentalLine,
  billableDays,
  calculateDefaultAllowedKm,
  calculateMonthlyHireMinor,
  describeDayRounding,
  driverChargeLine,
  formatTaxRate,
  monthlyRentalLine,
  parseTaxRatePercent,
  quoteFromLines,
  RENTAL_RATE_PLAN_OPTIONS,
  resolveMileageDefaults,
  suggestDefaultRatePlan,
  type QuoteLine,
} from '@/features/rentals/pricing'
import {
  invalidateRentals,
  useAvailableVehicles,
  useCreateRental,
  usePeriodConflicts,
} from '@/features/rentals/queries'
import { isBilingualContractTemplateActive } from '@/features/rentals/contract-templates'
import { PAYMENT_METHOD_OPTIONS } from '@/features/rentals/schemas'
import { useCustomer } from '@/features/customers/queries'
import { markQuotationConverted } from '@/features/quotations/api'
import { quotationKeys, useQuotation } from '@/features/quotations/queries'
import { inferRentalPrefillFromQuotation } from '@/features/quotations/schemas'
import { useVehicle } from '@/features/vehicles/queries'
import { useOrganizationSettings } from '@/features/workspace/useOrganizationSettings'
import { useComplianceOptions } from '@/features/workspace/useOrganizationSettings'
import {
  useOrganization,
  usePermission,
  usePlanFeature,
} from '@/features/workspace/workspace-context'
import { formatDateTime } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import {
  addDaysInTimeZone,
  fromDateTimeLocalValue,
  toDateTimeLocalValue,
} from '@/lib/datetime/timezone'
import { isAgencyTaxEnabled, resolveDefaultTaxLabel, shouldSplitIndiaGst } from '@/lib/money/tax'
import {
  formatCurrencyZeroPlaceholder,
  formatMoney,
  getCurrencySymbol,
  minorToDecimalString,
  parseMoneyToMinor,
} from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import { cn } from '@/lib/utils/cn'
import type {
  CustomerDirectoryEntry,
  Driver,
  PaymentMethod,
  RentalRatePlan,
  VehicleFleetEntry,
} from '@/types/database'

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
  readonly quotationId: string | null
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
    quotationId: params.get('quotationId'),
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
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const canRecordPayment = usePermission('payments.create')
  const canCreateCustomer = usePermission('customers.create')
  const canCreateDriver = usePermission('drivers.create')
  const queryClient = useQueryClient()
  const compliance = useComplianceOptions()
  const settingsQuery = useOrganizationSettings()
  const navigate = useNavigate()
  const toast = useToast()
  const createRental = useCreateRental()
  const isMobileV2 = useIsMobileV2()

  const zone = organization.time_zone
  const locale = activeLocale || organization.locale
  const currency = organization.default_currency

  const [searchParams] = useSearchParams()
  const [prefill] = useState<Prefill>(() => readPrefill(searchParams))

  // Arriving from the board with a slot chosen, the period is already answered,
  // so the flow opens on the vehicle — where its availability is re-checked.
  const [step, setStep] = useState<Step>(prefill.startsAt ? 'vehicle' : 'period')
  const [mobileStep, setMobileStep] = useState<MobileWizardStep>(
    prefill.startsAt ? 'vehicle' : 'when',
  )
  const [confirmedMobileSummary, setConfirmedMobileSummary] =
    useState<MobileConfirmedRentalSummary | null>(null)

  // Opening dates default to the current date and time, returning three days later
  // at the same time of day — typed in the agency's own zone.
  const [initialPeriod] = useState(() => {
    const now = new Date()
    return {
      startsAtLocal: toDateTimeLocalValue(prefill.startsAt ?? now, zone),
      endsAtLocal: toDateTimeLocalValue(prefill.endsAt ?? addDaysInTimeZone(now, zone, 3), zone),
    }
  })
  const [startsAtLocal, setStartsAtLocal] = useState(initialPeriod.startsAtLocal)
  const [endsAtLocal, setEndsAtLocal] = useState(initialPeriod.endsAtLocal)
  const [daysDraft, setDaysDraft] = useState<string | null>(null)
  const [pickupLocation, setPickupLocation] = useState('')
  const [returnLocation, setReturnLocation] = useState('')

  const [vehicle, setVehicle] = useState<VehicleFleetEntry | null>(null)
  const [renter, setRenter] = useState<CustomerDirectoryEntry | null>(null)
  const [assignedDriver, setAssignedDriver] = useState<Driver | null>(null)
  const [driverDailyRate, setDriverDailyRate] = useState('')
  const [quickCustomerOpen, setQuickCustomerOpen] = useState(false)
  const [quickDriverOpen, setQuickDriverOpen] = useState(false)

  const [dailyRate, setDailyRate] = useState('')
  const [monthlyRate, setMonthlyRate] = useState('')
  const [deposit, setDeposit] = useState('')
  const [taxPercent, setTaxPercent] = useState('')
  const [taxLabel, setTaxLabel] = useState('')
  const [extraLines, setExtraLines] = useState<QuoteLine[]>([])
  const [notes, setNotes] = useState('')
  const [advanceAmount, setAdvanceAmount] = useState('')
  const [advanceMethod, setAdvanceMethod] = useState<PaymentMethod>('cash')
  const [advanceReference, setAdvanceReference] = useState('')
  const [commissionDraft, setCommissionDraft] = useState<CommissionDraftState>(() =>
    emptyCommissionDraft(),
  )
  const [agreementMeta, setAgreementMeta] = useState<AgreementMetaDraft>(() =>
    emptyAgreementMetaDraft(),
  )
  const [showAgreementMeta, setShowAgreementMeta] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [hasTouchedRate, setHasTouchedRate] = useState(false)
  const [hasTouchedMonthlyRate, setHasTouchedMonthlyRate] = useState(false)
  const [hasTouchedDeposit, setHasTouchedDeposit] = useState(false)
  const [hasTouchedTax, setHasTouchedTax] = useState(false)
  const [hasTouchedCommissionMode, setHasTouchedCommissionMode] = useState(false)
  const [ratePlanDraft, setRatePlanDraft] = useState<RentalRatePlan | null>(null)
  const [returnGraceDraft, setReturnGraceDraft] = useState<number | null>(null)
  const [kmsAllowedDraft, setKmsAllowedDraft] = useState<string | null>(null)
  const [excessKmRateDraft, setExcessKmRateDraft] = useState<string | null>(null)
  const [ackExpiredVehicle, setAckExpiredVehicle] = useState(false)
  const [prefillResolved, setPrefillResolved] = useState(prefill.vehicleId === null)
  const [quotationApplied, setQuotationApplied] = useState(prefill.quotationId === null)
  const [quotationVehicleResolved, setQuotationVehicleResolved] = useState(false)
  const hasQuotationsFeature = usePlanFeature('quotations')
  const prefillQuotation = useQuotation(
    hasQuotationsFeature && prefill.quotationId ? prefill.quotationId : undefined,
  )
  const quotePrefill = useMemo(
    () => (prefillQuotation.data ? inferRentalPrefillFromQuotation(prefillQuotation.data) : null),
    [prefillQuotation.data],
  )
  const prefillCustomer = useCustomer(quotePrefill?.customerId ?? undefined)

  const startsAt = useMemo(() => fromDateTimeLocalValue(startsAtLocal, zone), [startsAtLocal, zone])
  const endsAt = useMemo(() => fromDateTimeLocalValue(endsAtLocal, zone), [endsAtLocal, zone])
  const periodIsValid = Boolean(startsAt && endsAt && endsAt > startsAt)

  const settings = settingsQuery.data
  const taxEnabled = isAgencyTaxEnabled(settings)
  const hasCommissionPricing = usePlanFeature('commission_pricing')
  const hasBilingualFeature = usePlanFeature('bilingual_arabic_agreement')
  const hasBilingualAgreement = isBilingualContractTemplateActive(
    settings?.agreement_template,
    hasBilingualFeature,
  )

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
  if (
    vehicle &&
    !hasTouchedMonthlyRate &&
    monthlyRate === '' &&
    vehicle.monthly_rate_minor !== null &&
    vehicle.monthly_rate_minor !== undefined &&
    vehicle.monthly_rate_minor > 0
  ) {
    setMonthlyRate(minorToDecimalString(vehicle.monthly_rate_minor, currency))
  }

  const returnGraceMinutes = returnGraceDraft ?? settings?.return_grace_minutes ?? 0
  const days =
    periodIsValid && startsAt && endsAt ? billableDays(startsAt, endsAt, returnGraceMinutes) : 0
  const mileageDefaults = resolveMileageDefaults(settings)
  const ratePlan: RentalRatePlan = ratePlanDraft ?? suggestDefaultRatePlan(days)
  const ratePlanLabel = (plan: RentalRatePlan) =>
    plan === 'monthly'
      ? t('workspace.extra.rentalOps.rateMonthly')
      : plan === 'weekly'
        ? t('workspace.extra.rentalOps.rateWeekly')
        : t('workspace.extra.rentalOps.rateDaily')
  const ratePlanOptions = RENTAL_RATE_PLAN_OPTIONS.map((option) => ({
    value: option.value,
    label: ratePlanLabel(option.value),
  }))
  const methodOptions = PAYMENT_METHOD_OPTIONS.map((option) => ({
    value: option.value,
    label:
      option.value === 'cash'
        ? t('workspace.extra.rentalOps.methodCash')
        : option.value === 'card'
          ? t('workspace.extra.rentalOps.methodCard')
          : option.value === 'bank_transfer'
            ? t('workspace.extra.rentalOps.methodBankTransfer')
            : option.value === 'cheque'
              ? t('workspace.extra.rentalOps.methodCheque')
              : option.value === 'online'
                ? t('workspace.extra.rentalOps.methodOnline')
                : t('workspace.extra.rentalOps.methodOther'),
  }))
  const dayUnit = (count: number) =>
    count === 1
      ? t('workspace.extra.rentalOps.daySingle')
      : t('workspace.extra.rentalOps.dayPlural')
  const defaultAllowedKm = days > 0 ? calculateDefaultAllowedKm(ratePlan, days, mileageDefaults) : 0
  const kmsAllowedInput = kmsAllowedDraft ?? (days > 0 ? String(defaultAllowedKm) : '')
  const trimmedKms = kmsAllowedInput.trim()
  const parsedKmsAllowed = trimmedKms === '' ? null : Number(trimmedKms)
  const kmsAllowedError =
    trimmedKms !== '' &&
    (parsedKmsAllowed === null || !Number.isInteger(parsedKmsAllowed) || parsedKmsAllowed < 0)
      ? t('workspace.extra.rentalOps.kmsAllowedWholeError')
      : null
  const resolvedKmsAllowed = kmsAllowedError === null ? parsedKmsAllowed : null

  const defaultExcessKmMinor = settings?.default_excess_km_rate_minor ?? 0
  const excessKmRateInput =
    excessKmRateDraft ??
    (defaultExcessKmMinor > 0 ? minorToDecimalString(defaultExcessKmMinor, currency) : '')
  const trimmedExcessRate = excessKmRateInput.trim()
  const parsedExcessKmRateMinor =
    trimmedExcessRate === '' ? 0 : parseMoneyToMinor(trimmedExcessRate, currency)
  const excessKmRateError =
    trimmedExcessRate !== '' && (parsedExcessKmRateMinor === null || parsedExcessKmRateMinor < 0)
      ? t('workspace.extra.rentalOps.excessKmRateValidError')
      : null
  const resolvedExcessKmRateMinor =
    excessKmRateError === null && parsedExcessKmRateMinor !== null ? parsedExcessKmRateMinor : 0
  const dailyRateMinor = parseMoneyToMinor(dailyRate || '0', currency) ?? 0
  const monthlyRateMinor =
    monthlyRate.trim() !== '' ? (parseMoneyToMinor(monthlyRate, currency) ?? 0) : 0
  const useMonthlyPricing = ratePlan === 'monthly' && monthlyRateMinor > 0
  const effectiveDailyRateMinor = useMonthlyPricing
    ? Math.round(monthlyRateMinor / Math.max(mileageDefaults.monthlyDays, 1))
    : dailyRateMinor
  const driverDailyRateMinor = assignedDriver
    ? (parseMoneyToMinor(driverDailyRate || '0', currency) ?? 0)
    : 0
  const depositMinor = parseMoneyToMinor(deposit || '0', currency) ?? 0
  const taxRateBps = taxEnabled || hasTouchedTax ? (parseTaxRatePercent(taxPercent) ?? 0) : 0

  const hasBaseLine = days > 0 && (useMonthlyPricing || dailyRateMinor > 0)
  const hasDriverLine = Boolean(assignedDriver && days > 0 && driverDailyRateMinor > 0)
  const lockedPrefixCount = (hasBaseLine ? 1 : 0) + (hasDriverLine ? 1 : 0)

  const baseLines =
    days > 0
      ? useMonthlyPricing
        ? [monthlyRentalLine(days, monthlyRateMinor, mileageDefaults.monthlyDays)]
        : dailyRateMinor > 0
          ? [baseRentalLine(days, dailyRateMinor)]
          : []
      : []
  const driverLines =
    assignedDriver && days > 0 && driverDailyRateMinor > 0
      ? [driverChargeLine(days, driverDailyRateMinor, assignedDriver.full_name)]
      : []
  const lines: QuoteLine[] = [...baseLines, ...driverLines, ...extraLines]

  const selectAssignedDriver = (driver: Driver) => {
    setAssignedDriver(driver)
    setDriverDailyRate(
      driver.daily_allowance_minor > 0
        ? minorToDecimalString(driver.daily_allowance_minor, currency)
        : '',
    )
  }

  const clearAssignedDriver = () => {
    setAssignedDriver(null)
    setDriverDailyRate('')
  }

  const effectiveCommissionDraft: CommissionDraftState = hasTouchedCommissionMode
    ? commissionDraft
    : {
        ...commissionDraft,
        mode: ratePlan === 'monthly' ? 'per_month' : 'per_day',
      }

  const quote = quoteFromLines(lines, currency, taxRateBps)
  const commissionBreakdown = computeCommissionBreakdown(
    effectiveCommissionDraft,
    days,
    currency,
    quote.totalMinor,
    mileageDefaults.monthlyDays,
  )

  const trimmedAdvance = advanceAmount.trim()
  const parsedAdvanceMinor = trimmedAdvance === '' ? 0 : parseMoneyToMinor(trimmedAdvance, currency)
  const advanceError =
    trimmedAdvance === ''
      ? null
      : parsedAdvanceMinor === null || parsedAdvanceMinor <= 0
        ? t('workspace.extra.rentalOps.advanceAboveZeroError')
        : parsedAdvanceMinor > quote.totalMinor
          ? t('workspace.extra.rentalOps.advanceExceedsTotalError')
          : null
  const advanceMinor = advanceError === null && parsedAdvanceMinor ? parsedAdvanceMinor : 0
  const advanceMethodLabel =
    methodOptions.find((option) => option.value === advanceMethod)?.label ?? advanceMethod

  /**
   * Resolving a vehicle handed over by the Calendar.
   *
   * The id is checked against `vehicles_available_between()` for the period
   * actually in the form — not the one that was in the link — so a car taken by
   * somebody else in the meantime is not silently pre-selected. Applied once;
   * afterwards the desk's own choice stands.
   */
  const effectivePrefillVehicleId = prefill.vehicleId ?? quotePrefill?.vehicleId ?? null
  const prefillAvailability = useAvailableVehicles(
    effectivePrefillVehicleId && periodIsValid && startsAt ? startsAt.toISOString() : null,
    effectivePrefillVehicleId && periodIsValid && endsAt ? endsAt.toISOString() : null,
  )
  // Fetched by id rather than looked for in a page of the fleet: an agency with
  // more than a hundred vehicles would otherwise be told a perfectly free car
  // was no longer available, purely because it was not on the first page.
  const prefillVehicle = useVehicle(effectivePrefillVehicleId ?? undefined)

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

  if (
    !quotationVehicleResolved &&
    !prefill.vehicleId &&
    quotePrefill?.vehicleId &&
    prefillAvailability.data !== undefined &&
    (prefillVehicle.data !== undefined || prefillVehicle.isError)
  ) {
    setQuotationVehicleResolved(true)
    if (prefillAvailability.data.includes(quotePrefill.vehicleId) && prefillVehicle.data) {
      setVehicle(prefillVehicle.data)
    }
  }

  if (
    !quotationApplied &&
    quotePrefill &&
    (!quotePrefill.customerId || prefillCustomer.data !== undefined || prefillCustomer.isError)
  ) {
    setQuotationApplied(true)
    if (prefillCustomer.data) {
      setRenter(prefillCustomer.data)
    }
    setRatePlanDraft(quotePrefill.ratePlan)
    if (quotePrefill.ratePlan === 'monthly' && !prefill.endsAt && startsAt) {
      setEndsAtLocal(toDateTimeLocalValue(addDaysInTimeZone(startsAt, zone, 30), zone))
    } else if (quotePrefill.ratePlan === 'weekly' && !prefill.endsAt && startsAt) {
      setEndsAtLocal(toDateTimeLocalValue(addDaysInTimeZone(startsAt, zone, 7), zone))
    }
    if (quotePrefill.rateMinor !== null && quotePrefill.rateMinor > 0) {
      if (quotePrefill.ratePlan === 'monthly') {
        setMonthlyRate(minorToDecimalString(quotePrefill.rateMinor, currency))
        setHasTouchedMonthlyRate(true)
      } else if (quotePrefill.ratePlan === 'weekly') {
        setDailyRate(minorToDecimalString(Math.round(quotePrefill.rateMinor / 7), currency))
        setHasTouchedRate(true)
      } else {
        setDailyRate(minorToDecimalString(quotePrefill.rateMinor, currency))
        setHasTouchedRate(true)
      }
    }
    if (quotePrefill.notes) {
      setNotes(quotePrefill.notes)
    }
  }

  const prefillVehicleLost =
    prefillResolved &&
    prefill.vehicleId !== null &&
    vehicle === null &&
    (isMobileV2 ? mobileStep === 'vehicle' : step === 'vehicle')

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
          ? t('workspace.extra.rentalOps.insuranceExpiredOn', {
              date: vehicle.insurance_expires_on,
            })
          : null,
        vehicle.inspection_expires_on && vehicle.inspection_expires_on < todayIso
          ? t('workspace.extra.rentalOps.inspectionExpiredOn', {
              date: vehicle.inspection_expires_on,
            })
          : null,
        vehicle.registration_expires_on && vehicle.registration_expires_on < todayIso
          ? t('workspace.extra.rentalOps.registrationExpiredOn', {
              date: vehicle.registration_expires_on,
            })
          : null,
      ].filter((item): item is string => item !== null)
    : []

  const driverConflictsQuery = useDriverConflicts(
    startsAt?.toISOString() ?? null,
    endsAt?.toISOString() ?? null,
  )
  const assignedDriverConflict = assignedDriver
    ? ((driverConflictsQuery.data ?? []).find((entry) => entry.driver_id === assignedDriver.id) ??
      null)
    : null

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
  const assignedDriverAge = driverAge(assignedDriver?.date_of_birth)
  const underageIssues = [
    renterAge !== null && renterAge < minDriverAge
      ? t('workspace.extra.rentalOps.personUnderMinAge', {
          name: renter?.display_name ?? t('workspace.extra.rentalOps.customerFallback'),
          age: renterAge,
          min: minDriverAge,
        })
      : null,
    assignedDriverAge !== null && assignedDriverAge < minDriverAge
      ? t('workspace.extra.rentalOps.personUnderMinAge', {
          name: assignedDriver?.full_name ?? t('workspace.extra.rentalOps.driverFallback'),
          age: assignedDriverAge,
          min: minDriverAge,
        })
      : null,
  ].filter((item): item is string => item !== null)

  const canLeavePeriod = periodIsValid
  const canLeaveVehicle =
    vehicle !== null && (vehicleExpiredAlerts.length === 0 || ackExpiredVehicle)
  const canLeavePeople =
    renter !== null && underageIssues.length === 0 && assignedDriverConflict === null
  const canLeavePricing =
    quote.totalMinor >= 0 &&
    days > 0 &&
    advanceError === null &&
    kmsAllowedError === null &&
    excessKmRateError === null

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
    if (!startsAt || !endsAt || !vehicle || !renter || advanceError !== null) {
      return
    }
    if (kmsAllowedError !== null || excessKmRateError !== null) {
      return
    }

    setIsSubmitting(true)
    try {
      const rental = await createRental.mutateAsync({
        vehicleId: vehicle.vehicle_id,
        customerId: renter.customer_id,
        primaryDriverId: renter.customer_id,
        additionalDriverIds: [],
        assignedDriverId: assignedDriver?.id ?? null,
        assignedDriverDailyMinor: driverDailyRateMinor,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        pickupLocation: pickupLocation.trim() || null,
        returnLocation: returnLocation.trim() || null,
        currency,
        dailyRateMinor: effectiveDailyRateMinor,
        monthlyRateMinor: useMonthlyPricing ? monthlyRateMinor : null,
        billableDays: days,
        depositMinor,
        taxRateBps,
        taxLabel: taxLabel.trim() || null,
        notes: notes.trim() || null,
        lines,
        confirm,
        ratePlan,
        kmsAllowed: resolvedKmsAllowed,
        excessKmRateMinor: resolvedExcessKmRateMinor,
        returnGraceMinutes,
      })

      if (hasQuotationsFeature && prefill.quotationId) {
        try {
          await markQuotationConverted(prefill.quotationId, rental.id)
          await queryClient.invalidateQueries({ queryKey: quotationKeys.all(organization.id) })
        } catch {
          // Non-blocking: rental is already created even if quote link update fails.
        }
      }

      if (hasCommissionPricing && commissionBreakdown.totalCommissionMinor > 0) {
        try {
          await setRentalCommission({
            rentalId: rental.id,
            mode: effectiveCommissionDraft.mode,
            rateMinor: commissionBreakdown.rateMinor,
            amountMinor: commissionBreakdown.totalCommissionMinor,
            payeeName: effectiveCommissionDraft.payeeName.trim() || null,
            vendorId: effectiveCommissionDraft.vendorId || null,
            driverId: effectiveCommissionDraft.driverId || null,
          })
        } catch (commissionError) {
          toast.error(
            t('workspace.extra.rentalOps.rentalCreatedCommissionFailedToast'),
            toErrorMessage(commissionError),
          )
        }
      }

      if (hasBilingualAgreement) {
        const hasAnyMeta =
          agreementMeta.cdwChoice !== 'unset' ||
          agreementMeta.paiChoice !== 'unset' ||
          agreementMeta.documentsDeposited.trim() !== '' ||
          agreementMeta.documentsDepositedExpiry.trim() !== '' ||
          agreementMeta.deliveredBy.trim() !== '' ||
          agreementMeta.collectedBy.trim() !== ''

        if (hasAnyMeta) {
          try {
            await updateRentalAgreementMeta({
              rentalId: rental.id,
              ratePlan,
              kmsAllowed: resolvedKmsAllowed,
              excessKmRateMinor: resolvedExcessKmRateMinor,
              cdwAccepted:
                agreementMeta.cdwChoice === 'unset' ? null : agreementMeta.cdwChoice === 'agreed',
              paiAccepted:
                agreementMeta.paiChoice === 'unset' ? null : agreementMeta.paiChoice === 'agreed',
              documentsDeposited: agreementMeta.documentsDeposited.trim() || null,
              documentsDepositedExpiry: agreementMeta.documentsDepositedExpiry.trim() || null,
              deliveredBy: agreementMeta.deliveredBy.trim() || null,
              collectedBy: agreementMeta.collectedBy.trim() || null,
            })
          } catch {
            // Non-blocking: user can edit agreement options on rental detail too.
          }
        }
      }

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
            notes: t('workspace.extra.rentalOps.advanceBookingNote'),
          })
          await invalidateRentals(queryClient, organization.id)
          const statusMsg = confirm
            ? t('workspace.extra.rentalOps.vehicleHeldForCustomer', {
                plate: vehicle.registration_plate,
                name: renter.display_name,
              })
            : t('workspace.extra.rentalOps.savedAsDraftShort')
          toast.success(
            confirm
              ? t('workspace.extra.rentalOps.reservationConfirmedToast')
              : t('workspace.extra.rentalOps.draftSavedToast'),
            `${statusMsg} ${t('workspace.extra.rentalOps.advanceRecordedSuffix', {
              amount: formatMoney(advanceMinor, currency, { locale }),
            })}`,
          )
        } catch (advanceFailure) {
          toast.error(
            t('workspace.extra.rentalOps.bookingSavedAdvanceFailedToast'),
            t('workspace.extra.rentalOps.recordFromMoneyCardHint', {
              message: toErrorMessage(advanceFailure),
            }),
          )
        }
      } else {
        toast.success(
          confirm
            ? t('workspace.extra.rentalOps.reservationConfirmedToast')
            : t('workspace.extra.rentalOps.draftSavedToast'),
          confirm
            ? t('workspace.extra.rentalOps.vehicleHeldForCustomer', {
                plate: vehicle.registration_plate,
                name: renter.display_name,
              })
            : t('workspace.extra.rentalOps.vehicleNotHeldDraftHint'),
        )
      }

      if (isMobileV2) {
        setConfirmedMobileSummary({
          id: rental.id,
          reference: rental.reference,
          totalMinor: quote.totalMinor,
          advanceMinor,
          advanceMethodLabel,
          vehicleLabel: `${vehicle.make} ${vehicle.model}`.trim(),
          customerName: renter.display_name,
          customerPhone: renter.phone ?? null,
          hasLicense: Boolean(renter.has_driver_license),
          startsAtIso: startsAt.toISOString(),
          endsAtIso: endsAt.toISOString(),
        })
      } else {
        void navigate(rentalDetailPath(rental.id))
      }
    } catch (error) {
      toast.error(t('workspace.extra.rentalOps.couldNotBookToast'), toErrorMessage(error))
    } finally {
      setIsSubmitting(false)
    }
  }

  if (isMobileV2) {
    return (
      <>
        <MobileRentalNewWizard
          step={mobileStep}
          onStepChange={setMobileStep}
          confirmedSummary={confirmedMobileSummary}
          quotePrefill={quotePrefill}
          locale={locale}
          timeZone={zone}
          currency={currency}
          countryCode={organization.country_code}
          compliance={compliance}
          startsAtLocal={startsAtLocal}
          endsAtLocal={endsAtLocal}
          startsAt={startsAt}
          endsAt={endsAt}
          days={days}
          daysDraft={daysDraft}
          onChangeDaysDraft={(raw) => {
            setDaysDraft(raw)
            const trimmed = raw.trim()
            if (!/^\d+$/.test(trimmed)) return
            const count = Number.parseInt(trimmed, 10)
            if (count >= 1 && count <= 3650 && startsAt) {
              setEndsAtLocal(toDateTimeLocalValue(addDaysInTimeZone(startsAt, zone, count), zone))
            }
          }}
          onBlurDaysDraft={() => setDaysDraft(null)}
          returnGraceMinutes={returnGraceMinutes}
          onChangeReturnGrace={setReturnGraceDraft}
          periodIsValid={periodIsValid}
          onChangeStartLocal={(val) => {
            setStartsAtLocal(val)
            const nextStartsAt = fromDateTimeLocalValue(val, zone)
            if (nextStartsAt) {
              const targetDays = Math.max(days > 0 ? days : 3, 1)
              setEndsAtLocal(
                toDateTimeLocalValue(addDaysInTimeZone(nextStartsAt, zone, targetDays), zone),
              )
            }
            setDaysDraft(null)
          }}
          onChangeEndLocal={(val) => {
            setEndsAtLocal(val)
            setDaysDraft(null)
          }}
          onSetCalendarDates={(startYmd, endYmd) => {
            const sTime = startsAtLocal.slice(11, 16) || '09:00'
            const eTime = endsAtLocal.slice(11, 16) || sTime
            setStartsAtLocal(`${startYmd}T${sTime}`)
            setEndsAtLocal(`${endYmd}T${eTime}`)
            setDaysDraft(null)
          }}
          pickupLocation={pickupLocation}
          returnLocation={returnLocation}
          onChangePickupLocation={setPickupLocation}
          onChangeReturnLocation={setReturnLocation}
          vehicle={vehicle}
          onSelectVehicle={(nextVehicle) => {
            setVehicle(nextVehicle)
            setAckExpiredVehicle(false)
            if (!hasTouchedRate) {
              setDailyRate(minorToDecimalString(nextVehicle.daily_rate_minor, currency))
            }
            if (!hasTouchedMonthlyRate) {
              setMonthlyRate(
                nextVehicle.monthly_rate_minor !== null &&
                  nextVehicle.monthly_rate_minor !== undefined &&
                  nextVehicle.monthly_rate_minor > 0
                  ? minorToDecimalString(nextVehicle.monthly_rate_minor, currency)
                  : '',
              )
            }
          }}
          prefillVehicleLost={prefillVehicleLost}
          vehicleExpiredAlerts={vehicleExpiredAlerts}
          ackExpiredVehicle={ackExpiredVehicle}
          onAckExpiredVehicle={setAckExpiredVehicle}
          renter={renter}
          onSelectRenter={setRenter}
          assignedDriver={assignedDriver}
          onSelectAssignedDriver={selectAssignedDriver}
          onClearAssignedDriver={clearAssignedDriver}
          driverDailyRate={driverDailyRate}
          driverDailyRateMinor={driverDailyRateMinor}
          onChangeDriverDailyRate={setDriverDailyRate}
          canCreateCustomer={canCreateCustomer}
          canCreateDriver={canCreateDriver}
          onOpenQuickCustomer={() => setQuickCustomerOpen(true)}
          onOpenQuickDriver={() => setQuickDriverOpen(true)}
          underageIssues={underageIssues}
          assignedDriverConflictMessage={
            assignedDriverConflict
              ? t('workspace.extra.rentalOps.driverAssignedToConflict', {
                  name: assignedDriver?.full_name ?? '',
                  reference: assignedDriverConflict.reference,
                  plateSuffix: assignedDriverConflict.vehicle_plate
                    ? ` (${assignedDriverConflict.vehicle_plate})`
                    : '',
                })
              : null
          }
          ratePlan={ratePlan}
          ratePlanOptions={ratePlanOptions}
          onChangeRatePlan={setRatePlanDraft}
          dailyRate={dailyRate}
          dailyRateMinor={dailyRateMinor}
          onChangeDailyRate={(val) => {
            setHasTouchedRate(true)
            setDailyRate(val)
          }}
          monthlyRate={monthlyRate}
          monthlyRateMinor={monthlyRateMinor}
          monthlyDays={mileageDefaults.monthlyDays}
          onChangeMonthlyRate={(val) => {
            setHasTouchedMonthlyRate(true)
            setMonthlyRate(val)
          }}
          deposit={deposit}
          onChangeDeposit={(val) => {
            setHasTouchedDeposit(true)
            setDeposit(val)
          }}
          taxEnabled={taxEnabled}
          taxPercent={taxPercent}
          onChangeTaxPercent={(val) => {
            setHasTouchedTax(true)
            setTaxPercent(val)
          }}
          onChangeTaxLabel={setTaxLabel}
          kmsAllowedDraft={kmsAllowedDraft}
          kmsAllowedInput={kmsAllowedInput}
          kmsAllowedError={kmsAllowedError}
          resolvedKmsAllowed={resolvedKmsAllowed}
          defaultAllowedKm={defaultAllowedKm}
          onChangeKmsAllowedDraft={setKmsAllowedDraft}
          excessKmRateInput={excessKmRateInput}
          excessKmRateError={excessKmRateError}
          resolvedExcessKmRateMinor={resolvedExcessKmRateMinor}
          onChangeExcessKmRateDraft={setExcessKmRateDraft}
          quoteLines={lines}
          lockedPrefixCount={lockedPrefixCount}
          maxDiscountMinor={Math.max(
            quote.subtotalMinor + quote.extrasMinor - quote.discountMinor,
            0,
          )}
          onAddExtraLine={(line) => setExtraLines((current) => [...current, line])}
          onRemoveExtraLine={(index) =>
            setExtraLines((current) =>
              current.filter((_, position) => position !== index - lockedPrefixCount),
            )
          }
          quoteTotalMinor={quote.totalMinor}
          quoteSubtotalMinor={quote.subtotalMinor}
          quoteTaxMinor={quote.taxMinor}
          taxLabel={taxLabel}
          taxRateBps={taxRateBps}
          depositMinor={depositMinor}
          hasCommissionPricing={hasCommissionPricing}
          commissionDraft={effectiveCommissionDraft}
          onChangeCommissionDraft={(next) => {
            if (next.mode !== effectiveCommissionDraft.mode) {
              setHasTouchedCommissionMode(true)
            }
            setCommissionDraft(next)
          }}
          hasBilingualAgreement={hasBilingualAgreement}
          agreementMeta={agreementMeta}
          onChangeAgreementMeta={setAgreementMeta}
          canRecordPayment={canRecordPayment}
          methodOptions={methodOptions}
          advanceAmount={advanceAmount}
          onChangeAdvanceAmount={setAdvanceAmount}
          advanceMinor={advanceMinor}
          advanceError={advanceError}
          advanceMethod={advanceMethod}
          onChangeAdvanceMethod={setAdvanceMethod}
          advanceReference={advanceReference}
          onChangeAdvanceReference={setAdvanceReference}
          onPayFullTotal={() => setAdvanceAmount(minorToDecimalString(quote.totalMinor, currency))}
          onClearAdvance={() => {
            setAdvanceAmount('')
            setAdvanceReference('')
          }}
          conflicts={conflicts}
          notes={notes}
          onChangeNotes={setNotes}
          canLeaveWhen={canLeavePeriod}
          canLeaveVehicle={canLeaveVehicle}
          canLeaveCustomer={canLeavePeople}
          canLeaveReview={canLeavePricing && canLeavePeriod && canLeaveVehicle && canLeavePeople}
          isSubmitting={isSubmitting || createRental.isPending}
          onSubmit={(confirm) => void submit(confirm)}
          onNavigateDone={(id) => void navigate(rentalDetailPath(id))}
        />
        <QuickCustomerDialog
          open={quickCustomerOpen}
          onOpenChange={setQuickCustomerOpen}
          onCreated={(customer) => setRenter(customer)}
        />
        <QuickDriverDialog
          open={quickDriverOpen}
          onOpenChange={setQuickDriverOpen}
          onCreated={selectAssignedDriver}
        />
      </>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="text-xl leading-7 font-semibold tracking-tight">
            {t('workspace.pages.newRentalTitle')}
          </h1>
          <p className="text-ink-muted hidden text-[0.8125rem] leading-5 sm:block">
            {t('workspace.pages.newRentalDesc')}
          </p>
        </div>
        <ButtonLink
          variant="ghost"
          size="sm"
          to={paths.rentals}
          aria-label={t('workspace.extra.rentalsUi.cancelNewRental')}
          className="shrink-0"
        >
          <X className="size-4" aria-hidden="true" />
          <span className="hidden sm:inline">{t('common.cancel')}</span>
        </ButtonLink>
      </div>

      {/* Quotation conversion context banner */}
      {quotePrefill ? (
        <Alert
          tone="info"
          title={t('workspace.extra.quotations.prefillBannerTitle', {
            number: quotePrefill.quotationNumber,
          })}
        >
          {t('workspace.extra.quotations.prefillBannerDesc', {
            recipient: quotePrefill.recipientName,
            vehicle: quotePrefill.vehicleModel ?? t('workspace.extra.quotations.anyVehicle'),
          })}
        </Alert>
      ) : null}

      {/* Compact mobile progress header */}
      <div
        className="space-y-1.5 sm:hidden"
        aria-label={t('workspace.extra.rentalOps.rentalStepsLabel')}
      >
        <div className="flex items-center justify-between text-xs">
          <span className="text-ink font-medium">
            {t('workspace.extra.rentalsUi.stepOf', {
              current: stepIndex + 1,
              total: STEPS.length,
              label:
                STEPS[stepIndex]?.key === 'period'
                  ? t('workspace.extra.rentalsUi.stepPeriod')
                  : STEPS[stepIndex]?.key === 'vehicle'
                    ? t('workspace.extra.rentalsUi.stepVehicle')
                    : STEPS[stepIndex]?.key === 'people'
                      ? t('workspace.extra.rentalsUi.stepPeople')
                      : STEPS[stepIndex]?.key === 'pricing'
                        ? t('workspace.extra.rentalsUi.stepPricing')
                        : t('workspace.extra.rentalOps.stepReviewLabel'),
            })}
          </span>
          {stepIndex > 0 ? (
            <button type="button" onClick={goBack} className="text-brand-700 font-medium">
              {t('workspace.extra.rentalsUi.previousBtn')}
            </button>
          ) : null}
        </div>
        <div className="bg-surface-inset h-1.5 w-full overflow-hidden rounded-full">
          <div
            className="bg-brand-600 h-full rounded-full transition-[width] duration-200"
            style={{ width: `${((stepIndex + 1) / STEPS.length) * 100}%` }}
          />
        </div>
      </div>

      <ol className="hidden flex-wrap gap-1.5 sm:flex">
        {STEPS.map((entry, index) => {
          const isCurrent = entry.key === step
          const isDone = index < stepIndex
          const stepLabel =
            entry.key === 'period'
              ? t('workspace.extra.rentalsUi.stepPeriod')
              : entry.key === 'vehicle'
                ? t('workspace.extra.rentalsUi.stepVehicle')
                : entry.key === 'people'
                  ? t('workspace.extra.rentalsUi.stepPeople')
                  : entry.key === 'pricing'
                    ? t('workspace.extra.rentalsUi.stepPricing')
                    : t('workspace.extra.rentalOps.stepReviewLabel')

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
                {stepLabel}
              </button>
            </li>
          )
        })}
      </ol>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          {step === 'period' ? (
            <Card>
              <CardHeader
                title={t('workspace.extra.rentalsUi.stepPeriod')}
                description={t('workspace.extra.rentalsUi.periodDesc')}
              />
              <CardBody className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_9.5rem_minmax(0,1fr)]">
                  <Field label={t('workspace.extra.rentalsUi.collection')} required>
                    <Input
                      type="datetime-local"
                      value={startsAtLocal}
                      onChange={(event) => {
                        const nextValue = event.target.value
                        setStartsAtLocal(nextValue)
                        const nextStartsAt = fromDateTimeLocalValue(nextValue, zone)
                        if (nextStartsAt) {
                          const targetDays = Math.max(days > 0 ? days : 3, 1)
                          setEndsAtLocal(
                            toDateTimeLocalValue(
                              addDaysInTimeZone(nextStartsAt, zone, targetDays),
                              zone,
                            ),
                          )
                          setDaysDraft(null)
                        }
                      }}
                    />
                  </Field>
                  <Field label={t('workspace.extra.rentalOps.numberOfDaysLabel')}>
                    <Input
                      type="number"
                      min={1}
                      max={3650}
                      numeric
                      suffix={dayUnit(days > 0 ? days : 1)}
                      value={daysDraft ?? (days > 0 ? String(days) : '')}
                      onChange={(event) => {
                        const raw = event.target.value
                        setDaysDraft(raw)
                        const trimmed = raw.trim()
                        if (!/^\d+$/.test(trimmed)) return
                        const count = Number.parseInt(trimmed, 10)
                        if (count >= 1 && count <= 3650 && startsAt) {
                          setEndsAtLocal(
                            toDateTimeLocalValue(addDaysInTimeZone(startsAt, zone, count), zone),
                          )
                        }
                      }}
                      onBlur={() => setDaysDraft(null)}
                      className="border-brand-300 bg-brand-50/40 text-brand-950 font-semibold"
                    />
                  </Field>
                  <Field
                    label={t('workspace.extra.rentalsUi.returnLabel')}
                    required
                    {...(periodIsValid
                      ? {}
                      : { error: t('workspace.extra.rentalsUi.returnAfterCollection') })}
                  >
                    <Input
                      type="datetime-local"
                      value={endsAtLocal}
                      onChange={(event) => {
                        setDaysDraft(null)
                        setEndsAtLocal(event.target.value)
                      }}
                    />
                  </Field>
                </div>

                {periodIsValid && startsAt && endsAt ? (
                  <p className="text-ink-muted text-[0.8125rem]">
                    {describeDayRounding(startsAt, endsAt, returnGraceMinutes)}
                  </p>
                ) : null}

                <GracePeriodField
                  label={t('workspace.extra.rentalOps.gracePeriodLabel')}
                  hint={t('workspace.extra.rentalOps.gracePeriodRentalHint')}
                  value={returnGraceMinutes}
                  onChange={setReturnGraceDraft}
                  className="sm:max-w-sm"
                />

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field
                    label={t('workspace.extra.rentalsUi.collectedFrom')}
                    hint={t('workspace.extra.rentalsUi.collectedFromHint')}
                  >
                    <Input
                      value={pickupLocation}
                      onChange={(event) => setPickupLocation(event.target.value)}
                      maxLength={160}
                      placeholder={t('workspace.extra.rentalOps.pickupLocationPlaceholder')}
                    />
                  </Field>
                  <Field label={t('workspace.extra.rentalsUi.returnedTo')}>
                    <Input
                      value={returnLocation}
                      onChange={(event) => setReturnLocation(event.target.value)}
                      maxLength={160}
                      placeholder={t('workspace.extra.rentalsUi.sameAsCollection')}
                    />
                  </Field>
                </div>
              </CardBody>
            </Card>
          ) : null}

          {step === 'vehicle' ? (
            <Card>
              <CardHeader
                title={t('workspace.extra.rentalsUi.stepVehicle')}
                description={t('workspace.extra.rentalsUi.availableForDates')}
                actions={
                  <Button variant="ghost" size="sm" onClick={() => setStep('period')}>
                    {t('workspace.extra.rentalsUi.changeDates')}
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
                    · {describeDayRounding(startsAt, endsAt, returnGraceMinutes)}
                  </p>
                ) : null}
                {prefillVehicleLost ? (
                  <Alert tone="caution" title={t('workspace.extra.rentalOps.vehicleNoLongerFree')}>
                    {t('workspace.extra.rentalOps.vehicleNoLongerFreeBody')}
                  </Alert>
                ) : null}

                <VehiclePicker
                  from={startsAt?.toISOString() ?? null}
                  to={endsAt?.toISOString() ?? null}
                  selectedId={vehicle?.vehicle_id ?? null}
                  onSelect={(nextVehicle) => {
                    setVehicle(nextVehicle)
                    setAckExpiredVehicle(false)
                    if (!hasTouchedRate) {
                      setDailyRate(minorToDecimalString(nextVehicle.daily_rate_minor, currency))
                    }
                    if (!hasTouchedMonthlyRate) {
                      setMonthlyRate(
                        nextVehicle.monthly_rate_minor !== null &&
                          nextVehicle.monthly_rate_minor !== undefined &&
                          nextVehicle.monthly_rate_minor > 0
                          ? minorToDecimalString(nextVehicle.monthly_rate_minor, currency)
                          : '',
                      )
                    }
                  }}
                  locale={locale}
                />

                {vehicleExpiredAlerts.length > 0 ? (
                  <Alert
                    tone="critical"
                    title={t('workspace.extra.rentalOps.vehicleComplianceAlert')}
                  >
                    <div className="space-y-2">
                      <p>
                        {t('workspace.extra.rentalOps.expiredAlertJoinRenew', {
                          alerts: vehicleExpiredAlerts.join(' · '),
                        })}
                      </p>
                      <label className="text-ink flex items-center gap-2 text-[0.8125rem] font-medium">
                        <input
                          type="checkbox"
                          checked={ackExpiredVehicle}
                          onChange={(event) => setAckExpiredVehicle(event.target.checked)}
                          className="accent-brand-600 size-4 rounded"
                        />
                        {t('workspace.extra.rentalOps.ackExpiredVehicle')}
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
                <CardHeader
                  title={t('workspace.ui.customer')}
                  description={t('workspace.extra.rentalsUi.customerDesc')}
                  actions={
                    canCreateCustomer && !renter ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        leadingIcon={<Plus className="size-3.5" aria-hidden="true" />}
                        onClick={() => setQuickCustomerOpen(true)}
                      >
                        {t('workspace.extra.rentalsUi.addNewCustomer')}
                      </Button>
                    ) : undefined
                  }
                />
                <CardBody className="space-y-3">
                  {renter ? (
                    <SelectedPerson customer={renter} onClear={() => setRenter(null)} />
                  ) : (
                    <CustomerPicker
                      selectedIds={[]}
                      compliance={compliance}
                      onSelect={setRenter}
                      {...(canCreateCustomer
                        ? { onAddCustomer: () => setQuickCustomerOpen(true) }
                        : {})}
                    />
                  )}
                </CardBody>
              </Card>

              <Card>
                <CardHeader
                  title={t('workspace.ui.driver')}
                  description={t('workspace.extra.rentalsUi.driverDesc')}
                  actions={
                    canCreateDriver && !assignedDriver ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        leadingIcon={<Plus className="size-3.5" aria-hidden="true" />}
                        onClick={() => setQuickDriverOpen(true)}
                      >
                        {t('workspace.extra.rentalsUi.addNewDriver')}
                      </Button>
                    ) : undefined
                  }
                />
                <CardBody className="space-y-3">
                  {assignedDriver ? (
                    <>
                      <SelectedDriver
                        driver={assignedDriver}
                        days={days}
                        dailyRateMinor={driverDailyRateMinor}
                        currency={currency}
                        locale={locale}
                        timeZone={zone}
                        onClear={clearAssignedDriver}
                      />
                      {assignedDriverConflict ? (
                        <Alert
                          tone="critical"
                          title={t('workspace.extra.rentalOps.driverOccupied')}
                        >
                          {t('workspace.extra.rentalOps.driverAssignedToConflict', {
                            name: assignedDriver.full_name,
                            reference: assignedDriverConflict.reference,
                            plateSuffix: assignedDriverConflict.vehicle_plate
                              ? ` (${assignedDriverConflict.vehicle_plate})`
                              : '',
                          })}
                        </Alert>
                      ) : null}
                    </>
                  ) : (
                    <DriverPicker
                      from={startsAt?.toISOString() ?? null}
                      to={endsAt?.toISOString() ?? null}
                      selectedId={null}
                      onSelect={selectAssignedDriver}
                      timeZone={zone}
                      locale={locale}
                    />
                  )}
                </CardBody>
              </Card>

              {underageIssues.length > 0 ? (
                <Alert tone="critical" title={t('workspace.extra.rentalOps.minAgeNotMet')}>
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
              <CardHeader
                title={t('workspace.extra.rentalsUi.stepPricing')}
                description={t('workspace.extra.rentalOps.pricingDesc')}
              />
              <CardBody className="space-y-4">
                <div
                  className={cn(
                    'grid gap-4',
                    assignedDriver
                      ? 'sm:grid-cols-2 lg:grid-cols-5'
                      : 'sm:grid-cols-2 lg:grid-cols-4',
                  )}
                >
                  <Field label={t('workspace.extra.rentalOps.rentalType')}>
                    <Select
                      value={ratePlan}
                      onChange={(event) => {
                        setRatePlanDraft(event.target.value as RentalRatePlan)
                      }}
                      options={ratePlanOptions}
                    />
                  </Field>
                  {ratePlan === 'monthly' ? (
                    <Field
                      label={t('workspace.extra.rentalOps.monthlyRateLabel')}
                      required={dailyRateMinor <= 0}
                      hint={
                        monthlyRateMinor > 0
                          ? t('workspace.extra.rentalOps.monthlyRateCalcHint', {
                              days: Math.max(days, 1),
                              dayUnit: dayUnit(Math.max(days, 1)),
                              baseDays: mileageDefaults.monthlyDays,
                              amount: formatMoney(
                                calculateMonthlyHireMinor(
                                  Math.max(days, 1),
                                  monthlyRateMinor,
                                  mileageDefaults.monthlyDays,
                                ),
                                currency,
                                { locale },
                              ),
                            })
                          : t('workspace.extra.rentalOps.monthlyRateFallbackHint', {
                              baseDays: mileageDefaults.monthlyDays,
                              dailyRate: formatMoney(dailyRateMinor, currency, { locale }),
                            })
                      }
                    >
                      <Input
                        value={monthlyRate}
                        inputMode="decimal"
                        prefix={getCurrencySymbol(currency, locale)}
                        placeholder={formatCurrencyZeroPlaceholder(currency)}
                        onChange={(event) => {
                          setHasTouchedMonthlyRate(true)
                          setMonthlyRate(event.target.value)
                        }}
                      />
                    </Field>
                  ) : (
                    <Field label={t('workspace.extra.rentalOps.dailyRateLabel')} required>
                      <Input
                        value={dailyRate}
                        inputMode="decimal"
                        prefix={getCurrencySymbol(currency, locale)}
                        placeholder={formatCurrencyZeroPlaceholder(currency)}
                        onChange={(event) => {
                          setHasTouchedRate(true)
                          setDailyRate(event.target.value)
                        }}
                      />
                    </Field>
                  )}
                  {assignedDriver ? (
                    <Field
                      label={t('workspace.extra.rentalOps.driverChargeLabel', { currency })}
                      hint={
                        days > 0 && driverDailyRateMinor > 0
                          ? t('workspace.extra.rentalOps.daysRateCalculation', {
                              days,
                              dayUnit: dayUnit(days),
                              amount: formatMoney(days * driverDailyRateMinor, currency, {
                                locale,
                              }),
                            })
                          : t('workspace.extra.rentalOps.forDriver', {
                              name: assignedDriver.full_name,
                            })
                      }
                    >
                      <Input
                        value={driverDailyRate}
                        inputMode="decimal"
                        prefix={getCurrencySymbol(currency, locale)}
                        placeholder={formatCurrencyZeroPlaceholder(currency)}
                        onChange={(event) => setDriverDailyRate(event.target.value)}
                      />
                    </Field>
                  ) : null}
                  <Field
                    label={t('workspace.extra.rentalOps.depositLabel')}
                    hint={t('workspace.extra.rentalOps.depositHint')}
                  >
                    <Input
                      value={deposit}
                      inputMode="decimal"
                      prefix={getCurrencySymbol(currency, locale)}
                      placeholder={formatCurrencyZeroPlaceholder(currency)}
                      onChange={(event) => {
                        setHasTouchedDeposit(true)
                        setDeposit(event.target.value)
                      }}
                    />
                  </Field>
                  {taxEnabled ? (
                    <Field
                      label={t('workspace.extra.rentalOps.taxRateLabel')}
                      hint={t('workspace.extra.rentalOps.appliedAsHint', {
                        rate: formatTaxRate(taxRateBps),
                      })}
                    >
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
                    label={t('workspace.extra.rentalOps.whatTaxCalled')}
                    hint={
                      shouldSplitIndiaGst({
                        countryCode: organization.country_code,
                        taxLabel: taxLabel || settings?.tax_label || 'GST',
                      })
                        ? t('workspace.extra.rentalOps.taxSplitIndiaHint')
                        : t('workspace.extra.rentalOps.taxCustomHint')
                    }
                  >
                    <Input
                      value={taxLabel}
                      onChange={(event) => setTaxLabel(event.target.value)}
                      maxLength={40}
                    />
                  </Field>
                ) : null}

                <div className="border-line bg-surface-muted space-y-3 rounded-lg border p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-ink text-[0.875rem] font-semibold">
                        {t('workspace.extra.rentalOps.rentalTypeAndDistance')}
                      </p>
                      <p className="text-ink-subtle text-[0.75rem]">
                        {ratePlan === 'monthly'
                          ? t('workspace.extra.rentalOps.monthlyDefaultHint', {
                              limit: mileageDefaults.monthlyKmLimit.toLocaleString(locale),
                              baseDays: mileageDefaults.monthlyDays,
                              days,
                              dayUnit: dayUnit(days),
                            })
                          : t('workspace.extra.rentalOps.planDefaultHint', {
                              plan: ratePlanLabel(ratePlan),
                              limit: mileageDefaults.dailyKmLimit.toLocaleString(locale),
                              days,
                              dayUnit: dayUnit(days),
                            })}{' '}
                        {t('workspace.extra.rentalOps.allowedDistanceTip')}
                      </p>
                    </div>
                    {kmsAllowedDraft !== null ? (
                      <button
                        type="button"
                        onClick={() => setKmsAllowedDraft(null)}
                        className="text-brand-700 hover:underline text-[0.75rem] font-medium"
                      >
                        {t('workspace.extra.rentalOps.resetToDefault', {
                          limit: defaultAllowedKm.toLocaleString(locale),
                        })}
                      </button>
                    ) : null}
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field
                      label={t('workspace.extra.rentalOps.allowedKm')}
                      {...(kmsAllowedError ? { error: kmsAllowedError } : {})}
                    >
                      <Input
                        type="number"
                        min={0}
                        value={kmsAllowedInput}
                        placeholder={t('workspace.extra.rentalOps.allowedKmExample')}
                        onChange={(event) => setKmsAllowedDraft(event.target.value)}
                      />
                    </Field>
                    <Field
                      label={t('workspace.extra.rentalOps.excessKmRateShort', { currency })}
                      {...(excessKmRateError ? { error: excessKmRateError } : {})}
                    >
                      <Input
                        inputMode="decimal"
                        prefix={getCurrencySymbol(currency, locale)}
                        value={excessKmRateInput}
                        placeholder={formatCurrencyZeroPlaceholder(currency)}
                        onChange={(event) => setExcessKmRateDraft(event.target.value)}
                      />
                    </Field>
                  </div>
                </div>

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
                  <Alert
                    tone="critical"
                    title={t('workspace.extra.rentalOps.quoteTotalNegativeTitle')}
                  >
                    {t('workspace.extra.rentalOps.quoteTotalNegativeBody')}
                  </Alert>
                ) : null}

                {hasCommissionPricing ? (
                  <CommissionFields
                    value={effectiveCommissionDraft}
                    onChange={(next) => {
                      if (next.mode !== effectiveCommissionDraft.mode) {
                        setHasTouchedCommissionMode(true)
                      }
                      setCommissionDraft(next)
                    }}
                    days={days}
                    currency={currency}
                    locale={locale}
                    customerTotalMinor={quote.totalMinor}
                    monthlyDays={mileageDefaults.monthlyDays}
                  />
                ) : null}

                {hasBilingualAgreement ? (
                  <div className="border-line rounded-lg border p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-ink text-[0.875rem] font-semibold">
                          {t('workspace.extra.rentalOps.agreeCoverageOptions')}
                        </p>
                        <p className="text-ink-subtle text-[0.75rem]">
                          {t('workspace.extra.rentalOps.agreeCoverageOptionsDesc')}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setShowAgreementMeta((prev) => !prev)}
                      >
                        {showAgreementMeta
                          ? t('workspace.extra.rentalOps.hideOptions')
                          : t('workspace.extra.rentalOps.editOptions')}
                      </Button>
                    </div>
                    {showAgreementMeta ? (
                      <div className="mt-4">
                        <AgreementMetaFields
                          value={agreementMeta}
                          onChange={setAgreementMeta}
                          currency={currency}
                          hideMileageFields
                        />
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {canRecordPayment ? (
                  <div className="border-line bg-surface-muted space-y-3 rounded-lg border p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-ink flex items-center gap-2 text-[0.875rem] font-semibold">
                          <span>{t('workspace.extra.rentalOps.advanceTitle')}</span>
                          <span className="border-brand-200 bg-brand-50 text-brand-800 rounded-full border px-2 py-0.5 text-xs font-medium">
                            {t('workspace.extra.rentalOps.optionalBadge')}
                          </span>
                        </p>
                        <p className="text-ink-subtle text-[0.75rem]">
                          {t('workspace.extra.rentalOps.advanceHint')}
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
                            {t('workspace.extra.rentalOps.payFullTotal')}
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
                              {t('workspace.extra.rentalOps.clearBtn')}
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    <div className="grid gap-3 sm:grid-cols-3">
                      <Field
                        label={t('workspace.extra.rentalOps.advanceTitle')}
                        {...(advanceError ? { error: advanceError } : {})}
                      >
                        <Input
                          value={advanceAmount}
                          inputMode="decimal"
                          prefix={getCurrencySymbol(currency, locale)}
                          placeholder={formatCurrencyZeroPlaceholder(currency)}
                          onChange={(event) => setAdvanceAmount(event.target.value)}
                        />
                      </Field>
                      <Field label={t('workspace.ui.method')}>
                        <Select
                          value={advanceMethod}
                          onChange={(event) =>
                            setAdvanceMethod(event.target.value as PaymentMethod)
                          }
                          options={methodOptions}
                        />
                      </Field>
                      <Field label={t('workspace.extra.rentalOps.receiptReference')}>
                        <Input
                          value={advanceReference}
                          maxLength={80}
                          placeholder={t('workspace.extra.rentalOps.receiptReferencePlaceholder')}
                          onChange={(event) => setAdvanceReference(event.target.value)}
                        />
                      </Field>
                    </div>
                  </div>
                ) : null}

                <Field
                  label={t('workspace.ui.notes')}
                  hint={t('workspace.extra.rentalOps.notesContractHint')}
                >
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
              <CardHeader
                title={t('workspace.extra.rentalOps.reviewTitle')}
                description={t('workspace.extra.rentalOps.reviewDesc')}
              />
              <CardBody className="space-y-4">
                <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                  <Detail label={t('workspace.extra.rentalsUi.collection')}>
                    {startsAt ? formatDateTime(startsAt, { locale, timeZone: zone }) : '—'}
                  </Detail>
                  <Detail label={t('workspace.extra.rentalsUi.returnLabel')}>
                    {endsAt ? formatDateTime(endsAt, { locale, timeZone: zone }) : '—'}
                  </Detail>
                  <Detail label={t('workspace.ui.vehicle')}>
                    {vehicle
                      ? `${vehicle.make} ${vehicle.model} · ${vehicle.registration_plate}`
                      : '—'}
                  </Detail>
                  <Detail label={t('workspace.extra.rentalOps.daysChargedLabel')}>
                    {days} ({ratePlanLabel(ratePlan)})
                  </Detail>
                  <Detail label={t('workspace.extra.rentalOps.allowedKm')}>
                    {resolvedKmsAllowed !== null
                      ? `${resolvedKmsAllowed.toLocaleString(locale)} KM${
                          resolvedExcessKmRateMinor > 0
                            ? t('workspace.extra.rentalOps.excessRatePerUnit', {
                                amount: formatMoney(resolvedExcessKmRateMinor, currency, {
                                  locale,
                                }),
                                unit: 'KM',
                              })
                            : ''
                        }`
                      : t('workspace.extra.rentalOps.unlimitedNotSet')}
                  </Detail>
                  <Detail label={t('workspace.ui.customer')}>{renter?.display_name ?? '—'}</Detail>
                  <Detail label={t('workspace.ui.driver')}>
                    {assignedDriver
                      ? `${assignedDriver.full_name}${driverDailyRateMinor > 0 ? ` · ${formatMoney(driverDailyRateMinor, currency, { locale })} ${t('workspace.extra.rentalOps.perDayUnit')}` : ''}`
                      : t('workspace.extra.rentalOps.selfDriveLabel')}
                  </Detail>
                  {advanceMinor > 0 ? (
                    <Detail label={t('workspace.extra.rentalOps.advancePaidNow')}>
                      {formatMoney(advanceMinor, currency, { locale })}{' '}
                      {t('workspace.extra.rentalOps.viaLabel')} {advanceMethodLabel}
                      {advanceReference.trim() ? ` · ${advanceReference.trim()}` : ''}
                    </Detail>
                  ) : null}
                </dl>

                {conflicts.length > 0 ? (
                  <Alert
                    tone="critical"
                    title={t('workspace.extra.rentalOps.vehicleCommittedElsewhere')}
                  >
                    {conflicts.map((conflict) => (
                      <p key={conflict.rental_id}>
                        {t('workspace.extra.rentalOps.conflictHoldsFromTo', {
                          reference: conflict.reference,
                          from: formatDateTime(new Date(conflict.starts_at), {
                            locale,
                            timeZone: zone,
                          }),
                          to: formatDateTime(new Date(conflict.ends_at), {
                            locale,
                            timeZone: zone,
                          }),
                        })}
                      </p>
                    ))}
                  </Alert>
                ) : null}

                <Alert tone="info" title={t('workspace.extra.rentalOps.confirmingHoldsTitle')}>
                  {t('workspace.extra.rentalOps.confirmingHoldsBody')}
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
              {t('common.back')}
            </Button>

            {step === 'review' ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  onClick={() => void submit(false)}
                  isLoading={isSubmitting || createRental.isPending}
                >
                  {t('workspace.extra.rentalsUi.saveDraft')}
                </Button>
                <Button
                  variant="primary"
                  leadingIcon={<Check />}
                  onClick={() => void submit(true)}
                  isLoading={isSubmitting || createRental.isPending}
                >
                  {t('workspace.extra.rentalsUi.confirmReservation')}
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
                {t('common.continue')}
              </Button>
            )}
          </div>
        </div>

        <aside className="min-w-0 space-y-4">
          <Card>
            <CardHeader title={t('workspace.extra.rentalOps.quoteTitle')} />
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
                      current.filter((_, position) => position !== index - lockedPrefixCount),
                    )
                  }
                  // Base rental and assigned driver lines stay synced from period/rates.
                  isRemovable={(index) => index >= lockedPrefixCount}
                />
              ) : (
                <p className="text-ink-subtle text-[0.8125rem]">
                  {t('workspace.extra.rentalOps.setPeriodRateHint')}
                </p>
              )}
            </CardBody>
          </Card>

          {vehicle ? (
            <Card>
              <CardHeader title={t('workspace.extra.rentalOps.chosenVehicle')} />
              <CardBody className="space-y-1">
                <p className="text-ink text-[0.875rem] font-medium">
                  {vehicle.make} {vehicle.model}
                </p>
                <p className="identifier text-ink-subtle text-[0.75rem]">
                  {vehicle.registration_plate}
                </p>
                <p className="text-ink-muted text-[0.75rem]">
                  {t('workspace.extra.rentalOps.listedAtPerDay', {
                    amount: formatMoney(vehicle.daily_rate_minor, vehicle.currency, { locale }),
                  })}
                </p>
              </CardBody>
            </Card>
          ) : null}

          {assignedDriver ? (
            <Card>
              <CardHeader title={t('workspace.extra.rentalOps.assignedDriverCard')} />
              <CardBody className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-ink text-[0.875rem] font-medium">{assignedDriver.full_name}</p>
                  <Badge tone="neutral">{DRIVER_TYPE_LABELS[assignedDriver.driver_type]}</Badge>
                </div>
                {driverDailyRateMinor > 0 ? (
                  <p className="text-ink-muted text-[0.75rem]">
                    {formatMoney(driverDailyRateMinor, currency, { locale })}{' '}
                    {t('workspace.extra.rentalOps.perDayUnit')}
                    {days > 0
                      ? ` · ${formatMoney(days * driverDailyRateMinor, currency, { locale })} ${t('workspace.extra.rentalOps.totalLabel').toLowerCase()} (${days} ${dayUnit(days)})`
                      : ''}
                  </p>
                ) : null}
                {driverLicenseBadge(assignedDriver, zone).state === 'expired' ? (
                  <p className="text-critical-700 flex items-start gap-1.5 text-[0.75rem]">
                    <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
                    {t('workspace.extra.rentalOps.driverLicenceExpired')}
                  </p>
                ) : null}
              </CardBody>
            </Card>
          ) : null}
        </aside>
      </div>

      <QuickCustomerDialog
        open={quickCustomerOpen}
        onOpenChange={setQuickCustomerOpen}
        onCreated={(customer) => setRenter(customer)}
      />

      <QuickDriverDialog
        open={quickDriverOpen}
        onOpenChange={setQuickDriverOpen}
        onCreated={selectAssignedDriver}
      />

      <div className="border-line bg-surface/95 sticky bottom-0 z-30 -mx-4 flex items-center justify-between gap-2 border-t px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md sm:-mx-6 sm:px-6 lg:hidden">
        <Button
          variant="ghost"
          leadingIcon={<ArrowLeft />}
          onClick={goBack}
          disabled={stepIndex === 0}
        >
          {t('workspace.extra.rentalOps.backBtn')}
        </Button>

        {step === 'review' ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void submit(false)}
              isLoading={isSubmitting || createRental.isPending}
            >
              {t('workspace.extra.rentalOps.saveDraftShort')}
            </Button>
            <Button
              variant="primary"
              leadingIcon={<Check />}
              onClick={() => void submit(true)}
              isLoading={isSubmitting || createRental.isPending}
            >
              {t('workspace.extra.rentalOps.confirmShort')}
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            {days > 0 ? (
              <div className="text-end">
                <p className="text-ink-subtle text-xs leading-none">
                  {t('workspace.extra.rentalOps.totalLabel')}
                </p>
                <p data-numeric="" className="text-ink mt-0.5 text-sm font-semibold">
                  {formatMoney(quote.totalMinor, currency, { locale })}
                </p>
              </div>
            ) : null}
            <Button
              variant="primary"
              className="min-w-[7.5rem]"
              trailingIcon={<ArrowRight />}
              onClick={goNext}
              disabled={
                (step === 'period' && !canLeavePeriod) ||
                (step === 'vehicle' && !canLeaveVehicle) ||
                (step === 'people' && !canLeavePeople) ||
                (step === 'pricing' && !canLeavePricing)
              }
            >
              {t('workspace.extra.rentalOps.continueBtn')}
            </Button>
          </div>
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
}: {
  customer: CustomerDirectoryEntry
  onClear: () => void
}) {
  const { t } = useAppTranslation()
  return (
    <div className="border-line flex items-center gap-3 rounded-md border px-3 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="text-ink truncate text-[0.8125rem] font-medium">{customer.display_name}</p>
        <p className="text-ink-subtle truncate text-[0.75rem]">
          {[customer.phone, customer.city, customer.country_code].filter(Boolean).join(' · ') ||
            t('workspace.extra.rentalOps.noContactOnFile')}
        </p>
      </div>
      <Button
        variant="ghost"
        size="sm"
        onClick={onClear}
        aria-label={t('workspace.extra.rentalOps.chooseSomeoneElse')}
      >
        <X className="size-3.5" aria-hidden="true" />
      </Button>
    </div>
  )
}

function SelectedDriver({
  driver,
  days,
  dailyRateMinor,
  currency,
  locale,
  timeZone,
  onClear,
}: {
  driver: Driver
  days: number
  dailyRateMinor: number
  currency: string
  locale: string
  timeZone: string
  onClear: () => void
}) {
  const { t } = useAppTranslation()
  const badge = driverLicenseBadge(driver, timeZone)
  const dayUnit =
    days === 1 ? t('workspace.extra.rentalOps.daySingle') : t('workspace.extra.rentalOps.dayPlural')
  return (
    <div className="border-line flex items-center gap-3 rounded-md border px-3 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-ink truncate text-[0.8125rem] font-medium">{driver.full_name}</p>
          <Badge tone="neutral">{DRIVER_TYPE_LABELS[driver.driver_type]}</Badge>
          {badge.state === 'expired' ? <Badge tone={badge.tone}>{badge.label}</Badge> : null}
        </div>
        <p className="text-ink-subtle mt-0.5 truncate text-[0.75rem]">
          {dailyRateMinor > 0
            ? `${formatMoney(dailyRateMinor, currency, { locale })} ${t('workspace.extra.rentalOps.perDayUnit')}${days > 0 ? ` · ${formatMoney(days * dailyRateMinor, currency, { locale })} (${days} ${dayUnit})` : ''}`
            : t('workspace.extra.rentalOps.noDailyDriverFee')}
          {driver.phone ? ` · ${driver.phone}` : ''}
        </p>
      </div>
      <Button
        variant="ghost"
        size="sm"
        onClick={onClear}
        aria-label={t('workspace.extra.rentalOps.removeDriver')}
      >
        <X className="size-3.5" aria-hidden="true" />
      </Button>
    </div>
  )
}
