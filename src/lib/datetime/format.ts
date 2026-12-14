/**
 * Presentation of dates and times.
 *
 * Everything here takes an explicit time zone and locale. There is deliberately
 * no "format this in the local zone" helper: for a rental agency, the correct
 * zone is the agency's, not whatever the browser happens to be set to.
 */

import { useSyncExternalStore } from 'react'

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
let preferenceSnapshot: {
  readonly dateFormat: DateFormatPattern
  readonly timeFormat: TimeFormatPattern
} = {
  dateFormat: DEFAULT_DATE_FORMAT,
  timeFormat: DEFAULT_TIME_FORMAT,
}
const preferenceListeners = new Set<() => void>()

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
  const nextDateFormat = normalizeDateFormat(prefs.dateFormat)
  const nextTimeFormat = normalizeTimeFormat(prefs.timeFormat)
  if (nextDateFormat === activeDateFormat && nextTimeFormat === activeTimeFormat) {
    return
  }
  activeDateFormat = nextDateFormat
  activeTimeFormat = nextTimeFormat
  preferenceSnapshot = { dateFormat: nextDateFormat, timeFormat: nextTimeFormat }
  for (const listener of preferenceListeners) {
    listener()
  }
}

export function getDateTimeFormatPreferences(): {
  readonly dateFormat: DateFormatPattern
  readonly timeFormat: TimeFormatPattern
} {
  return preferenceSnapshot
}

export function subscribeDateTimeFormatPreferences(listener: () => void): () => void {
  preferenceListeners.add(listener)
  return () => {
    preferenceListeners.delete(listener)
  }
}

export function useDateTimeFormatPreferences(): {
  readonly dateFormat: DateFormatPattern
  readonly timeFormat: TimeFormatPattern
} {
  return useSyncExternalStore(
    subscribeDateTimeFormatPreferences,
    getDateTimeFormatPreferences,
    getDateTimeFormatPreferences,
  )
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

export type TemporalInputKind = 'date' | 'datetime-local' | 'time'

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1800 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false
  }
  const check = new Date(Date.UTC(year, month - 1, day))
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  )
}

function parseDatePartString(
  rawDate: string,
  dateFormat: DateFormatPattern,
): { year: number; month: number; day: number } | null {
  const trimmed = rawDate.trim()
  const isoMatch = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(trimmed)
  if (isoMatch) {
    const year = Number(isoMatch[1])
    const month = Number(isoMatch[2])
    const day = Number(isoMatch[3])
    return isValidCalendarDate(year, month, day) ? { year, month, day } : null
  }

  const dmyOrMdyMatch = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(trimmed)
  if (!dmyOrMdyMatch) return null

  const first = Number(dmyOrMdyMatch[1])
  const second = Number(dmyOrMdyMatch[2])
  const year = Number(dmyOrMdyMatch[3])
  const isMonthFirst = dateFormat === 'MM/dd/yyyy'
  const month = isMonthFirst ? first : second
  const day = isMonthFirst ? second : first
  return isValidCalendarDate(year, month, day) ? { year, month, day } : null
}

function parseTimePartString(rawTime: string): { hour: number; minute: number } | null {
  const trimmed = rawTime.trim()
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?(?:\s*(am|pm|a|p))?$/i.exec(trimmed)
  if (!match) return null

  let hour = Number(match[1])
  const minute = Number(match[2])
  const period = match[3]?.toLowerCase()

  if (minute < 0 || minute > 59) return null

  if (period) {
    if (hour < 1 || hour > 12) return null
    const isPm = period === 'pm' || period === 'p'
    if (isPm && hour < 12) hour += 12
    if (!isPm && hour === 12) hour = 0
  } else if (hour < 0 || hour > 23) {
    return null
  }

  return { hour, minute }
}

/** Compact hour label for calendar grid columns according to 24h / 12h config. */
export function formatHourMark(hour: number, timeFormat?: TimeFormatPattern): string {
  const format = timeFormat ?? activeTimeFormat
  if (format === '12h') {
    if (hour === 0) return '12a'
    if (hour < 12) return `${hour}a`
    if (hour === 12) return '12p'
    return `${hour - 12}p`
  }
  return pad2(hour)
}

