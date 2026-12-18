import {
  AlertTriangle,
  ArrowLeft,
  CarFront,
  Check,
  ChevronLeft,
  ChevronRight,
  Info,
  MapPin,
  MessageCircle,
  Pencil,
  Search,
  Shield,
  UserPlus,
  Wallet,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { Button, Input, Skeleton, Textarea } from '@/components/ui'
import { DriverLicenceBadge } from '@/features/customers/components/CustomerBadges'
import { useCustomerList } from '@/features/customers/queries'
import { DriverPicker } from '@/features/rentals/components/DriverPicker'
import { describeDayRounding, type QuoteLine } from '@/features/rentals/pricing'
import { useAvailableVehicles } from '@/features/rentals/queries'
import { useVehicleList, useVehicleThumbnails } from '@/features/vehicles/queries'
import type { ComplianceOptions } from '@/lib/compliance/expiry'
import { formatDate, formatTime } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { matchesArabicSearch } from '@/lib/i18n/arabic'
import { formatMoney } from '@/lib/money/money'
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
  locale: string
  timeZone: string
  currency: string
  compliance: ComplianceOptions
  startsAtLocal: string
  endsAtLocal: string
  startsAt: Date | null
  endsAt: Date | null
  days: number
  returnGraceMinutes: number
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
  vehicleExpiredAlerts: readonly string[]
  ackExpiredVehicle: boolean
  onAckExpiredVehicle: (checked: boolean) => void
  renter: CustomerDirectoryEntry | null
  onSelectRenter: (customer: CustomerDirectoryEntry) => void
  assignedDriver: Driver | null
  onSelectAssignedDriver: (driver: Driver) => void
  onClearAssignedDriver: () => void
  canCreateCustomer: boolean
  canCreateDriver: boolean
  onOpenQuickCustomer: () => void
  onOpenQuickDriver: () => void
  underageIssues: readonly string[]
  assignedDriverConflictMessage: string | null
  ratePlan: RentalRatePlan
  dailyRate: string
  onChangeDailyRate: (value: string) => void
  monthlyRate: string
  onChangeMonthlyRate: (value: string) => void
  deposit: string
  onChangeDeposit: (value: string) => void
  quoteLines: readonly QuoteLine[]
  quoteTotalMinor: number
  quoteSubtotalMinor: number
  quoteTaxMinor: number
  taxLabel: string
  taxRateBps: number
  depositMinor: number
  canRecordPayment: boolean
  advanceAmount: string
  onChangeAdvanceAmount: (value: string) => void
  advanceMinor: number
  advanceError: string | null
  advanceMethod: PaymentMethod
  onChangeAdvanceMethod: (method: PaymentMethod) => void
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
  locale,
  timeZone,
  currency,
  compliance,
  startsAtLocal,
  endsAtLocal,
  startsAt,
  endsAt,
  days,
  returnGraceMinutes,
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
  vehicleExpiredAlerts,
  ackExpiredVehicle,
  onAckExpiredVehicle,
  renter,
  onSelectRenter,
  assignedDriver,
  onSelectAssignedDriver,
  onClearAssignedDriver,
  canCreateCustomer,
  canCreateDriver,
  onOpenQuickCustomer,
  onOpenQuickDriver,
  underageIssues,
  assignedDriverConflictMessage,
  dailyRate,
  onChangeDailyRate,
  deposit,
  onChangeDeposit,
  quoteLines,
  quoteTotalMinor,
  quoteTaxMinor,
  taxLabel,
  taxRateBps,
  depositMinor,
  canRecordPayment,
  advanceAmount,
  onChangeAdvanceAmount,
  advanceMinor,
  advanceError,
  advanceMethod,
  onChangeAdvanceMethod,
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

  // Step 2 vehicle filter
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [vehicleSearch, setVehicleSearch] = useState('')

  // Step 3 customer search & driver switch
  const [custDraft, setCustDraft] = useState('')
  const [custSearch, setCustSearch] = useState('')
  const [showDriverSection, setShowDriverSection] = useState(Boolean(assignedDriver))

  // Step 4 inline toggles
  const [showPricingEditor, setShowPricingEditor] = useState(false)
  const [collectAdvanceToggle, setCollectAdvanceToggle] = useState(advanceMinor > 0)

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
          <div className="flex size-[84px] items-center justify-center rounded-full bg-[#e6f4ee] text-[#127a55] dark:bg-success-500/20 dark:text-success-300">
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
              <span
                data-numeric=""
                className="text-success-700 dark:text-success-400 font-semibold"
              >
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
          <div className="bg-[#fcf2e1] text-[#a9620a] dark:bg-caution-500/15 dark:text-caution-200 flex items-center gap-2.5 rounded-[14px] px-4 py-3 text-[14px]">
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
              className="flex h-[52px] w-full items-center justify-center gap-2 rounded-[15px] bg-[#128c5a] text-[17px] font-semibold text-white shadow-sm"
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
            <Link to={paths.rentals} className="text-brand-600 text-[16px] font-medium">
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
              className="text-brand-600 inline-flex items-center gap-1 text-[16px] font-medium"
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

      {/* STEP 1 · WHEN IS IT? */}
      {step === 'when' ? (
        <div className="space-y-3.5">
          <h1 className="text-ink px-1 pt-1 text-[26px] font-bold tracking-[-0.02em]">
            When is it?
          </h1>

          {/* Pick-up & Return dual interactive boxes */}
          <div className="grid grid-cols-2 gap-2.5">
            <div
              className={cn(
                'bg-surface rounded-[14px] border px-3.5 py-2.5 transition-colors',
                !selectingEnd ? 'border-brand-600 border-2' : 'border-line',
              )}
            >
              <p className="text-ink-subtle text-[12px] font-medium">Pick-up</p>
              <p className="text-ink mt-0.5 text-[15px] font-semibold">
                {startsAt
                  ? `${formatDate(startsAt, { locale, timeZone })} · ${formatTime(startsAt, { locale, timeZone })}`
                  : 'Select'}
              </p>
              <input
                type="time"
                aria-label="Pick-up time"
                value={startsAtLocal.slice(11, 16)}
                onChange={(e) => {
                  const tVal = e.target.value
                  if (tVal) onChangeStartLocal(`${startYmd}T${tVal}`)
                }}
                className="text-brand-600 mt-1 w-full bg-transparent text-[13px] font-medium focus:outline-none"
              />
            </div>

            <div
              className={cn(
                'bg-surface rounded-[14px] border px-3.5 py-2.5 transition-colors',
                selectingEnd ? 'border-brand-600 border-2' : 'border-line',
              )}
            >
              <p className="text-ink-subtle text-[12px] font-medium">Return</p>
              <p className="text-ink mt-0.5 text-[15px] font-semibold">
                {endsAt
                  ? `${formatDate(endsAt, { locale, timeZone })} · ${formatTime(endsAt, { locale, timeZone })}`
                  : 'Select'}
              </p>
              <input
                type="time"
                aria-label="Return time"
                value={endsAtLocal.slice(11, 16)}
                onChange={(e) => {
                  const tVal = e.target.value
                  if (tVal) onChangeEndLocal(`${endYmd}T${tVal}`)
                }}
                className="text-brand-600 mt-1 w-full bg-transparent text-[13px] font-medium focus:outline-none"
              />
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
                        ? 'bg-brand-600 rounded-full font-bold text-white'
                        : inRange
                          ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/20 dark:text-brand-200 rounded-lg'
                          : 'text-ink hover:bg-surface-inset rounded-full',
                    )}
                  >
                    {dayNum}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Billing rule info */}
          {periodIsValid && startsAt && endsAt ? (
            <div className="bg-[#ebf0fc] text-[#1e46b0] dark:bg-brand-500/15 dark:text-brand-200 flex items-start gap-2.5 rounded-[14px] px-3.5 py-3 text-[14px]">
              <Info className="mt-0.5 size-[18px] shrink-0" aria-hidden="true" />
              <p>
                <span className="font-bold">
                  {days} {days === 1 ? 'day' : 'days'}.
                </span>{' '}
                {describeDayRounding(startsAt, endsAt, returnGraceMinutes)}
              </p>
            </div>
          ) : null}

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

          <div className="from-surface-canvas via-surface-canvas fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t to-transparent px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              disabled={!canLeaveWhen}
              onClick={() => onStepChange('vehicle')}
              className="bg-brand-600 flex h-[52px] w-full items-center justify-center rounded-[15px] text-[17px] font-semibold text-white disabled:opacity-50"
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
                      ? 'border-ink bg-ink text-surface'
                      : 'border-line bg-surface text-ink-muted',
                  )}
                >
                  {cat === 'all' ? 'All' : cat}
                </button>
              )
            })}
          </div>

          {vehicle && vehicleExpiredAlerts.length > 0 ? (
            <div className="bg-critical-100 text-critical-800 dark:bg-critical-500/15 dark:text-critical-200 space-y-2 rounded-[16px] p-3.5 text-[13.5px]">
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

          <div className="from-surface-canvas via-surface-canvas fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t to-transparent px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              disabled={!canLeaveVehicle}
              onClick={() => onStepChange('customer')}
              className="bg-brand-600 flex h-[52px] w-full items-center justify-center rounded-[15px] text-[17px] font-semibold text-white disabled:opacity-50"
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
              <div className="bg-[#ebf0fc] text-[#2a5bd7] dark:bg-brand-500/20 dark:text-brand-300 flex size-[42px] shrink-0 items-center justify-center rounded-full">
                <UserPlus className="size-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-brand-600 text-[16px] font-semibold">New customer</p>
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
                        selected && 'bg-[#ebf0fc] dark:bg-brand-500/15',
                      )}
                    >
                      <div className="bg-brand-50 text-brand-700 dark:bg-brand-500/20 dark:text-brand-200 flex size-[42px] shrink-0 items-center justify-center rounded-full text-[15px] font-semibold">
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
                        <Check className="text-brand-600 size-5 shrink-0" aria-hidden="true" />
                      ) : null}
                    </button>
                  )
                })
              )}
            </div>
          </div>

          {renter && !renter.has_driver_license ? (
            <div className="bg-[#fcf2e1] text-[#a9620a] dark:bg-caution-500/15 dark:text-caution-200 flex items-start gap-2.5 rounded-[14px] px-3.5 py-3 text-[13.5px]">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>
                {renter.display_name} has no licence on file. You can book now; add it before
                handover.
              </span>
            </div>
          ) : null}

          {underageIssues.length > 0 ? (
            <div className="bg-critical-100 text-critical-700 rounded-[14px] px-3.5 py-3 text-[13.5px]">
              {underageIssues.join(' ')}
            </div>
          ) : null}

          {assignedDriverConflictMessage ? (
            <div className="bg-critical-100 text-critical-700 rounded-[14px] px-3.5 py-3 text-[13.5px]">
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
                    'block size-6 rounded-full bg-white shadow transition-transform',
                    showDriverSection ? 'translate-x-5.5 rtl:-translate-x-5.5' : 'translate-x-0.5',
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
                    className="text-brand-600 text-[13.5px] font-semibold"
                  >
                    + Add new driver
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="from-surface-canvas via-surface-canvas fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t to-transparent px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              disabled={!canLeaveCustomer}
              onClick={() => onStepChange('review')}
              className="bg-brand-600 flex h-[52px] w-full items-center justify-center rounded-[15px] text-[17px] font-semibold text-white disabled:opacity-50"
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
                {vehicle?.registration_plate}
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
              className="text-brand-600 shrink-0 text-[15px] font-medium"
            >
              Edit
            </button>
          </div>

          {/* Customer Summary */}
          <div className="mobile-v2-card flex items-center gap-3 rounded-[20px] px-4 py-3.5">
            <div className="bg-brand-50 text-brand-700 dark:bg-brand-500/20 dark:text-brand-200 flex size-[42px] shrink-0 items-center justify-center rounded-full text-[15px] font-semibold">
              {renter ? getInitials(renter.display_name) : 'C'}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-ink truncate text-[16px] font-semibold">
                {renter?.display_name ?? 'Customer'}
              </p>
              <p className="text-ink-muted truncate text-[13.5px]">
                {assignedDriver ? `Driver: ${assignedDriver.full_name}` : 'Renter & driver'}
                {pickupLocation ? ` · ${pickupLocation}` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onStepChange('customer')}
              className="text-brand-600 shrink-0 text-[15px] font-medium"
            >
              Edit
            </button>
          </div>

          {/* Price Card */}
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between px-1">
              <p className="text-ink-subtle text-[13px] font-semibold tracking-[0.52px] uppercase">
                Price
              </p>
              <button
                type="button"
                onClick={() => setShowPricingEditor((v) => !v)}
                className="text-brand-600 inline-flex items-center gap-1 text-[13.5px] font-medium"
              >
                <Pencil className="size-3.5" aria-hidden="true" />
                <span>{showPricingEditor ? 'Done' : 'Adjust'}</span>
              </button>
            </div>

            <div className="mobile-v2-card space-y-2.5 rounded-[20px] px-4 py-3.5">
              {showPricingEditor ? (
                <div className="border-line grid grid-cols-2 gap-3 border-b pb-3">
                  <label className="space-y-1">
                    <span className="text-ink-subtle text-[12px] font-medium">
                      Daily rate ({currency})
                    </span>
                    <Input
                      type="text"
                      inputMode="decimal"
                      value={dailyRate}
                      onChange={(e) => onChangeDailyRate(e.target.value)}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-ink-subtle text-[12px] font-medium">
                      Deposit ({currency})
                    </span>
                    <Input
                      type="text"
                      inputMode="decimal"
                      value={deposit}
                      onChange={(e) => onChangeDeposit(e.target.value)}
                    />
                  </label>
                </div>
              ) : null}

              {quoteLines.map((line, i) => (
                <div key={i} className="flex items-center justify-between text-[15px]">
                  <span className="text-ink-muted">{line.description}</span>
                  <span data-numeric="" className="text-ink font-semibold">
                    {money(line.amountMinor)}
                  </span>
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
            </div>
          </div>

          {/* Collect advance switch card */}
          {canRecordPayment ? (
            <div className="mobile-v2-card space-y-3 rounded-[18px] p-3.5">
              <div className="flex items-center gap-3">
                <div className="bg-[#e6f4ee] text-[#127a55] dark:bg-success-500/20 dark:text-success-300 flex size-9 shrink-0 items-center justify-center rounded-[10px]">
                  <Wallet className="size-[19px]" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-ink text-[15.5px] font-semibold">Collect advance now</p>
                  <p className="text-ink-muted text-[13px]">
                    {collectAdvanceToggle && advanceMinor > 0
                      ? `${money(advanceMinor)} · ${advanceMethod}`
                      : 'Record an upfront payment with reservation'}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={collectAdvanceToggle}
                  onClick={() => {
                    const next = !collectAdvanceToggle
                    setCollectAdvanceToggle(next)
                    if (!next) onChangeAdvanceAmount('')
                  }}
                  className={cn(
                    'relative h-7 w-12 shrink-0 rounded-full transition-colors',
                    collectAdvanceToggle ? 'bg-[#127a55]' : 'bg-surface-inset',
                  )}
                >
                  <span
                    className={cn(
                      'block size-6 rounded-full bg-white shadow transition-transform',
                      collectAdvanceToggle
                        ? 'translate-x-5.5 rtl:-translate-x-5.5'
                        : 'translate-x-0.5',
                    )}
                  />
                </button>
              </div>

              {collectAdvanceToggle ? (
                <div className="border-line space-y-2.5 border-t pt-3">
                  <Input
                    type="text"
                    inputMode="decimal"
                    value={advanceAmount}
                    onChange={(e) => onChangeAdvanceAmount(e.target.value)}
                    placeholder={`Amount (${currency})`}
                  />
                  {advanceError ? (
                    <p className="text-critical-600 text-[12.5px]">{advanceError}</p>
                  ) : null}
                  <div className="grid grid-cols-4 gap-1.5">
                    {(['cash', 'online', 'card', 'bank_transfer'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => onChangeAdvanceMethod(m)}
                        className={cn(
                          'h-9 rounded-[10px] border text-[12.5px] font-medium capitalize transition-colors',
                          advanceMethod === m
                            ? 'border-brand-600 bg-[#ebf0fc] text-brand-700 dark:bg-brand-500/20 dark:text-brand-200'
                            : 'border-line bg-surface text-ink-muted',
                        )}
                      >
                        {m === 'bank_transfer' ? 'Bank' : m}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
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
          <div className="from-surface-canvas via-surface-canvas fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t to-transparent px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              disabled={!canLeaveReview || isSubmitting}
              onClick={() => onSubmit(true)}
              className="bg-brand-600 flex h-[52px] w-full items-center justify-center rounded-[15px] text-[17px] font-semibold text-white disabled:opacity-50"
            >
              {isSubmitting ? 'Creating...' : `Confirm rental · ${money(quoteTotalMinor)}`}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
