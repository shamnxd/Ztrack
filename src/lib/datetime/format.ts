/**
 * Presentation of dates and times.
 *
 * Everything here takes an explicit time zone and locale. There is deliberately
 * no "format this in the local zone" helper: for a rental agency, the correct
 * zone is the agency's, not whatever the browser happens to be set to.
 */

import { getZonedParts, isValidTimeZone } from './timezone'

export const DATE_FORMATS = ['dd/MM/yyyy', 'MM/dd/yyyy', 'yyyy-MM-dd', 'dd.MM.yyyy'] as const
export type DateFormatPattern = (typeof DATE_FORMATS)[number]

export const TIME_FORMATS = ['24h', '12h'] as const
export type TimeFormatPattern = (typeof TIME_FORMATS)[number]

export const DEFAULT_DATE_FORMAT: DateFormatPattern = 'dd/MM/yyyy'
export const DEFAULT_TIME_FORMAT: TimeFormatPattern = '24h'

export const DATE_FORMAT_OPTIONS: ReadonlyArray<{
  readonly value: DateFormatPattern
  readonly label: string
}> = [
  { value: 'dd/MM/yyyy', label: 'DD/MM/YYYY (14/12/2026)' },
  { value: 'MM/dd/yyyy', label: 'MM/DD/YYYY (12/14/2026)' },
  { value: 'yyyy-MM-dd', label: 'YYYY-MM-DD (2026-12-14)' },
  { value: 'dd.MM.yyyy', label: 'DD.MM.YYYY (14.12.2026)' },
]

export interface DateDisplayOptions {
  readonly locale?: string
  readonly timeZone: string
  readonly dateFormat?: DateFormatPattern
  readonly timeFormat?: TimeFormatPattern
}

let activeDateFormat: DateFormatPattern = DEFAULT_DATE_FORMAT
let activeTimeFormat: TimeFormatPattern = DEFAULT_TIME_FORMAT

export function normalizeDateFormat(value: string | null | undefined): DateFormatPattern {
  return (DATE_FORMATS as readonly string[]).includes(value ?? '')
    ? (value as DateFormatPattern)
    : DEFAULT_DATE_FORMAT
}

export function normalizeTimeFormat(value: string | null | undefined): TimeFormatPattern {
  return value === '12h' ? '12h' : DEFAULT_TIME_FORMAT
}

export function setDateTimeFormatPreferences(prefs: {
  readonly dateFormat?: string | null
  readonly timeFormat?: string | null
}): void {
  activeDateFormat = normalizeDateFormat(prefs.dateFormat)
  activeTimeFormat = normalizeTimeFormat(prefs.timeFormat)
}

export function getDateTimeFormatPreferences(): {
  readonly dateFormat: DateFormatPattern
  readonly timeFormat: TimeFormatPattern
} {
  return {
    dateFormat: activeDateFormat,
    timeFormat: activeTimeFormat,
  }
}

function safeZone(timeZone: string): string {
  return isValidTimeZone(timeZone) ? timeZone : 'UTC'
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function formatDateFromParts(
  year: number,
  month: number,
  day: number,
  pattern: DateFormatPattern,
): string {
  const dd = pad2(day)
  const mm = pad2(month)
  const yyyy = String(year)

  switch (pattern) {
    case 'MM/dd/yyyy':
      return `${mm}/${dd}/${yyyy}`
    case 'yyyy-MM-dd':
      return `${yyyy}-${mm}-${dd}`
    case 'dd.MM.yyyy':
      return `${dd}.${mm}.${yyyy}`
    case 'dd/MM/yyyy':
      return `${dd}/${mm}/${yyyy}`
  }
}

function formatTimeFromParts(hour: number, minute: number, pattern: TimeFormatPattern): string {
  const mm = pad2(minute)
  if (pattern === '12h') {
    const period = hour >= 12 ? 'PM' : 'AM'
    const hour12 = hour % 12 || 12
    return `${pad2(hour12)}:${mm} ${period}`
  }
  return `${pad2(hour)}:${mm}`
}

function format(
  instant: Date,
  { locale = 'en', timeZone }: DateDisplayOptions,
  options: Intl.DateTimeFormatOptions,
): string {
  if (Number.isNaN(instant.getTime())) return '—'
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: safeZone(timeZone) }).format(
    instant,
  )
}

