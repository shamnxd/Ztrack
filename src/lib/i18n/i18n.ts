import i18next, { type TFunction } from 'i18next'
import { initReactI18next, useTranslation } from 'react-i18next'

import { type SupportedLocale, resolveLocaleTag } from './regions'
import { en } from './translations/en'
import type { TranslationDictionary } from './translations/types'

type LocaleLoader = () => Promise<
  { readonly default?: TranslationDictionary } & Record<string, unknown>
>

const LOCALE_LOADERS: Record<Exclude<SupportedLocale, 'en'>, LocaleLoader> = {
  ar: () => import('./translations/ar').then((m) => ({ default: m.ar })),
  fr: () => import('./translations/fr').then((m) => ({ default: m.fr })),
  es: () => import('./translations/es').then((m) => ({ default: m.es })),
  pt: () => import('./translations/pt').then((m) => ({ default: m.pt })),
  de: () => import('./translations/de').then((m) => ({ default: m.de })),
  hi: () => import('./translations/hi').then((m) => ({ default: m.hi })),
}

const pendingLoads = new Map<SupportedLocale, Promise<void>>()
const loadedFonts = new Set<string>()
const pendingFonts = new Map<string, Promise<void>>()

export async function ensureFontForLocale(rawLocale: string): Promise<void> {
  const locale = resolveLocaleTag(rawLocale)
  if (!locale || (locale !== 'ar' && locale !== 'hi')) return
  if (loadedFonts.has(locale)) return

  const inFlight = pendingFonts.get(locale)
  if (inFlight) return inFlight

  const loadFont = (
    locale === 'ar'
      ? import('@fontsource-variable/noto-sans-arabic')
      : Promise.all([
          import('@fontsource/noto-sans-devanagari/400.css'),
          import('@fontsource/noto-sans-devanagari/500.css'),
          import('@fontsource/noto-sans-devanagari/700.css'),
        ])
  )
    .then(() => {
      loadedFonts.add(locale)
    })
    .finally(() => {
      pendingFonts.delete(locale)
    })

  pendingFonts.set(locale, loadFont)
  return loadFont
}

if (!i18next.isInitialized) {
  void i18next.use(initReactI18next).init({
    resources: {
      en: { translation: en },
    },
    lng: 'en',
    fallbackLng: 'en',
    defaultNS: 'translation',
    interpolation: {
      escapeValue: false,
    },
    returnNull: false,
    react: {
      useSuspense: false,
    },
  })
}

export async function ensureLocaleLoaded(locale: SupportedLocale): Promise<void> {
  void ensureFontForLocale(locale)

  if (locale === 'en' || i18next.hasResourceBundle(locale, 'translation')) {
    return
  }

  const existingLoad = pendingLoads.get(locale)
  if (existingLoad) {
    return existingLoad
  }

  const loader = LOCALE_LOADERS[locale]
  const loadPromise = loader()
    .then((mod) => {
      const dict = mod.default
      if (dict) {
        i18next.addResourceBundle(locale, 'translation', dict, true, true)
      }
    })
    .finally(() => {
      pendingLoads.delete(locale)
    })

  pendingLoads.set(locale, loadPromise)
  return loadPromise
}

export async function changeI18nLanguage(locale: SupportedLocale): Promise<void> {
  await ensureLocaleLoaded(locale)
  if (i18next.language !== locale) {
    await i18next.changeLanguage(locale)
  }
}

export function getActiveI18nLanguage(): SupportedLocale {
  return resolveLocaleTag(i18next.resolvedLanguage || i18next.language) ?? 'en'
}

export function translate(key: string, options?: Record<string, unknown>): string {
  return options ? i18next.t(key, options) : i18next.t(key)
}

export function useAppTranslation(): {
  readonly t: TFunction<'translation', undefined>
  readonly i18n: typeof i18next
  readonly locale: SupportedLocale
} {
  const { t, i18n } = useTranslation()
  const locale = resolveLocaleTag(i18n.resolvedLanguage || i18n.language) ?? 'en'
  return { t, i18n, locale }
}

export { i18next }
