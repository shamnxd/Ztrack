import { RefreshCw, X } from 'lucide-react'

import { Button } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { applyPwaUpdate, dismissPwaUpdate, usePwaStatus } from '@/lib/pwa/pwa'

/**
 * Offers an explicit one-click reload when a newer service worker version is
 * ready, instead of yanking active chunks from under an open session.
 */
export function PwaUpdateBanner() {
  const { t } = useAppTranslation()
  const { updateReady } = usePwaStatus()

  if (!updateReady) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="bg-brand-50 border-brand-200 text-brand-900 flex flex-wrap items-center justify-center gap-3 border-b px-4 py-2 text-[0.8125rem]"
    >
      <span className="font-medium">{t('common.updateAvailable')}</span>
      <div className="flex items-center gap-1.5">
        <Button
          size="sm"
          variant="primary"
          leadingIcon={<RefreshCw />}
          onClick={() => applyPwaUpdate()}
        >
          {t('common.reloadNow')}
        </Button>
        <button
          type="button"
          onClick={() => dismissPwaUpdate()}
          aria-label="Dismiss update notification"
          className="text-brand-700 hover:bg-brand-100 rounded-md p-1 transition-colors"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
