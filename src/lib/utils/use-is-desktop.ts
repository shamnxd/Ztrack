import { useSyncExternalStore } from 'react'

const DESKTOP_MEDIA_QUERY = '(min-width: 1024px)'

function subscribe(callback: () => void) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {}
  }
  const query = window.matchMedia(DESKTOP_MEDIA_QUERY)
  query.addEventListener('change', callback)
  return () => query.removeEventListener('change', callback)
}

function getSnapshot() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true
  }
  return window.matchMedia(DESKTOP_MEDIA_QUERY).matches
}

function getServerSnapshot() {
  return true
}

/**
 * Tracks whether the viewport matches Tailwind's `lg` breakpoint (`>= 1024px`).
 *
 * Defaults to `true` in non-browser / JSDOM test environments lacking
 * `window.matchMedia` so desktop page tests render a single unambiguous tree
 * without duplicate form labels or buttons.
 */
export function useIsDesktop(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
