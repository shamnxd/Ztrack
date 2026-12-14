import type { ReactNode } from 'react'

import { paths } from '@/app/routes/paths'
import { prefetchRoute } from '@/app/routes/prefetch'
import { ButtonLink, type ButtonSize, type ButtonVariant } from '@/components/ui'
import { useAuth } from '@/features/auth/auth-context'
import { useAppTranslation } from '@/lib/i18n/i18n'

export interface PrimaryCtaProps {
  variant?: ButtonVariant
  size?: ButtonSize
  className?: string
  trailingIcon?: ReactNode
  onClick?: () => void
}

/**
 * "Start your agency" everywhere on the public site — except for the one
 * session that should never reach this page: if an authenticated user somehow
 * lands here (routing does not allow it today, but this keeps the promise
 * true if that ever changes), it opens the dashboard instead of running
 * sign-up a second time and provisioning a second agency.
 */
export function PrimaryCta({
  variant = 'primary',
  size = 'lg',
  className,
  trailingIcon,
  onClick,
}: PrimaryCtaProps) {
  const { t } = useAppTranslation()
  const { status } = useAuth()
  const isAuthenticated = status === 'authenticated'

  const targetPath = isAuthenticated ? paths.overview : paths.signUp

  return (
    <ButtonLink
      to={targetPath}
      variant={variant}
      size={size}
      className={className}
      trailingIcon={trailingIcon}
      onMouseEnter={() => prefetchRoute(targetPath)}
      onTouchStart={() => prefetchRoute(targetPath)}
      onFocus={() => prefetchRoute(targetPath)}
      onClick={onClick}
    >
      {isAuthenticated ? t('marketing.cta.openDashboard') : t('marketing.cta.startAgency')}
    </ButtonLink>
  )
}
