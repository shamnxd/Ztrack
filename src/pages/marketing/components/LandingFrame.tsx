import type { ReactNode } from 'react'

import { cn } from '@/lib/utils/cn'

export interface LandingRailProps {
  children: ReactNode
  className?: string
  /** Places centered corner squares along the bottom dashed border seam. */
  showBottomNodes?: boolean
  /** Stretches the outer rail wrappers so `className` can vertically center content inside a full-height flex container. */
  fillHeight?: boolean
  /** Removes outer horizontal gutter padding and side borders on `< md` viewports so headers span edge-to-edge on mobile. */
  flushOnMobile?: boolean
  /** Overrides which breakpoint ends the flush edge-to-edge mobile treatment (`'sm'` leaves `>= 640px` tablets unchanged). */
  flushBelow?: 'sm' | 'md'
}

/**
 * Shared architectural dashed-grid rail aligning the header, hero, story
 * sections, and footer along one continuous column.
 */
export function LandingRail({
  children,
  className,
  showBottomNodes = false,
  fillHeight = false,
  flushOnMobile = false,
  flushBelow,
}: LandingRailProps) {
  const effectiveFlush = flushBelow ?? (flushOnMobile ? 'md' : undefined)

  return (
    <div className={cn('w-full overflow-x-clip', fillHeight && 'flex flex-1 flex-col')}>
      <div
        className={cn(
          'mx-auto w-full max-w-[1536px] md:px-10 lg:px-14 xl:px-16',
          effectiveFlush === 'sm' ? 'px-0 sm:px-4' : effectiveFlush === 'md' ? 'px-0' : 'px-4',
          fillHeight && 'flex flex-1 flex-col',
        )}
      >
        <div
          className={cn(
            'border-line-strong relative w-full border-dashed',
            effectiveFlush === 'sm'
              ? 'border-x-0 sm:border-x'
              : effectiveFlush === 'md'
                ? 'border-x-0 md:border-x'
                : 'border-x',
            fillHeight && 'flex-1',
            className,
          )}
        >
          {children}
          {showBottomNodes ? (
            <>
              <span
                aria-hidden="true"
                className={cn(
                  'bg-surface border-line-strong rounded-xs absolute -bottom-1.5 -left-1.5 z-30 size-3 translate-y-[1.5px] border',
                  flushOnMobile && 'hidden md:block',
                )}
              />
              <span
                aria-hidden="true"
                className={cn(
                  'bg-surface border-line-strong rounded-xs absolute -right-1.5 -bottom-1.5 z-30 size-3 translate-y-[1.5px] border',
                  flushOnMobile && 'hidden md:block',
                )}
              />
            </>
          ) : null}
        </div>
      </div>
    </div>
  )
}
