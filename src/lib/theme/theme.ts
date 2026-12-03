import { useLayoutEffect, useSyncExternalStore } from 'react'

export type ThemePreference = 'light' | 'dark'

/** Read before the app loads by public/theme-init.js; keep the two in step. */
const STORAGE_KEY = 'ztrack.theme'
const THEME_COLOR = { light: '#f2f2f7', dark: '#000000' } as const

const listeners = new Set<() => void>()
let forcedLightCount = 0

function readPreference(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    if (stored === 'dark') return 'dark'
  } catch {
    // Storage unavailable: keep light default.
  }
  return 'light'
}

let current: ThemePreference = typeof window === 'undefined' ? 'light' : readPreference()
if (typeof document !== 'undefined') {
  applyMode(current)
}

function applyMode(mode: ThemePreference) {
  document.documentElement.dataset.theme = mode
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[mode])
}

function applyEffectiveTheme() {
  applyMode(forcedLightCount > 0 ? 'light' : current)
}

export function setThemePreference(preference: ThemePreference) {
  current = preference
  try {
    window.localStorage.setItem(STORAGE_KEY, preference)
  } catch {
    // The choice still applies for this visit.
  }
  applyEffectiveTheme()
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  const handleStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) {
      current = readPreference()
      applyEffectiveTheme()
      listener()
    }
  }
  window.addEventListener('storage', handleStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', handleStorage)
  }
}

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => 'light',
  )
}

/**
 * Keeps public marketing and auth pages (including Radix portals on body) in
 * light mode regardless of the panel theme saved for dashboards.
 */
export function useForceLightTheme() {
  useLayoutEffect(() => {
    forcedLightCount += 1
    applyEffectiveTheme()
    return () => {
      forcedLightCount = Math.max(0, forcedLightCount - 1)
      applyEffectiveTheme()
    }
  }, [])
}
