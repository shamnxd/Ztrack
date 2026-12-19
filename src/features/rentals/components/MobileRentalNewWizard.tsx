import {
  AlertTriangle,
  ArrowLeft,
  CarFront,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Landmark,
  MapPin,
  MessageCircle,
  Pencil,
  PlusCircle,
  Search,
  Shield,
  ShieldCheck,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { Alert, Button, Field, Input, Select, Skeleton, Textarea } from '@/components/ui'
import { DriverLicenceBadge } from '@/features/customers/components/CustomerBadges'
import { useCustomerList } from '@/features/customers/queries'
import {
  type AgreementMetaDraft,
  type CommissionDraftState,
  computeCommissionBreakdown,
} from '@/features/rentals/commission'
import { AddChargeForm } from '@/features/rentals/components/AddChargeForm'
import { AgreementMetaFields } from '@/features/rentals/components/AgreementMetaFields'
import { CommissionFields } from '@/features/rentals/components/CommissionFields'
import { DriverPicker } from '@/features/rentals/components/DriverPicker'
import { GracePeriodField } from '@/features/rentals/components/GracePeriodField'
import {
  calculateMonthlyHireMinor,
  describeDayRounding,
  formatTaxRate,
  type QuoteLine,
} from '@/features/rentals/pricing'
import { useAvailableVehicles } from '@/features/rentals/queries'
import { useVehicleList, useVehicleThumbnails } from '@/features/vehicles/queries'
import type { ComplianceOptions } from '@/lib/compliance/expiry'
import { formatDate, formatDateTime } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { matchesArabicSearch } from '@/lib/i18n/arabic'
import { formatCurrencyZeroPlaceholder, formatMoney, getCurrencySymbol } from '@/lib/money/money'
import { shouldSplitIndiaGst } from '@/lib/money/tax'
import { cn } from '@/lib/utils/cn'
import type {
  CustomerDirectoryEntry,
  Driver,
  PaymentMethod,
  RentalRatePlan,
  VehicleFleetEntry,
} from '@/types/database'

export type MobileWizardStep = 'when' | 'vehicle' | 'customer' | 'review'

export interface MobileConfirmedRentalSummary {
  readonly id: string
  readonly reference: string
  readonly totalMinor: number
  readonly advanceMinor: number
  readonly advanceMethodLabel: string
  readonly vehicleLabel: string
  readonly customerName: string
  readonly customerPhone: string | null
  readonly hasLicense: boolean
  readonly startsAtIso: string
  readonly endsAtIso: string
}

export interface MobileRentalNewWizardProps {
  step: MobileWizardStep
  onStepChange: (step: MobileWizardStep) => void
  confirmedSummary: MobileConfirmedRentalSummary | null
  quotePrefill: {
    readonly quotationNumber: string
    readonly recipientName: string
    readonly vehicleModel: string | null
  } | null
  locale: string
  timeZone: string
  currency: string
  countryCode: string | null
  compliance: ComplianceOptions
  startsAtLocal: string
  endsAtLocal: string
  startsAt: Date | null
  endsAt: Date | null
  days: number
  daysDraft: string | null
  onChangeDaysDraft: (value: string) => void
  onBlurDaysDraft: () => void
  returnGraceMinutes: number
  onChangeReturnGrace: (minutes: number) => void
  periodIsValid: boolean
  onChangeStartLocal: (value: string) => void
  onChangeEndLocal: (value: string) => void
  onSetCalendarDates: (startYmd: string, endYmd: string) => void
  pickupLocation: string
  returnLocation: string
  onChangePickupLocation: (value: string) => void
  onChangeReturnLocation: (value: string) => void
  vehicle: VehicleFleetEntry | null
  onSelectVehicle: (vehicle: VehicleFleetEntry) => void
  prefillVehicleLost: boolean
  vehicleExpiredAlerts: readonly string[]
  ackExpiredVehicle: boolean
  onAckExpiredVehicle: (checked: boolean) => void
  renter: CustomerDirectoryEntry | null
  onSelectRenter: (customer: CustomerDirectoryEntry) => void
  assignedDriver: Driver | null
  onSelectAssignedDriver: (driver: Driver) => void
  onClearAssignedDriver: () => void
  driverDailyRate: string
  driverDailyRateMinor: number
  onChangeDriverDailyRate: (value: string) => void
  canCreateCustomer: boolean
  canCreateDriver: boolean
  onOpenQuickCustomer: () => void
  onOpenQuickDriver: () => void
  underageIssues: readonly string[]
  assignedDriverConflictMessage: string | null
  ratePlan: RentalRatePlan
  ratePlanOptions: ReadonlyArray<{ readonly value: RentalRatePlan; readonly label: string }>
  onChangeRatePlan: (plan: RentalRatePlan) => void
  dailyRate: string
  dailyRateMinor: number
  onChangeDailyRate: (value: string) => void
  monthlyRate: string
  monthlyRateMinor: number
  monthlyDays: number
  onChangeMonthlyRate: (value: string) => void
  deposit: string
  onChangeDeposit: (value: string) => void
  taxEnabled: boolean
  taxPercent: string
  onChangeTaxPercent: (value: string) => void
  onChangeTaxLabel: (value: string) => void
  kmsAllowedDraft: string | null
  kmsAllowedInput: string
  kmsAllowedError: string | null
  resolvedKmsAllowed: number | null
  defaultAllowedKm: number
  onChangeKmsAllowedDraft: (value: string | null) => void
  excessKmRateInput: string
  excessKmRateError: string | null
  resolvedExcessKmRateMinor: number
  onChangeExcessKmRateDraft: (value: string) => void
  quoteLines: readonly QuoteLine[]
  lockedPrefixCount: number
  maxDiscountMinor: number
  onAddExtraLine: (line: QuoteLine) => void
  onRemoveExtraLine: (quoteLineIndex: number) => void
  quoteTotalMinor: number
  quoteSubtotalMinor: number
  quoteTaxMinor: number
  taxLabel: string
  taxRateBps: number
  depositMinor: number
  hasCommissionPricing: boolean
  commissionDraft: CommissionDraftState
  onChangeCommissionDraft: (next: CommissionDraftState) => void
  hasBilingualAgreement: boolean
  agreementMeta: AgreementMetaDraft
  onChangeAgreementMeta: (next: AgreementMetaDraft) => void
  canRecordPayment: boolean
  methodOptions: ReadonlyArray<{ readonly value: PaymentMethod; readonly label: string }>
  advanceAmount: string
  onChangeAdvanceAmount: (value: string) => void
  advanceMinor: number
  advanceError: string | null
  advanceMethod: PaymentMethod
  onChangeAdvanceMethod: (method: PaymentMethod) => void
  advanceReference: string
  onChangeAdvanceReference: (value: string) => void
  onPayFullTotal: () => void
  onClearAdvance: () => void
  conflicts: ReadonlyArray<{
    readonly rental_id: string
    readonly reference: string
    readonly starts_at: string
    readonly ends_at: string
  }>
  notes: string
  onChangeNotes: (value: string) => void
  canLeaveWhen: boolean
  canLeaveVehicle: boolean
  canLeaveCustomer: boolean
  canLeaveReview: boolean
  isSubmitting: boolean
  onSubmit: (confirm: boolean) => void
  onNavigateDone: (rentalId: string) => void
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'C'
  if (parts.length === 1) return (parts[0]?.slice(0, 2) ?? 'C').toUpperCase()
  return `${parts[0]?.[0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase()
}

function pad2(n: number) {
  return String(n).padStart(2, '0')
}

function toYmd(year: number, monthZero: number, day: number) {
  return `${year}-${pad2(monthZero + 1)}-${pad2(day)}`
}

const STEP_ORDER: readonly MobileWizardStep[] = ['when', 'vehicle', 'customer', 'review']

export function MobileRentalNewWizard({
  step,
  onStepChange,
  confirmedSummary,
  quotePrefill,
  locale,
  timeZone,
  currency,
  countryCode,
  compliance,
  startsAtLocal,
  endsAtLocal,
  startsAt,
  endsAt,
  days,
  daysDraft,
  onChangeDaysDraft,
  onBlurDaysDraft,
  returnGraceMinutes,
  onChangeReturnGrace,
  periodIsValid,
  onChangeStartLocal,
  onChangeEndLocal,
  onSetCalendarDates,
  pickupLocation,
  returnLocation,
  onChangePickupLocation,
  onChangeReturnLocation,
  vehicle,
  onSelectVehicle,
  prefillVehicleLost,
  vehicleExpiredAlerts,
  ackExpiredVehicle,
  onAckExpiredVehicle,
  renter,
  onSelectRenter,
  assignedDriver,
  onSelectAssignedDriver,
  onClearAssignedDriver,
  driverDailyRate,
  driverDailyRateMinor,
  onChangeDriverDailyRate,
  canCreateCustomer,
  canCreateDriver,
  onOpenQuickCustomer,
  onOpenQuickDriver,
  underageIssues,
  assignedDriverConflictMessage,
  ratePlan,
  ratePlanOptions,
  onChangeRatePlan,
  dailyRate,
  dailyRateMinor,
  onChangeDailyRate,
  monthlyRate,
  monthlyRateMinor,
  monthlyDays,
  onChangeMonthlyRate,
  deposit,
  onChangeDeposit,
  taxEnabled,
  taxPercent,
  onChangeTaxPercent,
  onChangeTaxLabel,
  kmsAllowedDraft,
  kmsAllowedInput,
  kmsAllowedError,
  resolvedKmsAllowed,
  defaultAllowedKm,
  onChangeKmsAllowedDraft,
  excessKmRateInput,
  excessKmRateError,
  resolvedExcessKmRateMinor,
  onChangeExcessKmRateDraft,
  quoteLines,
  lockedPrefixCount,
  maxDiscountMinor,
  onAddExtraLine,
  onRemoveExtraLine,
  quoteTotalMinor,
  quoteTaxMinor,
  taxLabel,
  taxRateBps,
  depositMinor,
  hasCommissionPricing,
  commissionDraft,
  onChangeCommissionDraft,
  hasBilingualAgreement,
  agreementMeta,
  onChangeAgreementMeta,
  canRecordPayment,
  methodOptions,
  advanceAmount,
  onChangeAdvanceAmount,
  advanceMinor,
  advanceError,
  advanceMethod,
  onChangeAdvanceMethod,
  advanceReference,
  onChangeAdvanceReference,
  onPayFullTotal,
  onClearAdvance,
  conflicts,
  notes,
  onChangeNotes,
  canLeaveWhen,
  canLeaveVehicle,
  canLeaveCustomer,
  canLeaveReview,
  isSubmitting,
  onSubmit,
  onNavigateDone,
}: MobileRentalNewWizardProps) {
  const { t } = useAppTranslation()

  // Step 1 Calendar month navigation & active date box
  const initialYmd = startsAtLocal.slice(0, 10)
  const initialYear = Number(initialYmd.slice(0, 4)) || new Date().getFullYear()
  const initialMonthZero = (Number(initialYmd.slice(5, 7)) || new Date().getMonth() + 1) - 1
  const [calYear, setCalYear] = useState(initialYear)
  const [calMonthZero, setCalMonthZero] = useState(initialMonthZero)
  const [selectingEnd, setSelectingEnd] = useState(false)
  const [showLocationsEditor, setShowLocationsEditor] = useState(false)
  const [showGraceEditor, setShowGraceEditor] = useState(false)

  // Step 2 vehicle filter
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [vehicleSearch, setVehicleSearch] = useState('')

  // Step 3 customer search & driver switch
  const [custDraft, setCustDraft] = useState('')
  const [custSearch, setCustSearch] = useState('')
  const [showDriverSection, setShowDriverSection] = useState(Boolean(assignedDriver))

  // Step 4 inline toggles
  const [showPricingEditor, setShowPricingEditor] = useState(false)
  const [showChargesEditor, setShowChargesEditor] = useState(false)
  const [showDistanceEditor, setShowDistanceEditor] = useState(false)
  const [showCommissionEditor, setShowCommissionEditor] = useState(false)
  const [showAgreementEditor, setShowAgreementEditor] = useState(false)
  const [collectAdvanceToggle, setCollectAdvanceToggle] = useState(advanceMinor > 0)

  const commissionBreakdown = useMemo(
    () =>
      hasCommissionPricing
        ? computeCommissionBreakdown(commissionDraft, days, currency, quoteTotalMinor, monthlyDays)
        : null,
    [hasCommissionPricing, commissionDraft, days, currency, quoteTotalMinor, monthlyDays],
  )
  const dayUnit = (count: number) =>
    count === 1
      ? t('workspace.extra.rentalOps.daySingle')
      : t('workspace.extra.rentalOps.dayPlural')
  const ratePlanLabel =
    ratePlanOptions.find((option) => option.value === ratePlan)?.label ?? ratePlan

  useEffect(() => {
    const timer = setTimeout(() => setCustSearch(custDraft), 250)
    return () => clearTimeout(timer)
  }, [custDraft])

  const availabilityQuery = useAvailableVehicles(
    startsAt ? startsAt.toISOString() : null,
    endsAt ? endsAt.toISOString() : null,
  )
  const fleetQuery = useVehicleList({ sort: 'newest', pageSize: 100 })
  const customersQuery = useCustomerList({ search: custSearch, sort: 'name', pageSize: 15 })

  const allVehicles = useMemo(() => fleetQuery.data?.rows ?? [], [fleetQuery.data])
  const availableSet = useMemo(
    () => new Set(availabilityQuery.data ?? []),
    [availabilityQuery.data],
  )
  const vehicleIds = useMemo(() => allVehicles.map((v) => v.vehicle_id), [allVehicles])
  const thumbnails = useVehicleThumbnails(vehicleIds)

  const categories = useMemo(() => {
    const set = new Set<string>()
    for (const v of allVehicles) {
      if (v.category) set.add(v.category)
    }
    return ['all', ...Array.from(set).sort()]
  }, [allVehicles])

  const filteredVehicles = useMemo(() => {
    const term = vehicleSearch.trim().toLowerCase()
    const list = allVehicles.filter((v) => {
      if (categoryFilter !== 'all' && v.category !== categoryFilter) return false
      if (!term) return true
      return matchesArabicSearch(term, [v.make, v.model, v.registration_plate, v.category])
    })
    return list.sort((a, b) => {
      const aFree = availableSet.has(a.vehicle_id) ? 0 : 1
      const bFree = availableSet.has(b.vehicle_id) ? 0 : 1
      return aFree - bFree
    })
  }, [allVehicles, categoryFilter, vehicleSearch, availableSet])

  const freeVehicleCount = useMemo(
    () => allVehicles.filter((v) => availableSet.has(v.vehicle_id)).length,
    [allVehicles, availableSet],
  )

  const startYmd = startsAtLocal.slice(0, 10)
  const endYmd = endsAtLocal.slice(0, 10)

  const money = (minor: number) => formatMoney(minor, currency, { locale })

  // Screen 14: Confirmed summary
  if (confirmedSummary) {
    const balanceAtPickup = Math.max(confirmedSummary.totalMinor - confirmedSummary.advanceMinor, 0)
    const waDigits = confirmedSummary.customerPhone?.replace(/[^0-9]/g, '') ?? ''
    const waHref = waDigits
      ? `https://wa.me/${waDigits}?text=${encodeURIComponent(
          `Hello ${confirmedSummary.customerName}, your booking ${confirmedSummary.reference} for ${confirmedSummary.vehicleLabel} is confirmed! Total: ${money(confirmedSummary.totalMinor)}.`,
        )}`
      : null

    return (
      <div className="space-y-6 pb-8 pt-6">
        <div className="flex flex-col items-center px-4 text-center">
          <div className="bg-positive-50 text-positive-700 flex size-[84px] items-center justify-center rounded-full">
            <Check className="size-11 stroke-[2.5]" aria-hidden="true" />
          </div>
          <h1 className="text-ink mt-5 text-[28px] font-bold tracking-[-0.02em]">
            Rental confirmed
          </h1>
          <p className="text-ink-muted mt-1.5 max-w-[320px] text-[16px] leading-[1.45]">
            {confirmedSummary.vehicleLabel} is reserved for {confirmedSummary.customerName},{' '}
            {formatDate(new Date(confirmedSummary.startsAtIso), { locale, timeZone })} →{' '}
            {formatDate(new Date(confirmedSummary.endsAtIso), { locale, timeZone })}.
          </p>
        </div>

        <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[20px] px-4">
          <div className="flex items-center justify-between py-3.5 text-[15px]">
            <span className="text-ink-muted">Rental</span>
            <span className="identifier text-ink font-semibold">{confirmedSummary.reference}</span>
          </div>
          <div className="flex items-center justify-between py-3.5 text-[15px]">
            <span className="text-ink-muted">Total</span>
            <span data-numeric="" className="text-ink font-semibold">
              {money(confirmedSummary.totalMinor)}
            </span>
          </div>
          {confirmedSummary.advanceMinor > 0 ? (
            <div className="flex items-center justify-between py-3.5 text-[15px]">
              <span className="text-ink-muted">Advance received</span>
              <span data-numeric="" className="text-positive-700 font-semibold">
                {money(confirmedSummary.advanceMinor)} · {confirmedSummary.advanceMethodLabel}
              </span>
            </div>
          ) : null}
          <div className="flex items-center justify-between py-3.5 text-[15px]">
            <span className="text-ink-muted">Balance at pick-up</span>
            <span data-numeric="" className="text-ink font-semibold">
              {money(balanceAtPickup)}
            </span>
          </div>
        </div>

        {!confirmedSummary.hasLicense ? (
          <div className="bg-caution-50 text-caution-700 flex items-center gap-2.5 rounded-[14px] px-4 py-3 text-[14px]">
            <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
            <span>
              Add {confirmedSummary.customerName.split(' ')[0]}&apos;s driving licence before
              handover.
            </span>
          </div>
        ) : null}

        <div className="space-y-2.5 pt-2">
          {waHref ? (
            <a
              href={waHref}
              target="_blank"
              rel="noreferrer"
              className="bg-positive-600 flex h-[52px] w-full items-center justify-center gap-2 rounded-[15px] text-[17px] font-semibold text-white shadow-sm"
            >
              <MessageCircle className="size-5" aria-hidden="true" />
              <span>Send agreement on WhatsApp</span>
            </a>
          ) : null}

          <button
            type="button"
            onClick={() => onNavigateDone(confirmedSummary.id)}
            className="bg-surface border-line text-ink flex h-[52px] w-full items-center justify-center rounded-[15px] border text-[17px] font-semibold"
          >
            Done
          </button>
        </div>
      </div>
    )
  }

  const currentIdx = STEP_ORDER.indexOf(step)
  const monthDate = new Date(Date.UTC(calYear, calMonthZero, 1))
  const monthHeading = new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(monthDate)
  const firstWeekdayMon0 = (monthDate.getUTCDay() + 6) % 7
  const daysInMonth = new Date(Date.UTC(calYear, calMonthZero + 1, 0)).getUTCDate()

  const handleCalendarDayClick = (dayNum: number) => {
    const clickedYmd = toYmd(calYear, calMonthZero, dayNum)
    if (!selectingEnd || clickedYmd <= startYmd) {
      onSetCalendarDates(clickedYmd, clickedYmd >= endYmd ? clickedYmd : endYmd)
      setSelectingEnd(true)
    } else {
      onSetCalendarDates(startYmd, clickedYmd)
      setSelectingEnd(false)
    }
  }

  return (
    <div className="space-y-4 pb-28">
      {/* Top Wizard Header */}
      <div className="space-y-2 pt-1">
        <div className="flex items-center justify-between">
          {currentIdx === 0 ? (
            <Link to={paths.rentals} className="text-brand-800 text-[16px] font-medium">
              {t('common.cancel')}
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => {
                const prev = STEP_ORDER[currentIdx - 1]
                if (prev) onStepChange(prev)
              }}
              aria-label={t('workspace.extra.rentalsUi.previousBtn')}
              className="text-brand-800 inline-flex items-center gap-1 text-[16px] font-medium"
            >
              <ArrowLeft className="size-5 rtl:rotate-180" aria-hidden="true" />
              <span>Back</span>
            </button>
          )}
          <span className="text-ink text-[17px] font-semibold">
            {t('workspace.pages.newRentalTitle')}
          </span>
          <span className="text-ink-subtle text-[15px] font-medium">{currentIdx + 1} of 4</span>
        </div>

        {/* 4-segment progress bar */}
        <div className="grid grid-cols-4 gap-1.5">
          {STEP_ORDER.map((s, idx) => (
            <div
              key={s}
              className={cn(
                'h-1 rounded-full transition-colors',
                idx <= currentIdx ? 'bg-brand-600' : 'bg-surface-inset',
              )}
            />
          ))}
        </div>
      </div>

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

      {/* STEP 1 · WHEN IS IT? */}
      {step === 'when' ? (
        <div className="space-y-3.5">
          <h1 className="text-ink px-1 pt-1 text-[26px] font-bold tracking-[-0.02em]">
            When is it?
          </h1>

          {/* Pick-up & Return dual interactive boxes */}
          <div className="grid grid-cols-2 gap-2.5">
            <div
              onClick={() => setSelectingEnd(false)}
              className={cn(
                'mobile-v2-card cursor-pointer space-y-1.5 rounded-[16px] border px-3 py-2.5 transition-colors',
                !selectingEnd ? 'border-brand-600 ring-brand-600/20 ring-1' : 'border-line/70',
              )}
            >
              <p className="text-ink-subtle text-[11.5px] font-semibold uppercase tracking-[0.4px]">
                Pick-up
              </p>
              <p className="text-ink truncate text-[14px] font-semibold">
                {startsAt ? formatDate(startsAt, { locale, timeZone }) : 'Select date'}
              </p>
              <div onClick={(e) => e.stopPropagation()}>
                <Input
                  type="time"
                  aria-label="Pick-up time"
                  value={startsAtLocal.slice(11, 16)}
                  onChange={(e) => {
                    const tVal = e.target.value
                    if (tVal) onChangeStartLocal(`${startYmd}T${tVal}`)
                  }}
                  className="bg-surface-inset/70 border-line/70 text-brand-800 h-9 rounded-[10px] text-[13px] font-semibold sm:h-9"
                />
              </div>
            </div>

            <div
              onClick={() => setSelectingEnd(true)}
              className={cn(
                'mobile-v2-card cursor-pointer space-y-1.5 rounded-[16px] border px-3 py-2.5 transition-colors',
                selectingEnd ? 'border-brand-600 ring-brand-600/20 ring-1' : 'border-line/70',
              )}
            >
              <p className="text-ink-subtle text-[11.5px] font-semibold uppercase tracking-[0.4px]">
                Return
              </p>
              <p className="text-ink truncate text-[14px] font-semibold">
                {endsAt ? formatDate(endsAt, { locale, timeZone }) : 'Select date'}
              </p>
              <div onClick={(e) => e.stopPropagation()}>
                <Input
                  type="time"
                  aria-label="Return time"
                  value={endsAtLocal.slice(11, 16)}
                  onChange={(e) => {
                    const tVal = e.target.value
                    if (tVal) onChangeEndLocal(`${endYmd}T${tVal}`)
                  }}
                  className="bg-surface-inset/70 border-line/70 text-brand-800 h-9 rounded-[10px] text-[13px] font-semibold sm:h-9"
                />
              </div>
            </div>
          </div>

          {/* Interactive Range Calendar */}
          <div className="mobile-v2-card rounded-[20px] p-3.5">
            <div className="flex items-center justify-between px-1 pb-2.5">
              <p className="text-ink text-[17px] font-bold">{monthHeading}</p>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    if (calMonthZero === 0) {
                      setCalYear((y) => y - 1)
                      setCalMonthZero(11)
                    } else {
                      setCalMonthZero((m) => m - 1)
                    }
                  }}
                  aria-label="Previous month"
                  className="text-ink-muted hover:text-ink p-1"
                >
                  <ChevronLeft className="size-5 rtl:rotate-180" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (calMonthZero === 11) {
                      setCalYear((y) => y + 1)
                      setCalMonthZero(0)
                    } else {
                      setCalMonthZero((m) => m + 1)
                    }
                  }}
                  aria-label="Next month"
                  className="text-ink-muted hover:text-ink p-1"
                >
                  <ChevronRight className="size-5 rtl:rotate-180" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 pb-1.5 text-center">
              {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
                <span key={i} className="text-ink-subtle text-[12px] font-semibold">
                  {d}
                </span>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-y-1 text-center">
              {Array.from({ length: firstWeekdayMon0 }).map((_, idx) => (
                <div key={`blank-${idx}`} className="h-10" />
              ))}
              {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((dayNum) => {
                const ymd = toYmd(calYear, calMonthZero, dayNum)
                const isStart = ymd === startYmd
                const isEnd = ymd === endYmd
                const inRange = ymd > startYmd && ymd < endYmd

                return (
                  <button
                    key={ymd}
                    type="button"
                    onClick={() => handleCalendarDayClick(dayNum)}
                    className={cn(
                      'flex h-10 items-center justify-center text-[15px] font-medium transition-colors',
                      isStart || isEnd
                        ? 'bg-brand-600 text-ink-on-brand rounded-full font-bold'
                        : inRange
                          ? 'bg-brand-50 text-brand-800 rounded-lg'
                          : 'text-ink hover:bg-surface-inset rounded-full',
                    )}
                  >
                    {dayNum}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Billing rule + duration & grace period */}
          <div className="mobile-v2-card space-y-3 rounded-[18px] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-ink text-[15px] font-semibold">
                  {t('workspace.extra.rentalOps.numberOfDaysLabel')}
                </p>
                {periodIsValid && startsAt && endsAt ? (
                  <p className="text-ink-muted text-[12.5px] leading-snug">
                    {describeDayRounding(startsAt, endsAt, returnGraceMinutes)}
                  </p>
                ) : (
                  <p className="text-critical-600 text-[12.5px]">
                    {t('workspace.extra.rentalsUi.returnAfterCollection')}
                  </p>
                )}
              </div>
              <div className="w-28 shrink-0">
                <Input
                  type="number"
                  min={1}
                  max={3650}
                  numeric
                  aria-label={t('workspace.extra.rentalOps.numberOfDaysLabel')}
                  suffix={dayUnit(days > 0 ? days : 1)}
                  value={daysDraft ?? (days > 0 ? String(days) : '')}
                  onChange={(e) => onChangeDaysDraft(e.target.value)}
                  onBlur={onBlurDaysDraft}
                  className="font-semibold"
                />
              </div>
            </div>

            <div className="border-line border-t pt-2.5">
              <button
                type="button"
                onClick={() => setShowGraceEditor((v) => !v)}
                className="flex w-full items-center justify-between text-start text-[13.5px]"
              >
                <span className="text-ink-muted font-medium">
                  {t('workspace.extra.rentalOps.gracePeriodLabel')}:{' '}
                  <span className="text-ink font-semibold">
                    {returnGraceMinutes > 0
                      ? `${returnGraceMinutes} min`
                      : t('workspace.extra.rentalOps.graceNoneOption')}
                  </span>
                </span>
                <ChevronDown
                  className={cn(
                    'text-ink-subtle size-4 transition-transform',
                    showGraceEditor && 'rotate-180',
                  )}
                  aria-hidden="true"
                />
              </button>
              {showGraceEditor ? (
                <div className="mt-2.5">
                  <GracePeriodField
                    label={t('workspace.extra.rentalOps.gracePeriodLabel')}
                    hint={t('workspace.extra.rentalOps.gracePeriodRentalHint')}
                    value={returnGraceMinutes}
                    onChange={onChangeReturnGrace}
                  />
                </div>
              ) : null}
            </div>
          </div>

          {/* Pick-up / return location row */}
          <div className="mobile-v2-card rounded-[18px] p-3.5">
            <button
              type="button"
              onClick={() => setShowLocationsEditor((v) => !v)}
              className="flex w-full items-center gap-3 text-start"
            >
              <div className="bg-surface-inset text-ink-muted flex size-9 shrink-0 items-center justify-center rounded-[10px]">
                <MapPin className="size-[18px]" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-ink truncate text-[16px] font-semibold">
                  {pickupLocation.trim() || 'Branch / hand-over point'}
                </p>
                <p className="text-ink-muted truncate text-[13.5px]">
                  Pick-up and return · {showLocationsEditor ? 'hide' : 'change'}
                </p>
              </div>
              <ChevronRight className="text-ink-subtle size-4 shrink-0 rtl:rotate-180" />
            </button>
            {showLocationsEditor ? (
              <div className="border-line mt-3 grid gap-2.5 border-t pt-3">
                <Input
                  value={pickupLocation}
                  onChange={(e) => onChangePickupLocation(e.target.value)}
                  placeholder="Pick-up location"
                />
                <Input
                  value={returnLocation}
                  onChange={(e) => onChangeReturnLocation(e.target.value)}
                  placeholder="Return location (if different)"
                />
              </div>
            ) : null}
          </div>

          <div className="from-canvas via-canvas fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t to-transparent px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              disabled={!canLeaveWhen}
              onClick={() => onStepChange('vehicle')}
              className="bg-brand-600 text-ink-on-brand flex h-[52px] w-full items-center justify-center rounded-[15px] text-[17px] font-semibold disabled:opacity-50"
            >
              {t('workspace.extra.rentalOps.continueBtn')}
            </button>
          </div>
        </div>
      ) : null}

      {/* STEP 2 · CHOOSE A VEHICLE */}
      {step === 'vehicle' ? (
        <div className="space-y-3.5">
          <div className="px-1 pt-1">
            <h1 className="text-ink text-[26px] font-bold tracking-[-0.02em]">Choose a vehicle</h1>
            {startsAt && endsAt ? (
              <p className="text-ink-muted mt-0.5 text-[15px]">
                {freeVehicleCount} free for {formatDate(startsAt, { locale, timeZone })} →{' '}
                {formatDate(endsAt, { locale, timeZone })}
              </p>
            ) : null}
          </div>

          {/* Search */}
          <div className="bg-surface-inset flex h-10 items-center gap-2 rounded-[12px] px-3">
            <Search className="text-ink-subtle size-[18px] shrink-0" aria-hidden="true" />
            <input
              type="search"
              value={vehicleSearch}
              onChange={(e) => setVehicleSearch(e.target.value)}
              placeholder="Model or plate..."
              className="text-ink placeholder:text-ink-subtle min-w-0 flex-1 bg-transparent text-[16px] focus:outline-none"
            />
          </div>

          {/* Category filter pills */}
          <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
            {categories.map((cat) => {
              const selected = categoryFilter === cat
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={cn(
                    'h-[34px] shrink-0 rounded-full border px-3.5 text-[14px] font-medium transition-colors',
                    selected
                      ? 'border-brand-600 bg-brand-600 text-ink-on-brand'
                      : 'border-line bg-surface text-ink-muted',
                  )}
                >
                  {cat === 'all' ? 'All' : cat}
                </button>
              )
            })}
          </div>

          {prefillVehicleLost ? (
            <Alert tone="caution" title={t('workspace.extra.rentalOps.vehicleNoLongerFree')}>
              {t('workspace.extra.rentalOps.vehicleNoLongerFreeBody')}
            </Alert>
          ) : null}

          {vehicle && vehicleExpiredAlerts.length > 0 ? (
            <div className="bg-critical-50 text-critical-700 space-y-2 rounded-[16px] p-3.5 text-[13.5px]">
              <p className="font-semibold">
                {vehicle.make} {vehicle.model} has expired compliance documents:
              </p>
              <label className="flex items-start gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={ackExpiredVehicle}
                  onChange={(e) => onAckExpiredVehicle(e.target.checked)}
                  className="mt-1 size-4"
                />
                <span>Confirm dispatch anyway</span>
              </label>
            </div>
          ) : null}

          {fleetQuery.isPending || availabilityQuery.isPending ? (
            <div className="space-y-2.5">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-[74px] w-full rounded-[20px]" />
              ))}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredVehicles.map((v) => {
                const isFree = availableSet.has(v.vehicle_id)
                const isSelected = vehicle?.vehicle_id === v.vehicle_id
                const thumbUrl = thumbnails.get(v.vehicle_id)
                const estTotal = Math.max(days, 1) * v.daily_rate_minor

                return (
                  <button
                    key={v.vehicle_id}
                    type="button"
                    disabled={!isFree}
                    onClick={() => onSelectVehicle(v)}
                    className={cn(
                      'mobile-v2-card flex w-full items-center gap-3 rounded-[20px] px-3.5 py-3 text-start transition-all',
                      isSelected && 'border-brand-600 border-2',
                      !isFree && 'opacity-55',
                    )}
                  >
                    <div className="bg-surface-inset flex h-[46px] w-16 shrink-0 items-center justify-center overflow-hidden rounded-[12px]">
                      {thumbUrl ? (
                        <img src={thumbUrl} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <CarFront className="text-ink-subtle size-6" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-ink truncate text-[16px] font-bold">
                        {v.make} {v.model}
                      </p>
                      <p className="text-ink-muted truncate text-[13px]">
                        {[
                          v.category,
                          v.fuel_type,
                          v.transmission,
                          v.seats ? `${v.seats} seats` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      <p className="identifier text-ink-subtle truncate text-[12px]">
                        {v.registration_plate}
                      </p>
                    </div>
                    <div className="shrink-0 text-end">
                      {isFree ? (
                        <>
                          <p data-numeric="" className="text-ink text-[15px] font-bold">
                            {money(v.daily_rate_minor)}
                            <span className="text-ink-subtle text-[12px] font-normal">/d</span>
                          </p>
                          <p data-numeric="" className="text-ink-subtle text-[12.5px]">
                            {money(estTotal)}
                          </p>
                        </>
                      ) : (
                        <span className="bg-surface-inset text-ink-subtle rounded-full px-2.5 py-1 text-[12px] font-medium">
                          Unavailable
                        </span>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          )}

          <div className="from-canvas via-canvas fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t to-transparent px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              disabled={!canLeaveVehicle}
              onClick={() => onStepChange('customer')}
              className="bg-brand-600 text-ink-on-brand flex h-[52px] w-full items-center justify-center rounded-[15px] text-[17px] font-semibold disabled:opacity-50"
            >
              {vehicle
                ? `Continue with ${vehicle.make} ${vehicle.model}`
                : t('workspace.extra.rentalOps.continueBtn')}
            </button>
          </div>
        </div>
      ) : null}

      {/* STEP 3 · WHO'S RENTING? */}
      {step === 'customer' ? (
        <div className="space-y-3.5">
          <h1 className="text-ink px-1 pt-1 text-[26px] font-bold tracking-[-0.02em]">
            Who&apos;s renting?
          </h1>

          <div className="bg-surface-inset flex h-10 items-center gap-2 rounded-[12px] px-3">
            <Search className="text-ink-subtle size-[18px] shrink-0" aria-hidden="true" />
            <input
              type="search"
              value={custDraft}
              onChange={(e) => setCustDraft(e.target.value)}
              placeholder="Name, phone or licence no."
              className="text-ink placeholder:text-ink-subtle min-w-0 flex-1 bg-transparent text-[16px] focus:outline-none"
            />
          </div>

          {canCreateCustomer ? (
            <button
              type="button"
              onClick={onOpenQuickCustomer}
              className="mobile-v2-card flex min-h-[66px] w-full items-center gap-3 rounded-[18px] px-4 py-3 text-start"
            >
              <div className="bg-brand-50 text-brand-800 flex size-[42px] shrink-0 items-center justify-center rounded-full">
                <UserPlus className="size-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-brand-800 text-[16px] font-semibold">New customer</p>
                <p className="text-ink-muted text-[13.5px]">Create customer profile</p>
              </div>
            </button>
          ) : null}

          <div className="space-y-2">
            <p className="text-ink-subtle px-1 text-[13px] font-semibold tracking-[0.52px] uppercase">
              {custSearch ? 'Matches' : 'Customers'}
            </p>
            <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[18px]">
              {customersQuery.isPending ? (
                <div className="space-y-2 p-4">
                  <Skeleton className="h-11 w-full" />
                  <Skeleton className="h-11 w-full" />
                </div>
              ) : (customersQuery.data?.rows ?? []).length === 0 ? (
                <p className="text-ink-muted px-4 py-6 text-center text-[14px]">
                  No customers found.
                </p>
              ) : (
                (customersQuery.data?.rows ?? []).map((cust) => {
                  const selected = renter?.customer_id === cust.customer_id
                  return (
                    <button
                      key={cust.customer_id}
                      type="button"
                      onClick={() => onSelectRenter(cust)}
                      className={cn(
                        'flex min-h-[62px] w-full items-center gap-3 px-4 py-3 text-start transition-colors',
                        selected && 'bg-brand-50',
                      )}
                    >
                      <div className="bg-brand-50 text-brand-800 flex size-[42px] shrink-0 items-center justify-center rounded-full text-[15px] font-semibold">
                        {getInitials(cust.display_name)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-ink truncate text-[16px] font-semibold">
                          {cust.display_name}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[13px]">
                          <span className="text-ink-muted truncate">
                            {cust.phone ?? 'No phone'}
                          </span>
                          <DriverLicenceBadge customer={cust} compliance={compliance} />
                        </div>
                      </div>
                      {selected ? (
                        <Check className="text-brand-800 size-5 shrink-0" aria-hidden="true" />
                      ) : null}
                    </button>
                  )
                })
              )}
            </div>
          </div>

          {renter && !renter.has_driver_license ? (
            <div className="bg-caution-50 text-caution-700 flex items-start gap-2.5 rounded-[14px] px-3.5 py-3 text-[13.5px]">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>
                {renter.display_name} has no licence on file. You can book now; add it before
                handover.
              </span>
            </div>
          ) : null}

          {underageIssues.length > 0 ? (
            <div className="bg-critical-50 text-critical-700 rounded-[14px] px-3.5 py-3 text-[13.5px]">
              {underageIssues.join(' ')}
            </div>
          ) : null}

          {assignedDriverConflictMessage ? (
            <div className="bg-critical-50 text-critical-700 rounded-[14px] px-3.5 py-3 text-[13.5px]">
              {assignedDriverConflictMessage}
            </div>
          ) : null}

          {/* Chauffeur / another driver toggle */}
          <div className="mobile-v2-card rounded-[18px] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-ink text-[15px] font-semibold">Another person will drive</p>
                <p className="text-ink-muted text-[13px]">Assign an agency chauffeur or driver</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={showDriverSection}
                onClick={() => {
                  const next = !showDriverSection
                  setShowDriverSection(next)
                  if (!next) onClearAssignedDriver()
                }}
                className={cn(
                  'relative h-7 w-12 shrink-0 rounded-full transition-colors',
                  showDriverSection ? 'bg-brand-600' : 'bg-surface-inset',
                )}
              >
                <span
                  className={cn(
                    'block size-6 rounded-full shadow transition-transform',
                    showDriverSection
                      ? 'bg-ink-on-brand translate-x-5.5 rtl:-translate-x-5.5'
                      : 'bg-surface translate-x-0.5',
                  )}
                />
              </button>
            </div>
            {showDriverSection ? (
              <div className="border-line mt-3 space-y-2 border-t pt-3">
                <DriverPicker
                  from={startsAt?.toISOString() ?? null}
                  to={endsAt?.toISOString() ?? null}
                  selectedId={assignedDriver?.id ?? null}
                  onSelect={onSelectAssignedDriver}
                  timeZone={timeZone}
                  locale={locale}
                />
                {canCreateDriver ? (
                  <button
                    type="button"
                    onClick={onOpenQuickDriver}
                    className="text-brand-800 text-[13.5px] font-semibold"
                  >
                    + Add new driver
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="from-canvas via-canvas fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t to-transparent px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              disabled={!canLeaveCustomer}
              onClick={() => onStepChange('review')}
              className="bg-brand-600 text-ink-on-brand flex h-[52px] w-full items-center justify-center rounded-[15px] text-[17px] font-semibold disabled:opacity-50"
            >
              {t('workspace.extra.rentalOps.continueBtn')}
            </button>
          </div>
        </div>
      ) : null}

      {/* STEP 4 · REVIEW & CONFIRM */}
      {step === 'review' ? (
        <div className="space-y-3">
          <h1 className="text-ink px-1 pt-1 text-[26px] font-bold tracking-[-0.02em]">
            Review &amp; confirm
          </h1>

          {/* Vehicle + Period Summary */}
          <div className="mobile-v2-card flex items-center gap-3 rounded-[20px] px-4 py-3.5">
            <div className="bg-surface-inset flex h-[46px] w-16 shrink-0 items-center justify-center overflow-hidden rounded-[12px]">
              {vehicle && thumbnails.get(vehicle.vehicle_id) ? (
                <img
                  src={thumbnails.get(vehicle.vehicle_id)}
                  alt=""
                  className="h-full w-full object-cover"
                />
              ) : (
                <CarFront className="text-ink-subtle size-6" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-ink truncate text-[16px] font-bold">
                {vehicle?.make} {vehicle?.model}
              </p>
              <p className="identifier text-ink-muted truncate text-[13px]">
                {vehicle?.registration_plate} · {days} {dayUnit(days)} ({ratePlanLabel})
              </p>
              {startsAt && endsAt ? (
                <p className="text-ink mt-0.5 truncate text-[13.5px]">
                  {formatDate(startsAt, { locale, timeZone })} →{' '}
                  {formatDate(endsAt, { locale, timeZone })}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => onStepChange('vehicle')}
              className="text-brand-800 shrink-0 text-[15px] font-medium"
            >
              Edit
            </button>
          </div>

          {/* Customer Summary */}
          <div className="mobile-v2-card flex items-center gap-3 rounded-[20px] px-4 py-3.5">
            <div className="bg-brand-50 text-brand-800 flex size-[42px] shrink-0 items-center justify-center rounded-full text-[15px] font-semibold">
              {renter ? getInitials(renter.display_name) : 'C'}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-ink truncate text-[16px] font-semibold">
                {renter?.display_name ?? 'Customer'}
              </p>
              <p className="text-ink-muted truncate text-[13.5px]">
                {assignedDriver
                  ? `Driver: ${assignedDriver.full_name}${driverDailyRateMinor > 0 ? ` (${money(driverDailyRateMinor)}/d)` : ''}`
                  : 'Renter & driver'}
                {pickupLocation ? ` · ${pickupLocation}` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onStepChange('customer')}
              className="text-brand-800 shrink-0 text-[15px] font-medium"
            >
              Edit
            </button>
          </div>

          {/* Price Card (Rate plan, rates, driver rate, deposit, tax, line items) */}
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between px-1">
              <p className="text-ink-subtle text-[13px] font-semibold tracking-[0.52px] uppercase">
                {t('workspace.extra.rentalsUi.stepPricing')}
              </p>
              <button
                type="button"
                onClick={() => setShowPricingEditor((v) => !v)}
                className="text-brand-800 inline-flex items-center gap-1 text-[13.5px] font-medium"
              >
                <Pencil className="size-3.5" aria-hidden="true" />
                <span>{showPricingEditor ? 'Done' : 'Adjust'}</span>
              </button>
            </div>

            <div className="mobile-v2-card space-y-2.5 rounded-[20px] px-4 py-3.5">
              {showPricingEditor ? (
                <div className="border-line space-y-3 border-b pb-3.5">
                  <div className="grid grid-cols-2 gap-3">
                    <Field label={t('workspace.extra.rentalOps.rentalType')}>
                      <Select
                        value={ratePlan}
                        onChange={(e) => onChangeRatePlan(e.target.value as RentalRatePlan)}
                        options={ratePlanOptions}
                      />
                    </Field>
                    {ratePlan === 'monthly' ? (
                      <Field
                        label={t('workspace.extra.rentalOps.monthlyRateLabel')}
                        required={dailyRateMinor <= 0}
                      >
                        <Input
                          value={monthlyRate}
                          inputMode="decimal"
                          prefix={getCurrencySymbol(currency, locale)}
                          placeholder={formatCurrencyZeroPlaceholder(currency)}
                          onChange={(e) => onChangeMonthlyRate(e.target.value)}
                        />
                      </Field>
                    ) : (
                      <Field label={t('workspace.extra.rentalOps.dailyRateLabel')} required>
                        <Input
                          value={dailyRate}
                          inputMode="decimal"
                          prefix={getCurrencySymbol(currency, locale)}
                          placeholder={formatCurrencyZeroPlaceholder(currency)}
                          onChange={(e) => onChangeDailyRate(e.target.value)}
                        />
                      </Field>
                    )}
                  </div>

                  {ratePlan === 'monthly' ? (
                    <p className="text-ink-subtle text-[12px] leading-snug">
                      {monthlyRateMinor > 0
                        ? t('workspace.extra.rentalOps.monthlyRateCalcHint', {
                            days: Math.max(days, 1),
                            dayUnit: dayUnit(Math.max(days, 1)),
                            baseDays: monthlyDays,
                            amount: money(
                              calculateMonthlyHireMinor(
                                Math.max(days, 1),
                                monthlyRateMinor,
                                monthlyDays,
                              ),
                            ),
                          })
                        : t('workspace.extra.rentalOps.monthlyRateFallbackHint', {
                            baseDays: monthlyDays,
                            dailyRate: money(dailyRateMinor),
                          })}
                    </p>
                  ) : null}

                  <div className="grid grid-cols-2 gap-3">
                    <Field label={t('workspace.extra.rentalOps.depositLabel')}>
                      <Input
                        value={deposit}
                        inputMode="decimal"
                        prefix={getCurrencySymbol(currency, locale)}
                        placeholder={formatCurrencyZeroPlaceholder(currency)}
                        onChange={(e) => onChangeDeposit(e.target.value)}
                      />
                    </Field>
                    {assignedDriver ? (
                      <Field label={t('workspace.extra.rentalOps.driverChargeLabel', { currency })}>
                        <Input
                          value={driverDailyRate}
                          inputMode="decimal"
                          prefix={getCurrencySymbol(currency, locale)}
                          placeholder={formatCurrencyZeroPlaceholder(currency)}
                          onChange={(e) => onChangeDriverDailyRate(e.target.value)}
                        />
                      </Field>
                    ) : null}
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
                          onChange={(e) => onChangeTaxPercent(e.target.value)}
                        />
                      </Field>
                    ) : null}
                  </div>

                  {taxEnabled ? (
                    <Field
                      label={t('workspace.extra.rentalOps.whatTaxCalled')}
                      hint={
                        shouldSplitIndiaGst({
                          countryCode,
                          taxLabel: taxLabel || 'GST',
                        })
                          ? t('workspace.extra.rentalOps.taxSplitIndiaHint')
                          : t('workspace.extra.rentalOps.taxCustomHint')
                      }
                    >
                      <Input
                        value={taxLabel}
                        onChange={(e) => onChangeTaxLabel(e.target.value)}
                        maxLength={40}
                      />
                    </Field>
                  ) : null}
                </div>
              ) : null}

              {quoteLines.map((line, i) => (
                <div key={i} className="flex items-center justify-between gap-2 text-[15px]">
                  <span className="text-ink-muted min-w-0 flex-1 truncate">{line.description}</span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span data-numeric="" className="text-ink font-semibold">
                      {money(line.amountMinor)}
                    </span>
                    {i >= lockedPrefixCount ? (
                      <button
                        type="button"
                        onClick={() => onRemoveExtraLine(i)}
                        aria-label={`Remove ${line.description}`}
                        className="text-ink-subtle hover:text-critical-600 rounded p-0.5"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}

              {taxRateBps > 0 ? (
                <div className="flex items-center justify-between text-[15px]">
                  <span className="text-ink-muted">
                    {taxLabel || 'Tax'} {taxRateBps / 100}%
                  </span>
                  <span data-numeric="" className="text-ink font-semibold">
                    {money(quoteTaxMinor)}
                  </span>
                </div>
              ) : null}

              <div className="border-line flex items-center justify-between border-t pt-2.5">
                <span className="text-ink text-[17px] font-semibold">Total</span>
                <span data-numeric="" className="text-ink text-[20px] font-bold">
                  {money(quoteTotalMinor)}
                </span>
              </div>

              {depositMinor > 0 ? (
                <p className="text-ink-subtle flex items-center gap-1.5 text-[13px]">
                  <Shield className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>Refundable deposit {money(depositMinor)}, held separately</span>
                </p>
              ) : null}

              {quoteTotalMinor < 0 ? (
                <Alert
                  tone="critical"
                  title={t('workspace.extra.rentalOps.quoteTotalNegativeTitle')}
                >
                  {t('workspace.extra.rentalOps.quoteTotalNegativeBody')}
                </Alert>
              ) : null}
            </div>
          </div>

          {/* Add Extra Charge or Discount */}
          <div className="mobile-v2-card rounded-[18px] p-3.5">
            <button
              type="button"
              onClick={() => setShowChargesEditor((v) => !v)}
              className="flex w-full items-center gap-3 text-start"
            >
              <div className="bg-brand-50 text-brand-800 flex size-9 shrink-0 items-center justify-center rounded-[10px]">
                <PlusCircle className="size-[18px]" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-ink text-[15.5px] font-semibold">Extra charges &amp; discount</p>
                <p className="text-ink-muted truncate text-[13px]">
                  {quoteLines.length > lockedPrefixCount
                    ? `${quoteLines.length - lockedPrefixCount} extra line${quoteLines.length - lockedPrefixCount === 1 ? '' : 's'} added`
                    : 'Delivery fee, baby seat, GPS or discount'}
                </p>
              </div>
              <ChevronDown
                className={cn(
                  'text-ink-subtle size-4 shrink-0 transition-transform',
                  showChargesEditor && 'rotate-180',
                )}
              />
            </button>
            {showChargesEditor ? (
              <div className="border-line mt-3 border-t pt-3">
                <AddChargeForm
                  currency={currency}
                  locale={locale}
                  maxDiscountMinor={maxDiscountMinor}
                  onAdd={onAddExtraLine}
                />
              </div>
            ) : null}
          </div>

          {/* Allowed KM & Excess KM Rate */}
          <div className="mobile-v2-card rounded-[18px] p-3.5">
            <button
              type="button"
              onClick={() => setShowDistanceEditor((v) => !v)}
              className="flex w-full items-center gap-3 text-start"
            >
              <div className="bg-surface-inset text-ink-muted flex size-9 shrink-0 items-center justify-center rounded-[10px]">
                <Gauge className="size-[18px]" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-ink text-[15.5px] font-semibold">
                  {t('workspace.extra.rentalOps.allowedKm')}
                </p>
                <p data-numeric="" className="text-ink-muted truncate text-[13px]">
                  {resolvedKmsAllowed !== null
                    ? `${resolvedKmsAllowed.toLocaleString(locale)} KM${
                        resolvedExcessKmRateMinor > 0
                          ? ` · Excess ${money(resolvedExcessKmRateMinor)}/KM`
                          : ''
                      }`
                    : t('workspace.extra.rentalOps.unlimitedNotSet')}
                </p>
              </div>
              <ChevronDown
                className={cn(
                  'text-ink-subtle size-4 shrink-0 transition-transform',
                  showDistanceEditor && 'rotate-180',
                )}
              />
            </button>
            {showDistanceEditor ? (
              <div className="border-line mt-3 space-y-3 border-t pt-3">
                {kmsAllowedDraft !== null ? (
                  <button
                    type="button"
                    onClick={() => onChangeKmsAllowedDraft(null)}
                    className="text-brand-800 text-[12.5px] font-semibold"
                  >
                    {t('workspace.extra.rentalOps.resetToDefault', {
                      limit: defaultAllowedKm.toLocaleString(locale),
                    })}
                  </button>
                ) : null}
                <div className="grid grid-cols-2 gap-3">
                  <Field
                    label={t('workspace.extra.rentalOps.allowedKm')}
                    {...(kmsAllowedError ? { error: kmsAllowedError } : {})}
                  >
                    <Input
                      type="number"
                      min={0}
                      value={kmsAllowedInput}
                      placeholder={t('workspace.extra.rentalOps.allowedKmExample')}
                      onChange={(e) => onChangeKmsAllowedDraft(e.target.value)}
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
                      onChange={(e) => onChangeExcessKmRateDraft(e.target.value)}
                    />
                  </Field>
                </div>
              </div>
            ) : null}
          </div>

          {/* Agent / Partner Commission */}
          {hasCommissionPricing ? (
            <div className="mobile-v2-card rounded-[18px] p-3.5">
              <button
                type="button"
                onClick={() => setShowCommissionEditor((v) => !v)}
                className="flex w-full items-center gap-3 text-start"
              >
                <div className="bg-surface-inset text-ink-muted flex size-9 shrink-0 items-center justify-center rounded-[10px]">
                  <Landmark className="size-[18px]" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-ink text-[15.5px] font-semibold">
                    {t('workspace.extra.rentalOps.agentCommissionInternal')}
                  </p>
                  <p data-numeric="" className="text-ink-muted truncate text-[13px]">
                    {commissionBreakdown && commissionBreakdown.totalCommissionMinor > 0
                      ? `${money(commissionBreakdown.totalCommissionMinor)}${commissionDraft.payeeName ? ` · ${commissionDraft.payeeName}` : ''}`
                      : 'Optional partner / agent payout'}
                  </p>
                </div>
                <ChevronDown
                  className={cn(
                    'text-ink-subtle size-4 shrink-0 transition-transform',
                    showCommissionEditor && 'rotate-180',
                  )}
                />
              </button>
              {showCommissionEditor ? (
                <div className="border-line mt-3 border-t pt-3">
                  <CommissionFields
                    value={commissionDraft}
                    onChange={onChangeCommissionDraft}
                    days={days}
                    currency={currency}
                    locale={locale}
                    customerTotalMinor={quoteTotalMinor}
                    monthlyDays={monthlyDays}
                  />
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Bilingual Agreement Coverage Options */}
          {hasBilingualAgreement ? (
            <div className="mobile-v2-card rounded-[18px] p-3.5">
              <button
                type="button"
                onClick={() => setShowAgreementEditor((v) => !v)}
                className="flex w-full items-center gap-3 text-start"
              >
                <div className="bg-surface-inset text-ink-muted flex size-9 shrink-0 items-center justify-center rounded-[10px]">
                  <ShieldCheck className="size-[18px]" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-ink text-[15.5px] font-semibold">
                    {t('workspace.extra.rentalOps.agreeCoverageOptions')}
                  </p>
                  <p className="text-ink-muted truncate text-[13px]">
                    {t('workspace.extra.rentalOps.agreeCoverageOptionsDesc')}
                  </p>
                </div>
                <ChevronDown
                  className={cn(
                    'text-ink-subtle size-4 shrink-0 transition-transform',
                    showAgreementEditor && 'rotate-180',
                  )}
                />
              </button>
              {showAgreementEditor ? (
                <div className="border-line mt-3 border-t pt-3">
                  <AgreementMetaFields
                    value={agreementMeta}
                    onChange={onChangeAgreementMeta}
                    currency={currency}
                    hideMileageFields
                  />
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Collect advance switch card */}
          {canRecordPayment ? (
            <div className="mobile-v2-card space-y-3 rounded-[18px] p-3.5">
              <div className="flex items-center gap-3">
                <div className="bg-positive-50 text-positive-700 flex size-9 shrink-0 items-center justify-center rounded-[10px]">
                  <Wallet className="size-[19px]" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-ink text-[15.5px] font-semibold">
                    {t('workspace.extra.rentalOps.advanceTitle')}
                  </p>
                  <p className="text-ink-muted text-[13px]">
                    {collectAdvanceToggle && advanceMinor > 0
                      ? `${money(advanceMinor)} · ${methodOptions.find((m) => m.value === advanceMethod)?.label ?? advanceMethod}`
                      : t('workspace.extra.rentalOps.advanceHint')}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={collectAdvanceToggle}
                  onClick={() => {
                    const next = !collectAdvanceToggle
                    setCollectAdvanceToggle(next)
                    if (!next) onClearAdvance()
                  }}
                  className={cn(
                    'relative h-7 w-12 shrink-0 rounded-full transition-colors',
                    collectAdvanceToggle ? 'bg-positive-600' : 'bg-surface-inset',
                  )}
                >
                  <span
                    className={cn(
                      'bg-surface block size-6 rounded-full shadow transition-transform',
                      collectAdvanceToggle
                        ? 'translate-x-5.5 rtl:-translate-x-5.5'
                        : 'translate-x-0.5',
                    )}
                  />
                </button>
              </div>

              {collectAdvanceToggle ? (
                <div className="border-line space-y-3 border-t pt-3">
                  {quoteTotalMinor > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={onPayFullTotal}
                        className="border-line bg-surface-muted text-ink hover:border-brand-500 hover:text-brand-800 rounded-full border px-3 py-1 text-[12px] font-semibold transition-colors"
                      >
                        {t('workspace.extra.rentalOps.payFullTotal')}
                      </button>
                      {advanceAmount ? (
                        <button
                          type="button"
                          onClick={onClearAdvance}
                          className="text-ink-muted hover:text-ink px-2 py-1 text-[12px] font-medium"
                        >
                          {t('workspace.extra.rentalOps.clearBtn')}
                        </button>
                      ) : null}
                    </div>
                  ) : null}

                  <Input
                    type="text"
                    inputMode="decimal"
                    prefix={getCurrencySymbol(currency, locale)}
                    value={advanceAmount}
                    onChange={(e) => onChangeAdvanceAmount(e.target.value)}
                    placeholder={`Amount (${currency})`}
                  />
                  {advanceError ? (
                    <p className="text-critical-600 text-[12.5px]">{advanceError}</p>
                  ) : null}
                  <div className="flex flex-wrap gap-1.5">
                    {methodOptions.map((m) => (
                      <button
                        key={m.value}
                        type="button"
                        onClick={() => onChangeAdvanceMethod(m.value)}
                        className={cn(
                          'h-9 rounded-[10px] border px-3 text-[12.5px] font-medium transition-colors',
                          advanceMethod === m.value
                            ? 'border-brand-600 bg-brand-50 text-brand-800'
                            : 'border-line bg-surface text-ink-muted',
                        )}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <Field label={t('workspace.extra.rentalOps.receiptReference')}>
                    <Input
                      value={advanceReference}
                      maxLength={80}
                      placeholder={t('workspace.extra.rentalOps.receiptReferencePlaceholder')}
                      onChange={(e) => onChangeAdvanceReference(e.target.value)}
                    />
                  </Field>
                </div>
              ) : null}
            </div>
          ) : null}

          {conflicts.length > 0 ? (
            <Alert tone="critical" title={t('workspace.extra.rentalOps.vehicleCommittedElsewhere')}>
              {conflicts.map((conflict) => (
                <p key={conflict.rental_id}>
                  {t('workspace.extra.rentalOps.conflictHoldsFromTo', {
                    reference: conflict.reference,
                    from: formatDateTime(new Date(conflict.starts_at), { locale, timeZone }),
                    to: formatDateTime(new Date(conflict.ends_at), { locale, timeZone }),
                  })}
                </p>
              ))}
            </Alert>
          ) : null}

          {/* Notes */}
          <div className="mobile-v2-card rounded-[18px] p-3.5">
            <Textarea
              value={notes}
              onChange={(e) => onChangeNotes(e.target.value)}
              placeholder="Optional booking notes..."
              rows={2}
            />
          </div>

          <div className="pt-1 text-center">
            <Button
              variant="ghost"
              size="sm"
              disabled={!canLeaveReview || isSubmitting}
              onClick={() => onSubmit(false)}
            >
              {t('workspace.extra.rentalOps.saveDraftShort')}
            </Button>
          </div>

          {/* Sticky Confirm CTA */}
          <div className="from-canvas via-canvas fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t to-transparent px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              disabled={!canLeaveReview || isSubmitting}
              onClick={() => onSubmit(true)}
              className="bg-brand-600 text-ink-on-brand flex h-[52px] w-full items-center justify-center rounded-[15px] text-[17px] font-semibold disabled:opacity-50"
            >
              {isSubmitting ? 'Creating...' : `Confirm rental · ${money(quoteTotalMinor)}`}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
