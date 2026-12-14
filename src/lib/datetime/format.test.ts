import { afterEach, describe, expect, it } from 'vitest'

import {
  formatDate,
  formatDateTime,
  formatHourMark,
  formatIsoDate,
  formatTemporalDisplay,
  formatTime,
  getTemporalPlaceholder,
  parseTemporalDisplay,
  setDateTimeFormatPreferences,
} from './format'

describe('date and time presentation', () => {
  afterEach(() => {
    setDateTimeFormatPreferences({ dateFormat: 'dd/MM/yyyy', timeFormat: '24h' })
  })

  it('defaults to DD/MM/YYYY and 24-hour HH:mm across locales', () => {
    // 14 Dec 2026 14:05 UTC = 18:05 Asia/Muscat (UTC+4)
    const afternoon = new Date('2026-12-14T14:05:00.000Z')
    const midnight = new Date('2026-12-14T20:07:00.000Z') // 00:07 on 15/12/2026 in Asia/Muscat

    expect(formatDate(afternoon, { locale: 'en', timeZone: 'Asia/Muscat' })).toBe('14/12/2026')
    expect(formatDate(afternoon, { locale: 'ar', timeZone: 'Asia/Muscat' })).toBe('14/12/2026')
    expect(formatTime(afternoon, { locale: 'en', timeZone: 'Asia/Muscat' })).toBe('18:05')
    expect(formatDateTime(afternoon, { locale: 'en', timeZone: 'Asia/Muscat' })).toBe(
      '14/12/2026 18:05',
    )

    expect(formatDate(midnight, { locale: 'en', timeZone: 'Asia/Muscat' })).toBe('15/12/2026')
    expect(formatTime(midnight, { locale: 'en', timeZone: 'Asia/Muscat' })).toBe('00:07')
    expect(formatDateTime(midnight, { locale: 'en', timeZone: 'Asia/Muscat' })).toBe(
      '15/12/2026 00:07',
    )
  })

  it('supports configurable date and hour formats from workspace settings', () => {
    const afternoon = new Date('2026-12-14T14:05:00.000Z') // 18:05 Asia/Muscat
    const midnight = new Date('2026-12-14T20:07:00.000Z') // 00:07 on 15/12/2026 Asia/Muscat

    setDateTimeFormatPreferences({ dateFormat: 'MM/dd/yyyy', timeFormat: '12h' })
    expect(formatDate(afternoon, { timeZone: 'Asia/Muscat' })).toBe('12/14/2026')
    expect(formatTime(afternoon, { timeZone: 'Asia/Muscat' })).toBe('06:05 PM')
    expect(formatDateTime(afternoon, { timeZone: 'Asia/Muscat' })).toBe('12/14/2026 06:05 PM')
    expect(formatTime(midnight, { timeZone: 'Asia/Muscat' })).toBe('12:07 AM')
    expect(formatIsoDate('2026-12-14')).toBe('12/14/2026')

    setDateTimeFormatPreferences({ dateFormat: 'yyyy-MM-dd', timeFormat: '24h' })
    expect(formatDate(afternoon, { timeZone: 'Asia/Muscat' })).toBe('2026-12-14')
    expect(formatTime(afternoon, { timeZone: 'Asia/Muscat' })).toBe('18:05')
    expect(formatIsoDate('2026-12-14')).toBe('2026-12-14')

    setDateTimeFormatPreferences({ dateFormat: 'dd.MM.yyyy', timeFormat: '24h' })
    expect(formatDate(afternoon, { timeZone: 'Asia/Muscat' })).toBe('14.12.2026')
    expect(formatIsoDate('2026-12-14')).toBe('14.12.2026')
  })

  it('formats ISO calendar dates using active preference or fallback', () => {
    expect(formatIsoDate('2026-12-14')).toBe('14/12/2026')
    expect(formatIsoDate('1992-06-14')).toBe('14/06/1992')
    expect(formatIsoDate(null)).toBe('—')
    expect(formatIsoDate(undefined, ' ')).toBe(' ')
  })

  it('formats and parses date, datetime-local, time, and calendar hour marks by config', () => {
    expect(formatTemporalDisplay('2026-12-14', 'date')).toBe('14/12/2026')
    expect(formatTemporalDisplay('2026-12-14T15:36', 'datetime-local')).toBe('14/12/2026 15:36')
    expect(formatHourMark(6)).toBe('06')
    expect(getTemporalPlaceholder('datetime-local')).toBe('DD/MM/YYYY HH:mm')

    expect(parseTemporalDisplay('14/12/2026', 'date')).toBe('2026-12-14')
    expect(parseTemporalDisplay('14/12/2026 15:36', 'datetime-local')).toBe('2026-12-14T15:36')
    expect(parseTemporalDisplay('2026-12-14T15:36', 'datetime-local')).toBe('2026-12-14T15:36')
    expect(parseTemporalDisplay('31/02/2026', 'date')).toBeNull()

    setDateTimeFormatPreferences({ dateFormat: 'MM/dd/yyyy', timeFormat: '12h' })
    expect(formatTemporalDisplay('2026-12-14T15:36', 'datetime-local')).toBe('12/14/2026 03:36 PM')
    expect(formatTemporalDisplay('2026-12-14T00:05', 'datetime-local')).toBe('12/14/2026 12:05 AM')
    expect(formatHourMark(18)).toBe('6p')
    expect(getTemporalPlaceholder('datetime-local')).toBe('MM/DD/YYYY hh:mm AM')
    expect(parseTemporalDisplay('12/14/2026 03:36 PM', 'datetime-local')).toBe('2026-12-14T15:36')
    expect(parseTemporalDisplay('12/14/2026 12:05 AM', 'datetime-local')).toBe('2026-12-14T00:05')
  })
})
