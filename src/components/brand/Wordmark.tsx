import ztrackBlueLogoUrl from '@/assets/ztrack-logo-blue.webp'
import ztrackWhiteLogoUrl from '@/assets/ztrack-logo.webp'
import { getAppName } from '@/lib/config/env'
import { cn } from '@/lib/utils/cn'

export interface BrandMarkProps {
  /** `inverse` uses the white emblem on dark panels; `default`/`neutral` use the plain blue emblem. */
  tone?: 'default' | 'inverse' | 'neutral'
  size?: 'default' | 'lg'
  className?: string
}

export interface WordmarkProps {
  /** `inverse` is for the deep brand panel; `default` for light surfaces. */
  tone?: 'default' | 'inverse'
  /** `lg` is for surfaces where the identity should read as slightly more prominent, e.g. a public header. Defaults to the size used everywhere else in the product. */
  size?: 'default' | 'lg'
  className?: string
}

/**
 * Plain, transparent Ztrack emblem with no background container or rounding.
 */
export function BrandMark({ tone = 'default', size = 'default', className }: BrandMarkProps) {
  const isLarge = size === 'lg'
  const src = tone === 'inverse' ? ztrackWhiteLogoUrl : ztrackBlueLogoUrl

  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      className={cn('shrink-0 object-contain', isLarge ? 'size-8' : 'size-7', className)}
    />
  )
}

/**
 * The product mark: the plain Ztrack emblem beside the product name.
 */
export function Wordmark({ tone = 'default', size = 'default', className }: WordmarkProps) {
  const isInverse = tone === 'inverse'
  const isLarge = size === 'lg'

  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <BrandMark tone={isInverse ? 'inverse' : 'default'} size={size} />
      <span
        className={cn(
          'font-semibold tracking-tight',
          isLarge ? 'text-base' : 'text-[0.9375rem]',
          isInverse ? 'text-ink-inverse' : 'text-ink',
        )}
      >
        {getAppName()}
      </span>
    </span>
  )
}
