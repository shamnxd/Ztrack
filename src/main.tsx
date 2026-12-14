import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import '@fontsource-variable/inter'

import { App } from './App'
import { ensureFontForLocale, getActiveI18nLanguage } from './lib/i18n/i18n'
import { registerServiceWorker } from './lib/pwa/pwa'
import './styles/index.css'

// Preload Arabic or Devanagari web fonts only if the active/detected locale needs them.
if (typeof document !== 'undefined') {
  const initialLang = document.documentElement.lang || getActiveI18nLanguage()
  void ensureFontForLocale(initialLang)
}

const PRELOAD_RELOAD_KEY = 'ztrack.preload-reload-attempted'

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault()
  try {
    if (window.sessionStorage.getItem(PRELOAD_RELOAD_KEY) === '1') return
    window.sessionStorage.setItem(PRELOAD_RELOAD_KEY, '1')
  } catch {
    // Storage may be unavailable in private/restricted modes.
  }
  window.location.reload()
})

const container = document.getElementById('root')
if (!container) {
  throw new Error('Missing #root element in index.html.')
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

registerServiceWorker()

window.setTimeout(() => {
  try {
    window.sessionStorage.removeItem(PRELOAD_RELOAD_KEY)
  } catch {
    // Ignore storage errors.
  }
}, 10_000)
