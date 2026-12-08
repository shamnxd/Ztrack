import { useSyncExternalStore } from 'react'

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

export interface PwaState {
  readonly isStandalone: boolean
  readonly canInstall: boolean
  readonly isIosInstallHint: boolean
  readonly updateReady: boolean
}

let deferredPrompt: BeforeInstallPromptEvent | null = null
let waitingWorker: ServiceWorker | null = null
let updateDismissed = false
let listenersInitialized = false
let reloading = false

const listeners = new Set<() => void>()

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false
  const nav = window.navigator as Navigator & { standalone?: boolean }
  if (nav.standalone === true) return true
  return window.matchMedia?.('(display-mode: standalone)').matches ?? false
}

function detectIosSafariNonStandalone(isStandalone: boolean): boolean {
  if (isStandalone || typeof window === 'undefined') return false
  const ua = window.navigator.userAgent ?? ''
  const isIosDevice = /iPhone|iPad|iPod/i.test(ua)
  const isSafariEngine = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua)
  return isIosDevice && isSafariEngine
}

function computeSnapshot(): PwaState {
  const isStandalone = detectStandalone()
  return {
    isStandalone,
    canInstall: !isStandalone && deferredPrompt !== null,
    isIosInstallHint: detectIosSafariNonStandalone(isStandalone),
    updateReady: waitingWorker !== null && !updateDismissed,
  }
}

let snapshot: PwaState = computeSnapshot()

function emit(): void {
  snapshot = computeSnapshot()
  for (const listener of listeners) listener()
}

function initWindowListeners(): void {
  if (listenersInitialized || typeof window === 'undefined') return
  listenersInitialized = true

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    deferredPrompt = event as BeforeInstallPromptEvent
    emit()
  })

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    emit()
  })

  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(display-mode: standalone)')
    mq.addEventListener?.('change', () => emit())
  }
}

function subscribe(listener: () => void): () => void {
  initWindowListeners()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): PwaState {
  return snapshot
}

const SERVER_SNAPSHOT: PwaState = {
  isStandalone: false,
  canInstall: false,
  isIosInstallHint: false,
  updateReady: false,
}

export function usePwaStatus(): PwaState {
  return useSyncExternalStore(subscribe, getSnapshot, () => SERVER_SNAPSHOT)
}

export async function promptPwaInstall(): Promise<boolean> {
  if (!deferredPrompt) return false
  const promptEvent = deferredPrompt
  deferredPrompt = null
  emit()
  try {
    await promptEvent.prompt()
    const result = await promptEvent.userChoice
    return result.outcome === 'accepted'
  } catch {
    return false
  }
}

export function dismissPwaUpdate(): void {
  updateDismissed = true
  emit()
}

export function applyPwaUpdate(): void {
  if (!waitingWorker) return
  waitingWorker.postMessage({ type: 'SKIP_WAITING' })
}

function attachRegistrationListeners(registration: ServiceWorkerRegistration): void {
  if (registration.waiting) {
    waitingWorker = registration.waiting
    updateDismissed = false
    emit()
  }

  registration.addEventListener('updatefound', () => {
    const installing = registration.installing
    if (!installing) return
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed' && navigator.serviceWorker.controller) {
        waitingWorker = registration.waiting ?? installing
        updateDismissed = false
        emit()
      }
    })
  })
}

/**
 * Registers the PWA service worker in production builds and wires safe
 * update-ready detection without disrupting in-flight requests.
 */
export function registerServiceWorker(): void {
  if (typeof window === 'undefined' || !import.meta.env.PROD || !('serviceWorker' in navigator)) {
    return
  }

  initWindowListeners()

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return
    reloading = true
    window.location.reload()
  })

  window.addEventListener('load', () => {
    void navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((registration) => {
        attachRegistrationListeners(registration)
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            void registration.update().catch(() => {})
          }
        })
      })
      .catch(() => {
        // Service worker unavailable (e.g., private mode or strict policy).
      })
  })
}
