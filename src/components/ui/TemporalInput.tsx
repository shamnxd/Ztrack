import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { CalendarDays, ChevronLeft, ChevronRight, Clock, X } from 'lucide-react'
import {
  type ChangeEvent,
  type FocusEvent,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  forwardRef,
  useCallback,
  useMemo,
  useRef,
  useState,
} from 'react'

import {
  type DateFormatPattern,
  type TemporalInputKind,
  type TimeFormatPattern,
  formatIsoDate,
  formatTemporalDisplay,
  getTemporalPlaceholder,
  parseTemporalDisplay,
  useDateTimeFormatPreferences,
} from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { cn } from '@/lib/utils/cn'

import { controlBaseClasses, controlStateClasses } from './control-styles'

export interface TemporalInputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'prefix' | 'type'
> {
  kind: TemporalInputKind
  prefix?: ReactNode
  suffix?: ReactNode
  numeric?: boolean
  hasError?: boolean
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function parseIsoDateParts(iso: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim())
  if (!m) return null
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) }
}

function parseIsoTimeParts(iso: string): { hour: number; minute: number } | null {
  const m = /(?:^|T|\s)(\d{2}):(\d{2})/.exec(iso.trim())
  if (!m) return null
  return { hour: Number(m[1]), minute: Number(m[2]) }
}