/** Formats a date according to the workspace's configured date format (default DD/MM/YYYY). */
export function formatDate(instant: Date, { timeZone, dateFormat }: DateDisplayOptions): string {
  if (Number.isNaN(instant.getTime())) return '—'
  const parts = getZonedParts(instant, safeZone(timeZone))
  return formatDateFromParts(parts.year, parts.month, parts.day, dateFormat ?? activeDateFormat)
}

/** Formats date + time according to the workspace's configured date & hour formats. */
export function formatDateTime(
  instant: Date,
  { timeZone, dateFormat, timeFormat }: DateDisplayOptions,
): string {
  if (Number.isNaN(instant.getTime())) return '—'
  const parts = getZonedParts(instant, safeZone(timeZone))
  const datePart = formatDateFromParts(
    parts.year,
    parts.month,
    parts.day,
    dateFormat ?? activeDateFormat,
  )
  const timePart = formatTimeFromParts(parts.hour, parts.minute, timeFormat ?? activeTimeFormat)
  return `${datePart} ${timePart}`
}

/** Formats time according to the workspace's configured 24h / 12h preference. */
export function formatTime(instant: Date, { timeZone, timeFormat }: DateDisplayOptions): string {
  if (Number.isNaN(instant.getTime())) return '—'
  const parts = getZonedParts(instant, safeZone(timeZone))
  return formatTimeFromParts(parts.hour, parts.minute, timeFormat ?? activeTimeFormat)
}

/** Formats a calendar ISO date (`YYYY-MM-DD`) using the workspace date format, or fallback. */
export function formatIsoDate(
  value: string | null | undefined,
  fallback = '—',
  dateFormat?: DateFormatPattern,
): string {
  if (!value) return fallback
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim())
  if (!match) return value
  return formatDateFromParts(
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    dateFormat ?? activeDateFormat,
  )
}

/** e.g. "March 2026" — for chart axes and period headings. */
export function formatMonth(instant: Date, options: DateDisplayOptions): string {
  return format(instant, options, { month: 'long', year: 'numeric' })
}

/** e.g. "Mar" — compact chart axis label. */
export function formatMonthShort(instant: Date, options: DateDisplayOptions): string {
  return format(instant, options, { month: 'short' })
}

/**
 * Parses a `date` column (`YYYY-MM-DD`) into the instant of local midnight in
 * the given zone. Postgres `date` values carry no zone, so interpreting them as
 * UTC and rendering them elsewhere is what makes a date display a day early.
 */
export function parseIsoDate(value: string, timeZone: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null

  const [, year, month, day] = match
  // Imported lazily-free: zonedPartsToInstant lives next door.
  return zonedMidnight(Number(year), Number(month), Number(day), timeZone)
}

function zonedMidnight(year: number, month: number, day: number, timeZone: string): Date {
  const naive = Date.UTC(year, month - 1, day)
  const zone = safeZone(timeZone)

  const offsetAt = (instant: Date): number => {
    const parts = getZonedParts(instant, zone)
    return (
      Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) -
      instant.getTime()
    )
  }

  const first = offsetAt(new Date(naive))
  const candidate = new Date(naive - first)
  const second = offsetAt(candidate)
  return second === first ? candidate : new Date(naive - second)
}

/**
 * Relative wording for compliance horizons: "in 12 days", "3 days ago".
 * Uses whole days as counted from the given zone.
 */
export function formatRelativeDays(days: number, locale = 'en'): string {
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })

  if (Math.abs(days) >= 60) {
    return formatter.format(Math.trunc(days / 30), 'month')
  }
  return formatter.format(days, 'day')
}
