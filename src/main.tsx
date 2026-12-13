import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import '@fontsource-variable/inter'
import '@fontsource-variable/noto-sans-arabic'
import '@fontsource/noto-sans-devanagari/400.css'
import '@fontsource/noto-sans-devanagari/500.css'
import '@fontsource/noto-sans-devanagari/700.css'

import { App } from './App'
import './lib/i18n/i18n'
import { registerServiceWorker } from './lib/pwa/pwa'
import './styles/index.css'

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
