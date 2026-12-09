import { Smartphone, X } from 'lucide-react'
import { useState } from 'react'

import { usePwaStatus } from '@/lib/pwa/pwa'

const DISMISS_KEY = 'ztrack.ios.installTipDismissed'

function readDismissed(): boolean {
  try {
    return window.localStorage.getItem(DISMISS_KEY) === 'true'
  } catch {
    return false
  }
}

/**
 * Shown only on non-standalone iPhone/iPad Safari so staff adding the app to
 * their Home Screen know to switch ON "Open as Web App" for full-screen mode.
 */
export function IosInstallBanner() {
  const { isIosInstallHint } = usePwaStatus()
  const [dismissed, setDismissed] = useState(readDismissed)

  if (!isIosInstallHint || dismissed) return null

  const dismiss = () => {
    setDismissed(true)
    try {
      window.localStorage.setItem(DISMISS_KEY, 'true')
    } catch {
      // Preference not persisted.
    }
  }

  return (
    <div
      role="region"
      aria-label="Install Ztrack as web app"
      className="border-brand-200 bg-brand-50 text-ink mb-4 flex items-center gap-3 rounded-lg border px-3.5 py-2.5 text-xs sm:px-4"
    >
      <Smartphone className="text-brand-700 size-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 leading-5">
        <strong>Open full screen:</strong> tap Safari&rsquo;s <strong>Share</strong> icon →{' '}
        <strong>Add to Home Screen</strong>, and make sure <strong>Open as Web App</strong> is
        switched <strong>ON</strong>.
      </p>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss iPhone install tip"
        className="text-ink-muted hover:bg-brand-100 hover:text-ink flex size-11 shrink-0 items-center justify-center rounded-md transition-colors sm:size-8"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  )
}
