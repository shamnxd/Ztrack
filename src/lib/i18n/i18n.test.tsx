import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher'

import { getEffectiveLocale, setLocalePreference } from './locale-preference'
import { SUPPORTED_LOCALES, getLocaleDirection, isRtlLocale } from './regions'
import { ar } from './translations/ar'
import { de } from './translations/de'
import { en } from './translations/en'
import { es } from './translations/es'
import { fr } from './translations/fr'
import { hi } from './translations/hi'
import { pt } from './translations/pt'
import type { TranslationDictionary } from './translations/types'

function collectLeafEntries(obj: Record<string, unknown>, prefix = ''): Array<[string, string]> {
  const entries: Array<[string, string]> = []
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof value === 'string') {
      entries.push([path, value])
    } else if (value && typeof value === 'object') {
      entries.push(...collectLeafEntries(value as Record<string, unknown>, path))
    }
  }
  return entries
}

function extractPlaceholders(text: string): string[] {
  return Array.from(text.matchAll(/\{\{(\w+)\}\}/g), (match) => match[1]!).sort()
}

describe('i18n translation dictionaries & RTL layout support', () => {
  afterEach(async () => {
    await setLocalePreference('en')
    await setLocalePreference('auto')
  })

  it('ships complete, non-empty translations and matching placeholders across all 7 languages', () => {
    const dictionaries: Record<string, TranslationDictionary> = {
      en,
      ar,
      fr,
      es,
      pt,
      de,
      hi,
    }
    expect(Object.keys(dictionaries).sort()).toEqual(
      SUPPORTED_LOCALES.map((locale) => locale.value).sort(),
    )

    const baseEntries = collectLeafEntries(en as unknown as Record<string, unknown>)
    expect(baseEntries.length).toBeGreaterThan(200)

    for (const [localeCode, dict] of Object.entries(dictionaries)) {
      const targetMap = new Map(collectLeafEntries(dict as unknown as Record<string, unknown>))
      expect(targetMap.size).toBe(baseEntries.length)

      for (const [key, enText] of baseEntries) {
        const translated = targetMap.get(key)
        expect(translated, `${localeCode} missing ${key}`).toBeTypeOf('string')
        expect(translated!.trim().length, `${localeCode} empty ${key}`).toBeGreaterThan(0)
        expect(extractPlaceholders(translated!), `${localeCode} placeholders for ${key}`).toEqual(
          extractPlaceholders(enText),
        )
      }
    }
  })

  it('recognizes Arabic as RTL and switches document dir and lang attributes', async () => {
    expect(isRtlLocale('ar')).toBe(true)
    expect(isRtlLocale('ar-OM')).toBe(true)
    expect(getLocaleDirection('ar')).toBe('rtl')
    expect(getLocaleDirection('en')).toBe('ltr')
    expect(getLocaleDirection('fr')).toBe('ltr')

    await setLocalePreference('ar')
    expect(getEffectiveLocale()).toBe('ar')
    expect(document.documentElement.lang).toBe('ar')
    expect(document.documentElement.dir).toBe('rtl')

    await setLocalePreference('fr')
    expect(getEffectiveLocale()).toBe('fr')
    expect(document.documentElement.lang).toBe('fr')
    expect(document.documentElement.dir).toBe('ltr')
  })

  it('allows switching language from the header LanguageSwitcher into Arabic RTL', async () => {
    const user = userEvent.setup()
    render(<LanguageSwitcher variant="header" />)

    const trigger = screen.getByRole('button', { name: /Language/i })
    await user.click(trigger)

    const arabicOption = await screen.findByRole('menuitem', { name: /العربية/i })
    await user.click(arabicOption)

    await waitFor(() => {
      expect(document.documentElement.lang).toBe('ar')
      expect(document.documentElement.dir).toBe('rtl')
    })
  })
})
