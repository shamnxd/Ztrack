import { type ComponentType, type LazyExoticComponent, lazy } from 'react'

const LAZY_RELOAD_KEY = 'ztrack.lazy-reload-attempted'

function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /dynamically imported module|loading chunk|failed to fetch|importing a module script failed/i.test(
    message,
  )
}

/**
 * Wraps React.lazy so a stale chunk 404 after a deployment triggers a single
 * page reload rather than stranding the user on an error screen.
 */
export function lazyWithRetry(
  importer: () => Promise<{ default: ComponentType<Record<string, never>> }>,
): LazyExoticComponent<ComponentType<Record<string, never>>> {
  return lazy(async () => {
    try {
      const loaded = await importer()
      try {
        window.sessionStorage.removeItem(LAZY_RELOAD_KEY)
      } catch {
        // Ignore storage errors.
      }
      return loaded
    } catch (error) {
      if (isChunkLoadError(error) && typeof window !== 'undefined') {
        let alreadyReloaded = false
        try {
          alreadyReloaded = window.sessionStorage.getItem(LAZY_RELOAD_KEY) === '1'
          if (!alreadyReloaded) window.sessionStorage.setItem(LAZY_RELOAD_KEY, '1')
        } catch {
          // Proceed with reload attempt if sessionStorage is unavailable.
        }
        if (!alreadyReloaded) {
          window.location.reload()
          return new Promise<never>(() => {})
        }
      }
      throw error
    }
  })
}
