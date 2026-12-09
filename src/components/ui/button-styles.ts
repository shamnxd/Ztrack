import { cn } from '@/lib/utils/cn'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'link'
export type ButtonSize = 'sm' | 'md' | 'lg'

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-brand-700 text-ink-on-brand border border-transparent hover:bg-brand-700/90 active:bg-brand-700/80 shadow-raised',
  secondary:
    'bg-surface text-ink border border-line-strong hover:bg-surface-muted active:bg-surface-inset shadow-raised',
  ghost:
    'bg-transparent text-ink-muted border border-transparent hover:bg-surface-inset hover:text-ink',
  danger:
    'bg-critical-600 text-ink-inverse border border-transparent hover:bg-critical-600/90 active:bg-critical-600/80 shadow-raised',
  link: 'bg-transparent text-brand-700 border border-transparent hover:text-brand-500 underline underline-offset-4 decoration-brand-200 hover:decoration-brand-400',
}

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-11 px-3 text-[0.8125rem] gap-1.5 rounded-md sm:min-h-0 sm:h-8',
  md: 'min-h-11 px-3.5 text-sm gap-2 rounded-md sm:min-h-0 sm:h-9',
  lg: 'min-h-11 px-4 text-sm gap-2 rounded-md sm:min-h-0 sm:h-10',
}

/**
 * The visual recipe, shared with ButtonLink.
 *
 * A control that navigates must be an <a>, and a control that acts must be a
 * <button> — so the appearance is factored out rather than making Button
 * masquerade as a link.
 */
export function buttonStyles(
  variant: ButtonVariant = 'secondary',
  size: ButtonSize = 'md',
  fullWidth = false,
): string {
  return cn(
    'relative inline-flex items-center justify-center font-medium whitespace-nowrap',
    'transition-colors duration-150',
    'disabled:pointer-events-none disabled:opacity-50',
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    fullWidth && 'w-full',
  )
}
