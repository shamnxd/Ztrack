import { useSyncExternalStore } from 'react'

import { changeI18nLanguage, ensureLocaleLoaded, i18next } from './i18n'
import {
  type SupportedLocale,
  getLocaleDirection,
  guessRegionalDefaults,
  isSupportedLocale,
  resolveLocaleTag,
} from './regions'

export type LocalePreference = SupportedLocale | 'auto'

export const LOCALE_STORAGE_KEY = 'ztrack.locale'

const listeners = new Set<() => void>()

let currentPreference: LocalePreference = readInitialPreference()
let currentWorkspaceLocale: SupportedLocale | null = null
let effectiveLocale: SupportedLocale = computeEffectiveLocale()

function readQueryLangOverride(): SupportedLocale | null {
  if (typeof window === 'undefined') return null
  try {
    const lang = new URLSearchParams(window.location.search).get('lang')
    return lang ? resolveLocaleTag(lang) : null
  } catch {
    return null
  }
}

function readStoredPreference(): LocalePreference {
  if (typeof window === 'undefined') return 'auto'
  try {
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY)
    if (!raw || raw === 'auto') return 'auto'
    const normalized = raw.trim().toLowerCase()
    return isSupportedLocale(normalized) ? normalized : 'auto'
  } catch {
    return 'auto'
  }
}

function readInitialPreference(): LocalePreference {
  const queryOverride = readQueryLangOverride()
  if (queryOverride) {
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, queryOverride)
    } catch {
      // Choice still applies in memory for this visit.
    }
    return queryOverride
  }
  return readStoredPreference()
}

export function getAutoDetectedRegionalLocale(): SupportedLocale {
  // Keep unit tests deterministic on CI runners regardless of machine timezone
  // unless a test explicitly mocks or calls guessRegionalDefaults().
  if (import.meta.env.VITEST) {
    return 'en'
  }
  return guessRegionalDefaults().locale
}

function computeEffectiveLocale(): SupportedLocale {
  const queryOverride = readQueryLangOverride()
  if (queryOverride) return queryOverride
  if (currentPreference !== 'auto') return currentPreference
  if (currentWorkspaceLocale) return currentWorkspaceLocale
  return getAutoDetectedRegionalLocale()
}

export function applyDocumentLocale(locale: SupportedLocale): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.lang = locale
  root.dir = getLocaleDirection(locale)
}

function notifyListeners(): void {
  listeners.forEach((listener) => listener())
}

function syncEffectiveLocale(options?: { readonly syncI18n?: boolean }): void {
  const next = computeEffectiveLocale()
  const changed = next !== effectiveLocale
  effectiveLocale = next
  applyDocumentLocale(next)

  if (options?.syncI18n !== false) {
    void changeI18nLanguage(next).then(() => {
      if (changed) notifyListeners()
    })
  }

  if (changed) {
    notifyListeners()
  }
}

if (typeof document !== 'undefined') {
  applyDocumentLocale(effectiveLocale)
  if (effectiveLocale !== 'en') {
    void changeI18nLanguage(effectiveLocale).then(() => {
      notifyListeners()
    })
  }
}

export async function setLocalePreference(preference: LocalePreference): Promise<SupportedLocale> {
  currentPreference = preference
  try {
    if (preference === 'auto') {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, 'auto')
    } else {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, preference)
    }
  } catch {
    // Preference still applies for this session.
  }

  const next = computeEffectiveLocale()
  effectiveLocale = next
  await ensureLocaleLoaded(next)
  await changeI18nLanguage(next)
  applyDocumentLocale(next)
  notifyListeners()
  return next
}

/**
 * Syncs the active workspace's configured locale (`organization.locale`).
 * Applies only when the user has not explicitly picked a manual header override.
 */
export function syncWorkspaceLocale(workspaceLocale: string | null | undefined): void {
  const resolved = resolveLocaleTag(workspaceLocale)
  if (resolved === currentWorkspaceLocale) return
  currentWorkspaceLocale = resolved
  syncEffectiveLocale()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const handleStorage = (event: StorageEvent) => {
    if (event.key === LOCALE_STORAGE_KEY) {
      currentPreference = readStoredPreference()
      syncEffectiveLocale()
      listener()
    }
  }
  const handleLanguageChanged = () => {
    listener()
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', handleStorage)
  }
  i18next.on('languageChanged', handleLanguageChanged)
  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', handleStorage)
    }
    i18next.off('languageChanged', handleLanguageChanged)
  }
}

export function useLocalePreference(): LocalePreference {
  return useSyncExternalStore(
    subscribe,
    () => currentPreference,
    () => 'auto',
  )
}

export function useEffectiveLocale(): SupportedLocale {
  return useSyncExternalStore(
    subscribe,
    () => effectiveLocale,
    () => 'en',
  )
}

export function getEffectiveLocale(): SupportedLocale {
  return effectiveLocale
}
