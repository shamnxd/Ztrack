import { AlertOctagon } from 'lucide-react'

import { useAppTranslation } from '@/lib/i18n/i18n'
import { toAppError } from '@/lib/supabase/errors'

import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'

export interface ErrorStateProps {
  error: unknown
  onRetry?: () => void
  title?: string
  className?: string
}

/**
 * In-place failure for a panel or a page section.
 *
 * The message comes from the shared error mapper, so a permission failure reads
 * as a permission failure rather than as a Postgres policy violation.
 */
export function ErrorState({ error, onRetry, title, className }: ErrorStateProps) {
  const { t } = useAppTranslation()
  const appError = toAppError(error)

  return (
    <EmptyState
      className={className}
      icon={AlertOctagon}
      title={title ?? t('common.loadFailed')}
      description={appError.message}
      action={
        onRetry && appError.kind !== 'notFound' ? (
          <Button variant="secondary" size="sm" onClick={onRetry}>
            {t('common.tryAgain')}
          </Button>
        ) : undefined
      }
    />
  )
}
