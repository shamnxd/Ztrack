import { useLayoutEffect, useSyncExternalStore } from 'react'

export type ThemePreference = 'light' | 'dark'
export type ThemeStyle = 'default' | 'vivid' | 'volt' | 'mono'
export type UiExperience = 'classic' | 'v2'

export interface ThemeStyleSwatches {
  readonly canvas: string
  readonly surface: string
  readonly sidebar: string
  readonly line: string
  readonly accent: string
  readonly accentInk: string
  readonly secondaryAccent: string
  readonly ink: string
  readonly inkMuted: string
}

export interface ThemeStyleDefinition {
  readonly id: ThemeStyle
  readonly name: string
  readonly tag: string
  readonly description: string
  readonly iconVariant: 'minimal' | 'colour-tiles' | 'carbon-capsules' | 'outline-mono'
  readonly recommendedMode: ThemePreference
  readonly cardRadiusPx: number
  readonly controlRadiusPx: number
  readonly swatches: {
    readonly light: ThemeStyleSwatches
    readonly dark: ThemeStyleSwatches
  }
}

const STYLE_BY_ID: Record<ThemeStyle, ThemeStyleDefinition> = {
  default: {
    id: 'default',
    name: 'Ztrack',
    tag: 'Current',
    description:
      'Your current workspace look: grouped grey canvas, monochrome outline icons, and clean system blue.',
    iconVariant: 'minimal',
    recommendedMode: 'light',
    cardRadiusPx: 14,
    controlRadiusPx: 10,
    swatches: {
      light: {
        canvas: '#f2f2f7',
        surface: '#ffffff',
        sidebar: '#ffffff',
        line: '#e5e5ea',
        accent: '#0071e3',
        accentInk: '#ffffff',
        secondaryAccent: '#0a7d8c',
        ink: '#1c1c1e',
        inkMuted: '#636366',
      },
      dark: {
        canvas: '#000000',
        surface: '#1c1c1e',
        sidebar: '#141416',
        line: '#38383a',
        accent: '#0a84ff',
        accentInk: '#ffffff',
        secondaryAccent: '#40c8e0',
        ink: '#f5f5f7',
        inkMuted: '#aeaeb2',
      },
    },
  },
  vivid: {
    id: 'vivid',
    name: 'Chroma iOS',
    tag: 'Colour Icons',
    description:
      'Crisp bright surfaces, vivid electric blue active pills, and colour-coded rounded icon tiles across the sidebar and metrics.',
    iconVariant: 'colour-tiles',
    recommendedMode: 'light',
    cardRadiusPx: 16,
    controlRadiusPx: 10,
    swatches: {
      light: {
        canvas: '#f4f6fb',
        surface: '#ffffff',
        sidebar: '#ffffff',
        line: '#e4e9f2',
        accent: '#0066ff',
        accentInk: '#ffffff',
        secondaryAccent: '#ff9500',
        ink: '#111827',
        inkMuted: '#5b6474',
      },
      dark: {
        canvas: '#0b0f17',
        surface: '#151b26',
        sidebar: '#111620',
        line: '#252f42',
        accent: '#3b82f6',
        accentInk: '#ffffff',
        secondaryAccent: '#fb923c',
        ink: '#f3f6fc',
        inkMuted: '#9aa5ba',
      },
    },
  },
  volt: {
    id: 'volt',
    name: 'Volt Carbon',
    tag: 'Stealth Neon',
    description:
      'Matte obsidian cards, sculpted circular icon badges, and electric volt-lime highlights for fleet metrics.',
    iconVariant: 'carbon-capsules',
    recommendedMode: 'dark',
    cardRadiusPx: 18,
    controlRadiusPx: 12,
    swatches: {
      light: {
        canvas: '#f3f4ef',
        surface: '#ffffff',
        sidebar: '#ffffff',
        line: '#dadcd2',
        accent: '#c8ec1f',
        accentInk: '#0b0c0e',
        secondaryAccent: '#4b5563',
        ink: '#111317',
        inkMuted: '#525866',
      },
      dark: {
        canvas: '#0b0c0e',
        surface: '#15171c',
        sidebar: '#111317',
        line: '#272a33',
        accent: '#dff936',
        accentInk: '#0b0c0e',
        secondaryAccent: '#8e96a6',
        ink: '#f4f5f7',
        inkMuted: '#989faa',
      },
    },
  },
  mono: {
    id: 'mono',
    name: 'Mono Dispatch',
    tag: 'Minimal',
    description:
      'Architectural white canvas, sharp hairline borders, thin outline icons, and monochrome charcoal ink with green status signals.',
    iconVariant: 'outline-mono',
    recommendedMode: 'light',
    cardRadiusPx: 8,
    controlRadiusPx: 6,
    swatches: {
      light: {
        canvas: '#f7f7f8',
        surface: '#ffffff',
        sidebar: '#ffffff',
        line: '#e4e4e7',
        accent: '#18181b',
        accentInk: '#ffffff',
        secondaryAccent: '#16a34a',
        ink: '#111113',
        inkMuted: '#6e6e77',
      },
      dark: {
        canvas: '#0c0c0e',
        surface: '#141417',
        sidebar: '#111113',
        line: '#27272b',
        accent: '#f4f4f5',
        accentInk: '#09090b',
        secondaryAccent: '#22c55e',
        ink: '#f4f4f5',
        inkMuted: '#a1a1aa',
      },
    },
  },
}