function toIsoDateString(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`
}

function extractDateBound(bound: string | number | undefined): string | null {
  if (typeof bound !== 'string') return null
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(bound.trim())
  return m ? m[1]! : null
}

function todayIsoLocal(): { dateIso: string; hour: number; minute: number } {
  const now = new Date()
  return {
    dateIso: toIsoDateString(now.getFullYear(), now.getMonth() + 1, now.getDate()),
    hour: now.getHours(),
    minute: now.getMinutes(),
  }
}

interface CalendarCell {
  readonly iso: string
  readonly day: number
  readonly inCurrentMonth: boolean
  readonly disabled: boolean
}

function buildCalendarGrid(
  viewYear: number,
  viewMonth: number,
  minDateIso: string | null,
  maxDateIso: string | null,
): CalendarCell[] {
  const firstOfMonth = new Date(Date.UTC(viewYear, viewMonth - 1, 1))
  const startWeekday = firstOfMonth.getUTCDay()
  const gridStart = new Date(Date.UTC(viewYear, viewMonth - 1, 1 - startWeekday))

  const cells: CalendarCell[] = []
  for (let i = 0; i < 42; i++) {
    const cellDate = new Date(gridStart.getTime() + i * 86_400_000)
    const y = cellDate.getUTCFullYear()
    const m = cellDate.getUTCMonth() + 1
    const d = cellDate.getUTCDate()
    const iso = toIsoDateString(y, m, d)
    const disabled =
      (minDateIso !== null && iso < minDateIso) || (maxDateIso !== null && iso > maxDateIso)
    cells.push({
      iso,
      day: d,
      inCurrentMonth: y === viewYear && m === viewMonth,
      disabled,
    })
  }
  return cells
}

function setNativeInputValue(el: HTMLInputElement, nextValue: string): void {
  const protoDescriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
  const prevValue = el.value
  protoDescriptor?.set?.call(el, nextValue)
  // Reset React's internal value tracker so controlled onChange always fires.
  const tracked = el as unknown as { _valueTracker?: { setValue: (v: string) => void } }
  tracked._valueTracker?.setValue(prevValue)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

function buildCanonicalTemporal(
  kind: TemporalInputKind,
  dateIso: string,
  hour: number,
  minute: number,
): string {
  if (kind === 'date') return dateIso
  const timeIso = `${pad2(hour)}:${pad2(minute)}`
  if (kind === 'time') return timeIso
  return `${dateIso}T${timeIso}`
}

export const TemporalInput = forwardRef<HTMLInputElement, TemporalInputProps>(
  function TemporalInput(
    {
      kind,
      className,
      prefix,
      suffix,
      numeric = false,
      hasError = false,
      id,
      value,
      defaultValue,
      min,
      max,
      disabled,
      readOnly,
      required,
      placeholder,
      onChange,
      onBlur,
      onFocus,
      'aria-label': ariaLabel,
      'aria-invalid': ariaInvalid,
      'aria-describedby': ariaDescribedby,
      'aria-required': ariaRequired,
      ...rest
    },
    forwardedRef,
  ) {
    const { t, locale } = useAppTranslation()
    const prefs: { dateFormat: DateFormatPattern; timeFormat: TimeFormatPattern } =
      useDateTimeFormatPreferences()

    const hiddenInputRef = useRef<HTMLInputElement | null>(null)
    const textInputRef = useRef<HTMLInputElement | null>(null)

    const isControlled = value !== undefined
    const [uncontrolledIso, setUncontrolledIso] = useState<string>(() =>
      defaultValue !== undefined ? String(defaultValue) : '',
    )
    const initialDefaultRef = useRef(defaultValue !== undefined ? String(defaultValue) : '')
    const canonicalIso = isControlled ? String(value ?? '') : uncontrolledIso

    const formattedFromCanonical = useMemo(
      () => formatTemporalDisplay(canonicalIso, kind, prefs),
      [canonicalIso, kind, prefs],
    )

    const [isEditingText, setIsEditingText] = useState(false)
    const [draftText, setDraftText] = useState('')
    const [open, setOpen] = useState(false)

    const displayedText = isEditingText ? draftText : formattedFromCanonical
    const isWidePrefix = typeof prefix === 'string' && prefix.trim().length > 2
    const hasTrailingSuffix = suffix !== undefined && suffix !== null && suffix !== ''

    const mergedRef = useCallback(
      (node: HTMLInputElement | null) => {
        hiddenInputRef.current = node
        if (typeof forwardedRef === 'function') {
          forwardedRef(node)
        } else if (forwardedRef) {
          forwardedRef.current = node
        }

        if (!node || isControlled) return

        // Support react-hook-form `register()` / programmatic `setValue` & `reset`.
        const existingDescriptor =
          Object.getOwnPropertyDescriptor(node, 'value') ??
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
        const protoDescriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
        if (protoDescriptor?.get && protoDescriptor?.set && !('_ztrackPatched' in node)) {
          Object.defineProperty(node, '_ztrackPatched', { value: true, configurable: false })
          Object.defineProperty(node, 'value', {
            configurable: true,
            get() {
              return (existingDescriptor?.get ?? protoDescriptor.get!).call(this) as string
            },
            set(nextValue: string) {
              ;(existingDescriptor?.set ?? protoDescriptor.set!).call(this, nextValue)
              const normalized = String(nextValue ?? '')
              queueMicrotask(() => {
                setUncontrolledIso((prev) => (prev === normalized ? prev : normalized))
              })
            },
          })
        }

        const initial = node.value
        if (initial !== initialDefaultRef.current) {
          queueMicrotask(() => {
            setUncontrolledIso((prev) => (prev === initial ? prev : initial))
          })
        }
      },
      [forwardedRef, isControlled],
    )

    const emitCanonicalChange = useCallback(
      (nextIso: string) => {
        if (!isControlled) {
          setUncontrolledIso(nextIso)
        }
        const el = hiddenInputRef.current
        if (!el) return
        if (el.value !== nextIso) {
          setNativeInputValue(el, nextIso)
        }
      },
      [isControlled],
    )

    const handleHiddenChange = (event: ChangeEvent<HTMLInputElement>) => {
      if (!isControlled) {
        setUncontrolledIso(event.target.value)
      }
      onChange?.(event)
    }

    const handleVisibleFocus = (event: FocusEvent<HTMLInputElement>) => {
      setIsEditingText(true)
      setDraftText(formattedFromCanonical)
      onFocus?.(event)
    }

    const handleVisibleTextChange = (event: ChangeEvent<HTMLInputElement>) => {
      const nextText = event.target.value
      setIsEditingText(true)
      setDraftText(nextText)

      const parsed = parseTemporalDisplay(nextText, kind, prefs)
      if (parsed !== null) {
        emitCanonicalChange(parsed)
      }
    }

    const handleVisibleBlur = (event: FocusEvent<HTMLInputElement>) => {
      const parsed = parseTemporalDisplay(draftText, kind, prefs)
      if (parsed !== null) {
        emitCanonicalChange(parsed)
      }
      setIsEditingText(false)
      onBlur?.(event)
    }

    const handleVisibleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Enter') {
        const parsed = parseTemporalDisplay(draftText, kind, prefs)
        if (parsed !== null) {
          emitCanonicalChange(parsed)
          setIsEditingText(false)
        }
      } else if (event.key === 'Escape') {
        setIsEditingText(false)
        setDraftText(formattedFromCanonical)
      }
    }

    // Popover calendar / time state synced when opened
    const todayInfo = useMemo(() => todayIsoLocal(), [])
    const selectedDateParts = parseIsoDateParts(canonicalIso)
    const selectedTimeParts = parseIsoTimeParts(canonicalIso)

    const [viewYear, setViewYear] = useState(
      () => selectedDateParts?.year ?? Number(todayInfo.dateIso.slice(0, 4)),
    )
    const [viewMonth, setViewMonth] = useState(
      () => selectedDateParts?.month ?? Number(todayInfo.dateIso.slice(5, 7)),
    )

    const handleOpenChange = (nextOpen: boolean) => {
      if (nextOpen) {
        const dateParts = parseIsoDateParts(canonicalIso)
        if (dateParts) {
          setViewYear(dateParts.year)
          setViewMonth(dateParts.month)
        } else {
          setViewYear(Number(todayInfo.dateIso.slice(0, 4)))
          setViewMonth(Number(todayInfo.dateIso.slice(5, 7)))
        }
      }
      setOpen(nextOpen)
    }

    const minDateIso = extractDateBound(min)
    const maxDateIso = extractDateBound(max)

    const activeDateIso = selectedDateParts
      ? toIsoDateString(selectedDateParts.year, selectedDateParts.month, selectedDateParts.day)
      : todayInfo.dateIso
    const activeHour = selectedTimeParts?.hour ?? 9
    const activeMinute = selectedTimeParts?.minute ?? 0

    const calendarCells = useMemo(
      () => buildCalendarGrid(viewYear, viewMonth, minDateIso, maxDateIso),
      [viewYear, viewMonth, minDateIso, maxDateIso],
    )

    const monthHeaderLabel = useMemo(() => {
      try {
        return new Intl.DateTimeFormat(locale || 'en', {
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        }).format(new Date(Date.UTC(viewYear, viewMonth - 1, 15)))
      } catch {
        return `${pad2(viewMonth)}/${viewYear}`
      }
    }, [locale, viewYear, viewMonth])

    const weekdayHeaders = useMemo(() => {
      const labels: string[] = []
      const base = new Date(Date.UTC(2024, 0, 7)) // Sunday
      for (let i = 0; i < 7; i++) {
        try {
          labels.push(
            new Intl.DateTimeFormat(locale || 'en', {
              weekday: 'narrow',
              timeZone: 'UTC',
            }).format(new Date(base.getTime() + i * 86_400_000)),
          )
        } catch {
          labels.push(['S', 'M', 'T', 'W', 'T', 'F', 'S'][i]!)
        }
      }
      return labels
    }, [locale])

    const stepMonth = (delta: number) => {
      const shifted = new Date(Date.UTC(viewYear, viewMonth - 1 + delta, 1))
      setViewYear(shifted.getUTCFullYear())
      setViewMonth(shifted.getUTCMonth() + 1)
    }

    const selectCalendarDay = (dayIso: string) => {
      const nextIso = buildCanonicalTemporal(kind, dayIso, activeHour, activeMinute)
      setIsEditingText(false)
      emitCanonicalChange(nextIso)
      if (kind === 'date') {
        setOpen(false)
      }
    }

    const selectHour24 = (nextHour24: number) => {
      const dateToUse = selectedDateParts
        ? toIsoDateString(selectedDateParts.year, selectedDateParts.month, selectedDateParts.day)
        : todayInfo.dateIso
      setIsEditingText(false)
      emitCanonicalChange(buildCanonicalTemporal(kind, dateToUse, nextHour24, activeMinute))
    }

    const selectMinute = (nextMinute: number) => {
      const dateToUse = selectedDateParts
        ? toIsoDateString(selectedDateParts.year, selectedDateParts.month, selectedDateParts.day)
        : todayInfo.dateIso
      setIsEditingText(false)
      emitCanonicalChange(buildCanonicalTemporal(kind, dateToUse, activeHour, nextMinute))
    }

    const toggleAmPm = (targetPm: boolean) => {
      const hourMod12 = activeHour % 12
      const nextHour24 = targetPm ? hourMod12 + 12 : hourMod12
      selectHour24(nextHour24)
    }

    const resolvedPlaceholder = placeholder ?? getTemporalPlaceholder(kind, prefs)
    const isPm = activeHour >= 12
    const activeHour12 = activeHour % 12 || 12

    return (
      <div className="relative flex min-w-0 max-w-full items-center">
        {/* Hidden canonical HTML input keeps react-hook-form refs, FormData, and ISO validation synchronized. */}
        <input
          ref={mergedRef}
          type={kind}
          tabIndex={-1}
          aria-hidden="true"
          value={isControlled ? canonicalIso : undefined}
          defaultValue={!isControlled ? defaultValue : undefined}
          min={min}
          max={max}
          required={required}
          disabled={disabled}
          readOnly={readOnly}
          onChange={handleHiddenChange}
          className="sr-only"
          {...rest}
        />

        {prefix ? (
          <span
            className={cn(
              'text-ink-subtle pointer-events-none absolute inset-y-0 start-0 z-10 flex items-center justify-center select-none',
              isWidePrefix
                ? 'w-11 text-[0.6875rem] font-semibold tracking-tight'
                : 'w-9 text-sm sm:text-[0.8125rem]',
            )}
          >
            {prefix}
          </span>
        ) : null}

        <input
          ref={textInputRef}
          id={id}
          type="text"
          dir="ltr"
          inputMode={kind === 'datetime-local' && prefs.timeFormat === '12h' ? 'text' : 'numeric'}
          autoComplete="off"
          aria-label={ariaLabel}
          aria-invalid={ariaInvalid}
          aria-describedby={ariaDescribedby}
          aria-required={ariaRequired}
          disabled={disabled}
          readOnly={readOnly}
          required={required}
          value={displayedText}
          placeholder={resolvedPlaceholder}
          onFocus={handleVisibleFocus}
          onChange={handleVisibleTextChange}
          onBlur={handleVisibleBlur}
          onKeyDown={handleVisibleKeyDown}
          className={cn(
            controlBaseClasses,
            controlStateClasses(hasError),
            'flex h-11 appearance-none items-center overflow-hidden tabular-nums sm:h-9',
            hasTrailingSuffix ? 'pe-20' : 'pe-10',
            numeric ? 'text-end' : 'text-start',
            prefix && (isWidePrefix ? 'ps-12' : 'ps-9'),
            !prefix && 'ps-3',
            className,
          )}
        />

        {hasTrailingSuffix ? (
          <span className="text-ink-subtle pointer-events-none absolute inset-y-0 end-9 flex items-center pe-1.5 text-sm sm:text-[0.8125rem]">
            {suffix}
          </span>
        ) : null}

        <DropdownMenu.Root open={open} onOpenChange={handleOpenChange}>
          <DropdownMenu.Trigger asChild disabled={disabled || readOnly}>
            <button
              type="button"
              disabled={disabled || readOnly}
              aria-label={ariaLabel ? `${ariaLabel} picker` : 'Open date picker'}
              className={cn(
                'text-ink-subtle hover:text-ink focus-visible:text-ink absolute inset-y-0 end-0 flex w-9 items-center justify-center rounded-e-md outline-none transition-colors',
                'disabled:pointer-events-none disabled:opacity-40',
              )}
            >
              {kind === 'time' ? (
                <Clock className="size-4" aria-hidden="true" />
              ) : (
                <CalendarDays className="size-4" aria-hidden="true" />
              )}
            </button>
          </DropdownMenu.Trigger>

          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="end"
              sideOffset={6}
              onCloseAutoFocus={(event) => {
                event.preventDefault()
                textInputRef.current?.focus()
              }}
              onKeyDown={(event) => {
                // Keep arrow keys / typing inside picker buttons/controls without menu typeahead capture.
                if (event.key !== 'Escape') {
                  event.stopPropagation()
                }
              }}
              className="bg-surface border-line-strong shadow-overlay overlay-enter z-[70] w-[18.5rem] max-w-[calc(100vw-1.5rem)] rounded-lg border p-3 text-xs outline-none"
            >
              {kind !== 'time' ? (
                <div>
                  <div className="mb-2 flex items-center justify-between gap-1">
                    <button
                      type="button"
                      onClick={() => stepMonth(-1)}
                      aria-label={t('workspace.extra.fleetOpsUi.pickerPrevMonth')}
                      className="hover:bg-surface-muted text-ink flex size-7 items-center justify-center rounded-md"
                    >
                      <ChevronLeft className="size-4" aria-hidden="true" />
                    </button>
                    <span className="text-ink font-semibold">{monthHeaderLabel}</span>
                    <button
                      type="button"
                      onClick={() => stepMonth(1)}
                      aria-label={t('workspace.extra.fleetOpsUi.pickerNextMonth')}
                      className="hover:bg-surface-muted text-ink flex size-7 items-center justify-center rounded-md"
                    >
                      <ChevronRight className="size-4" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="mb-2 flex items-center justify-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setViewYear((y) => y - 1)}
                      className="border-line hover:bg-surface-muted text-ink-muted rounded border px-2 py-0.5 text-[0.6875rem]"
                    >
                      -1y
                    </button>
                    <span className="text-ink-subtle text-[0.6875rem] tabular-nums">
                      {viewYear}
                    </span>
                    <button
                      type="button"
                      onClick={() => setViewYear((y) => y + 1)}
                      className="border-line hover:bg-surface-muted text-ink-muted rounded border px-2 py-0.5 text-[0.6875rem]"
                    >
                      +1y
                    </button>
                  </div>

                  <div className="text-ink-subtle mb-1 grid grid-cols-7 text-center text-[0.6875rem] font-medium">
                    {weekdayHeaders.map((w, idx) => (
                      <span key={idx} className="py-1">
                        {w}
                      </span>
                    ))}
                  </div>

                  <div className="grid grid-cols-7 gap-0.5">
                    {calendarCells.map((cell) => {
                      const isSelected = Boolean(selectedDateParts) && cell.iso === activeDateIso
                      const isToday = cell.iso === todayInfo.dateIso
                      return (
                        <button
                          key={cell.iso}
                          type="button"
                          disabled={cell.disabled}
                          aria-label={formatIsoDate(cell.iso, cell.iso, prefs.dateFormat)}
                          onClick={() => selectCalendarDay(cell.iso)}
                          className={cn(
                            'flex h-8 w-full items-center justify-center rounded-md text-xs tabular-nums transition-colors',
                            cell.disabled && 'text-ink-subtle/35 cursor-not-allowed line-through',
                            !cell.disabled &&
                              !isSelected &&
                              (cell.inCurrentMonth
                                ? 'text-ink hover:bg-surface-muted'
                                : 'text-ink-subtle hover:bg-surface-muted'),
                            isToday && !isSelected && 'border-brand-500/60 border font-semibold',
                            isSelected && 'bg-brand-600 font-semibold text-white',
                          )}
                        >
                          {cell.day}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : null}

              {kind === 'datetime-local' || kind === 'time' ? (
                <div
                  className={cn(
                    kind !== 'time' && 'border-line mt-2.5 border-t pt-2.5',
                    'space-y-2',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-muted font-medium">
                      {prefs.timeFormat === '12h' ? '12h' : '24h'}
                    </span>
                    {prefs.timeFormat === '12h' ? (
                      <div className="border-line bg-surface-muted inline-flex rounded-md border p-0.5">
                        <button
                          type="button"
                          onClick={() => toggleAmPm(false)}
                          className={cn(
                            'rounded px-2 py-0.5 text-[0.6875rem] font-semibold',
                            !isPm ? 'bg-brand-600 text-white' : 'text-ink-muted',
                          )}
                        >
                          AM
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleAmPm(true)}
                          className={cn(
                            'rounded px-2 py-0.5 text-[0.6875rem] font-semibold',
                            isPm ? 'bg-brand-600 text-white' : 'text-ink-muted',
                          )}
                        >
                          PM
                        </button>
                      </div>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="border-line bg-surface-inset max-h-36 overflow-y-auto rounded-md border p-1">
                      {(prefs.timeFormat === '12h'
                        ? [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
                        : Array.from({ length: 24 }, (_, h) => h)
                      ).map((hVal) => {
                        const isHourSelected =
                          prefs.timeFormat === '12h' ? activeHour12 === hVal : activeHour === hVal
                        const target24 =
                          prefs.timeFormat === '12h' ? (isPm ? (hVal % 12) + 12 : hVal % 12) : hVal
                        return (
                          <button
                            key={hVal}
                            type="button"
                            aria-label={`Hour ${pad2(hVal)}`}
                            onClick={() => selectHour24(target24)}
                            className={cn(
                              'block w-full rounded px-2 py-1 text-center tabular-nums',
                              isHourSelected
                                ? 'bg-brand-600 font-semibold text-white'
                                : 'text-ink hover:bg-surface-muted',
                            )}
                          >
                            {pad2(hVal)}
                          </button>
                        )
                      })}
                    </div>

                    <div className="border-line bg-surface-inset max-h-36 overflow-y-auto rounded-md border p-1">
                      {Array.from({ length: 60 }, (_, m) => m).map((mVal) => (
                        <button
                          key={mVal}
                          type="button"
                          aria-label={`Minute ${pad2(mVal)}`}
                          onClick={() => selectMinute(mVal)}
                          className={cn(
                            'block w-full rounded px-2 py-1 text-center tabular-nums',
                            activeMinute === mVal
                              ? 'bg-brand-600 font-semibold text-white'
                              : 'text-ink hover:bg-surface-muted',
                          )}
                        >
                          {pad2(mVal)}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}

              <div className="border-line mt-2.5 flex items-center justify-between gap-2 border-t pt-2">
                <button
                  type="button"
                  onClick={() => {
                    const now = todayIsoLocal()
                    const nextIso = buildCanonicalTemporal(kind, now.dateIso, now.hour, now.minute)
                    setIsEditingText(false)
                    emitCanonicalChange(nextIso)
                    if (kind === 'date') setOpen(false)
                  }}
                  className="text-brand-600 hover:underline font-medium"
                >
                  {kind === 'date'
                    ? t('workspace.extra.calendarOverview.today')
                    : t('workspace.extra.fleetOpsUi.pickerNow')}
                </button>

                <div className="flex items-center gap-2">
                  {!required && canonicalIso ? (
                    <button
                      type="button"
                      onClick={() => {
                        setIsEditingText(false)
                        emitCanonicalChange('')
                        setOpen(false)
                      }}
                      className="text-ink-muted hover:text-ink inline-flex items-center gap-0.5"
                    >
                      <X className="size-3" aria-hidden="true" />
                      {t('workspace.extra.fleetOpsUi.pickerClear')}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="bg-brand-600 rounded px-2.5 py-1 font-medium text-white"
                  >
                    {t('workspace.extra.fleetOpsUi.pickerDone')}
                  </button>
                </div>
              </div>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
    )
  },
)