/** Formats canonical ISO date / datetime-local / time strings into the active agency format. */
export function formatTemporalDisplay(
  isoValue: string,
  kind: TemporalInputKind,
  prefs?: { readonly dateFormat?: DateFormatPattern; readonly timeFormat?: TimeFormatPattern },
): string {
  const trimmed = isoValue.trim()
  if (!trimmed) return ''

  const dateFmt = prefs?.dateFormat ?? activeDateFormat
  const timeFmt = prefs?.timeFormat ?? activeTimeFormat

  if (kind === 'date') {
    const parsed = parseDatePartString(trimmed, 'yyyy-MM-dd')
    return parsed ? formatDateFromParts(parsed.year, parsed.month, parsed.day, dateFmt) : trimmed
  }

  if (kind === 'time') {
    const parsed = parseTimePartString(trimmed)
    return parsed ? formatTimeFromParts(parsed.hour, parsed.minute, timeFmt) : trimmed
  }

  const dtMatch = /^(\d{4}-\d{2}-\d{2})[T\s](\d{2}:\d{2})(?::\d{2})?$/.exec(trimmed)
  if (!dtMatch) return trimmed
  const dateParsed = parseDatePartString(dtMatch[1]!, 'yyyy-MM-dd')
  const timeParsed = parseTimePartString(dtMatch[2]!)
  if (!dateParsed || !timeParsed) return trimmed

  return `${formatDateFromParts(dateParsed.year, dateParsed.month, dateParsed.day, dateFmt)} ${formatTimeFromParts(timeParsed.hour, timeParsed.minute, timeFmt)}`
}

/** Parses user text (in agency config or canonical ISO) back into canonical HTML value. */
export function parseTemporalDisplay(
  raw: string,
  kind: TemporalInputKind,
  prefs?: { readonly dateFormat?: DateFormatPattern; readonly timeFormat?: TimeFormatPattern },
): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return ''

  const dateFmt = prefs?.dateFormat ?? activeDateFormat

  if (kind === 'date') {
    const parsed = parseDatePartString(trimmed, dateFmt)
    return parsed
      ? `${String(parsed.year).padStart(4, '0')}-${pad2(parsed.month)}-${pad2(parsed.day)}`
      : null
  }

  if (kind === 'time') {
    const parsed = parseTimePartString(trimmed)
    return parsed ? `${pad2(parsed.hour)}:${pad2(parsed.minute)}` : null
  }

  const isoDt = /^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2})[T\s]+(.+)$/.exec(trimmed)
  if (isoDt) {
    const dateParsed = parseDatePartString(isoDt[1]!, dateFmt)
    const timeParsed = parseTimePartString(isoDt[2]!)
    if (!dateParsed || !timeParsed) return null
    return `${String(dateParsed.year).padStart(4, '0')}-${pad2(dateParsed.month)}-${pad2(dateParsed.day)}T${pad2(timeParsed.hour)}:${pad2(timeParsed.minute)}`
  }

  const spaceIdx = trimmed.indexOf(' ')
  if (spaceIdx <= 0) return null
  const datePart = trimmed.slice(0, spaceIdx)
  const timePart = trimmed.slice(spaceIdx + 1)
  const dateParsed = parseDatePartString(datePart, dateFmt)
  const timeParsed = parseTimePartString(timePart)
  if (!dateParsed || !timeParsed) return null
  return `${String(dateParsed.year).padStart(4, '0')}-${pad2(dateParsed.month)}-${pad2(dateParsed.day)}T${pad2(timeParsed.hour)}:${pad2(timeParsed.minute)}`
}

/** Human-readable input placeholder matching active Date & Hour format settings. */
export function getTemporalPlaceholder(
  kind: TemporalInputKind,
  prefs?: { readonly dateFormat?: DateFormatPattern; readonly timeFormat?: TimeFormatPattern },
): string {
  const dateFmt = prefs?.dateFormat ?? activeDateFormat
  const timeFmt = prefs?.timeFormat ?? activeTimeFormat

  const datePlaceholder =
    dateFmt === 'MM/dd/yyyy'
      ? 'MM/DD/YYYY'
      : dateFmt === 'yyyy-MM-dd'
        ? 'YYYY-MM-DD'
        : dateFmt === 'dd.MM.yyyy'
          ? 'DD.MM.YYYY'
          : 'DD/MM/YYYY'

  const timePlaceholder = timeFmt === '12h' ? 'hh:mm AM' : 'HH:mm'

  if (kind === 'date') return datePlaceholder
  if (kind === 'time') return timePlaceholder
  return `${datePlaceholder} ${timePlaceholder}`
}