export const THEME_STYLES: readonly ThemeStyleDefinition[] = [
  STYLE_BY_ID.default,
  STYLE_BY_ID.vivid,
  STYLE_BY_ID.volt,
  STYLE_BY_ID.mono,
]

export function isThemeStyle(value: string | null): value is ThemeStyle {
  return value === 'default' || value === 'vivid' || value === 'volt' || value === 'mono'
}

export function isUiExperience(value: string | null): value is UiExperience {
  return value === 'classic' || value === 'v2'
}

export function getThemeStyleDefinition(style: ThemeStyle): ThemeStyleDefinition {
  return STYLE_BY_ID[style]
}

/** Read before the app loads by public/theme-init.js; keep the two in step. */
const STORAGE_KEY = 'ztrack.theme'
const STORAGE_STYLE_KEY = 'ztrack.theme-style'
const STORAGE_UI_KEY = 'ztrack.ui'

const listeners = new Set<() => void>()
const styleListeners = new Set<() => void>()
const uiListeners = new Set<() => void>()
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

function readStyle(): ThemeStyle {
  try {
    const stored = window.localStorage.getItem(STORAGE_STYLE_KEY)
    if (isThemeStyle(stored)) return stored
  } catch {
    // Storage unavailable: keep default.
  }
  return 'default'
}

function readUiExperience(): UiExperience {
  try {
    const stored = window.localStorage.getItem(STORAGE_UI_KEY)
    if (isUiExperience(stored)) return stored
  } catch {
    // Storage unavailable: keep classic default.
  }
  return 'classic'
}

let current: ThemePreference = typeof window === 'undefined' ? 'light' : readPreference()
let currentStyle: ThemeStyle = typeof window === 'undefined' ? 'default' : readStyle()
let currentUi: UiExperience = typeof window === 'undefined' ? 'classic' : readUiExperience()

function applyMode(mode: ThemePreference, style: ThemeStyle, ui: UiExperience) {
  document.documentElement.dataset.theme = mode
  document.documentElement.dataset.themeStyle = style
  if (ui === 'v2') {
    document.documentElement.dataset.ui = 'v2'
  } else {
    delete document.documentElement.dataset.ui
  }
  const themeColor = STYLE_BY_ID[style].swatches[mode].canvas
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColor)
}

function applyEffectiveTheme() {
  if (forcedLightCount > 0) {
    applyMode('light', 'default', 'classic')
    return
  }
  applyMode(current, currentStyle, currentUi)
}

if (typeof document !== 'undefined') {
  applyEffectiveTheme()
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

export function setThemeStyle(style: ThemeStyle, options?: { syncRecommendedMode?: boolean }) {
  currentStyle = style
  try {
    window.localStorage.setItem(STORAGE_STYLE_KEY, style)
  } catch {
    // The choice still applies for this visit.
  }

  if (options?.syncRecommendedMode) {
    const recommended = STYLE_BY_ID[style].recommendedMode
    if (current !== recommended) {
      current = recommended
      try {
        window.localStorage.setItem(STORAGE_KEY, recommended)
      } catch {
        // Ignore storage failure
      }
      listeners.forEach((listener) => listener())
    }
  }

  applyEffectiveTheme()
  styleListeners.forEach((listener) => listener())
}

export function setUiExperience(experience: UiExperience) {
  currentUi = experience
  try {
    window.localStorage.setItem(STORAGE_UI_KEY, experience)
  } catch {
    // The choice still applies for this visit.
  }
  applyEffectiveTheme()
  uiListeners.forEach((listener) => listener())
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

function subscribeStyle(listener: () => void) {
  styleListeners.add(listener)
  const handleStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_STYLE_KEY) {
      currentStyle = readStyle()
      applyEffectiveTheme()
      listener()
    }
  }
  window.addEventListener('storage', handleStorage)
  return () => {
    styleListeners.delete(listener)
    window.removeEventListener('storage', handleStorage)
  }
}

function subscribeUi(listener: () => void) {
  uiListeners.add(listener)
  const handleStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_UI_KEY) {
      currentUi = readUiExperience()
      applyEffectiveTheme()
      listener()
    }
  }
  window.addEventListener('storage', handleStorage)
  return () => {
    uiListeners.delete(listener)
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

export function useThemeStyle(): ThemeStyle {
  return useSyncExternalStore(
    subscribeStyle,
    () => currentStyle,
    () => 'default',
  )
}

export function useUiExperience(): UiExperience {
  return useSyncExternalStore(
    subscribeUi,
    () => currentUi,
    () => 'classic',
  )
}

/**
 * Keeps public marketing and auth pages (including Radix portals on body) in
 * light Ztrack default mode regardless of the panel theme saved for dashboards.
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
