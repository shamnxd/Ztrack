import { describe, expect, it, vi } from 'vitest'

import {
  getCurrencyForCountry,
  guessRegionalDefaults,
  isValidCurrencyCode,
  listCurrencies,
  resolveDefaultCountryCode,
} from './regions'

describe('guessRegionalDefaults', () => {
  it('resolves India country, INR, and Asia/Kolkata when the browser reports Asia/Calcutta with en-US', () => {
    const result = guessRegionalDefaults({
      timeZone: 'Asia/Calcutta',
      language: 'en-US',
      supportedTimeZones: ['Asia/Kolkata', 'America/New_York', 'UTC'],
    })

    expect(result.countryCode).toBe('IN')
    expect(result.defaultCurrency).toBe('INR')
    expect(result.timeZone).toBe('Asia/Kolkata')
    expect(result.locale).toBe('en')
  })

  it('resolves India defaults when Asia/Kolkata is reported directly', () => {
    const result = guessRegionalDefaults({
      timeZone: 'Asia/Kolkata',
      language: 'en-IN',
      supportedTimeZones: ['Asia/Kolkata', 'UTC'],
    })

    expect(result).toEqual({
      countryCode: 'IN',
      defaultCurrency: 'INR',
      timeZone: 'Asia/Kolkata',
      locale: 'en',
    })
  })

  it('resolves regional language and defaults dynamically outside India', () => {
    expect(
      guessRegionalDefaults({
        timeZone: 'Asia/Dubai',
        language: 'en-US',
        supportedTimeZones: ['Asia/Dubai', 'UTC'],
      }),
    ).toEqual({
      countryCode: 'AE',
      defaultCurrency: 'AED',
      timeZone: 'Asia/Dubai',
      locale: 'ar',
    })

    expect(
      guessRegionalDefaults({
        timeZone: 'Asia/Muscat',
        language: 'en-OM',
        supportedTimeZones: ['Asia/Muscat', 'UTC'],
      }),
    ).toEqual({
      countryCode: 'OM',
      defaultCurrency: 'OMR',
      timeZone: 'Asia/Muscat',
      locale: 'ar',
    })

    expect(
      guessRegionalDefaults({
        timeZone: 'Europe/Berlin',
        language: 'en-US',
        supportedTimeZones: ['Europe/Berlin', 'UTC'],
      }),
    ).toEqual({
      countryCode: 'DE',
      defaultCurrency: 'EUR',
      timeZone: 'Europe/Berlin',
      locale: 'de',
    })

    expect(
      guessRegionalDefaults({
        timeZone: 'Europe/London',
        language: 'en-GB',
        supportedTimeZones: ['Europe/London', 'UTC'],
      }),
    ).toEqual({
      countryCode: 'GB',
      defaultCurrency: 'GBP',
      timeZone: 'Europe/London',
      locale: 'en',
    })

    expect(
      guessRegionalDefaults({
        timeZone: 'Europe/Paris',
        language: 'fr-FR',
        supportedTimeZones: ['Europe/Paris', 'UTC'],
      }),
    ).toEqual({
      countryCode: 'FR',
      defaultCurrency: 'EUR',
      timeZone: 'Europe/Paris',
      locale: 'fr',
    })
  })

  it('falls back to navigator region when timezone is unmapped', () => {
    const result = guessRegionalDefaults({
      timeZone: 'UTC',
      language: 'en-IN',
      supportedTimeZones: ['UTC'],
    })

    expect(result.countryCode).toBe('IN')
    expect(result.defaultCurrency).toBe('INR')
  })
})

describe('getCurrencyForCountry', () => {
  it('returns the local currency for known countries', () => {
    expect(getCurrencyForCountry('IN')).toBe('INR')
    expect(getCurrencyForCountry('GB')).toBe('GBP')
    expect(getCurrencyForCountry('AE')).toBe('AED')
    expect(getCurrencyForCountry('OM')).toBe('OMR')
  })
})

describe('resolveDefaultCountryCode', () => {
  it('prefers explicit organization country code, otherwise resolves from time zone', () => {
    expect(resolveDefaultCountryCode({ countryCode: 'om', timeZone: 'Asia/Kolkata' })).toBe('OM')
    expect(resolveDefaultCountryCode({ countryCode: null, timeZone: 'Asia/Muscat' })).toBe('OM')
    expect(resolveDefaultCountryCode({ countryCode: null, timeZone: 'Asia/Kolkata' })).toBe('IN')
  })
})

describe('currency validation & listing resilience', () => {
  it('recognises OMR and Gulf/ISO currencies even when Intl.supportedValuesOf omits them', () => {
    const spy = vi.spyOn(Intl, 'supportedValuesOf').mockReturnValue(['INR', 'USD', 'EUR'])
    try {
      expect(isValidCurrencyCode('OMR')).toBe(true)
      expect(isValidCurrencyCode('omr')).toBe(true)
      expect(isValidCurrencyCode('AED')).toBe(true)
      expect(isValidCurrencyCode('ZZZ')).toBe(false)
      expect(getCurrencyForCountry('OM')).toBe('OMR')
      expect(listCurrencies('en').some((option) => option.value === 'OMR')).toBe(true)
    } finally {
      spy.mockRestore()
    }
  })
})
