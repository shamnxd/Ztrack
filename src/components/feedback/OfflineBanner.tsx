import { onlineManager } from '@tanstack/react-query'
import { WifiOff } from 'lucide-react'
import { useSyncExternalStore } from 'react'

import { useAppTranslation } from '@/lib/i18n/i18n'

function subscribeOnline(onStoreChange: () => void): () => void {
  return onlineManager.subscribe(() => {
    onStoreChange()
  })
}

function getOnlineSnapshot(): boolean {
  return onlineManager.isOnline()
}

/**
 * Announces when the browser loses network connectivity so failed saves or
 * stale reads are never mistaken for empty data.
 */
export function OfflineBanner() {
  const { t } = useAppTranslation()
  const isOnline = useSyncExternalStore(subscribeOnline, getOnlineSnapshot, () => true)

  if (isOnline) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="bg-caution-50 border-caution-200 text-caution-700 flex items-center justify-center gap-2 border-b px-4 py-2 text-[0.8125rem] font-medium"
    >
      <WifiOff className="size-4 shrink-0" aria-hidden="true" />
      <span>{t('common.offlineMessage')}</span>
    </div>
  )
}
