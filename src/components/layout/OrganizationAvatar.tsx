import { BrandMark } from '@/components/brand/Wordmark'
import { useOrganizationLogo } from '@/features/workspace/useOrganizationLogo'
import { useThemePreference } from '@/lib/theme/theme'
import { cn } from '@/lib/utils/cn'
import type { Organization } from '@/types/database'

export interface OrganizationAvatarProps {
  organization: Organization
  size?: 'sm' | 'md'
  className?: string
}

/**
 * The agency's mark. Shows the uploaded agency logo when configured, and falls
 * back to our default product emblem until the agency uploads its own.
 */
export function OrganizationAvatar({
  organization,
  size = 'md',
  className,
}: OrganizationAvatarProps) {
  const { data: logoUrl } = useOrganizationLogo(organization.id, organization.logo_path)
  const mode = useThemePreference()

  const dimensions = size === 'md' ? 'size-8' : 'size-6'

  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt=""
        className={cn('border-line shrink-0 rounded-md border object-cover', dimensions, className)}
      />
    )
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        'border-line bg-surface flex shrink-0 items-center justify-center rounded-md border',
        size === 'md' ? 'p-1' : 'p-0.5',
        dimensions,
        className,
      )}
    >
      <BrandMark tone={mode === 'dark' ? 'inverse' : 'default'} className="size-full" />
    </span>
  )
}
