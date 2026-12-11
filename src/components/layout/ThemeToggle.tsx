import { Moon, Sun } from 'lucide-react'

import { useAppTranslation } from '@/lib/i18n/i18n'
import { type ThemePreference, setThemePreference, useThemePreference } from '@/lib/theme/theme'
import { cn } from '@/lib/utils/cn'

const OPTIONS: Record<ThemePreference, { label: string; icon: typeof Sun }> = {
  light: { label: 'Light', icon: Sun },
  dark: { label: 'Dark', icon: Moon },
}

export interface ThemeToggleProps {
  /** Compact icon-only button for tight spaces; `header` renders a single labeled pill button. */
  isCompact?: boolean
  variant?: 'header' | 'icon'
  className?: string
}

/**
 * Single 2-state toggle switching cleanly between `Light` and `Dark` in headers.
 */
export function ThemeToggle({
  isCompact = false,
  variant = 'header',
  className,
}: ThemeToggleProps) {
  const { t } = useAppTranslation()
  const preference = useThemePreference()
  const next: ThemePreference = preference === 'dark' ? 'light' : 'dark'
  const active = OPTIONS[preference]
  const nextOption = OPTIONS[next]
  const activeLabel = preference === 'dark' ? t('common.themeDark') : t('common.themeLight')
  const nextLabel = next === 'dark' ? t('common.themeDark') : t('common.themeLight')

  const compact = isCompact || variant === 'icon'

  return (
    <button
      type="button"
      onClick={() => setThemePreference(next)}
      aria-pressed={preference === 'dark'}
      className={cn(
        'text-ink-muted hover:bg-surface-inset hover:text-ink inline-flex shrink-0 items-center justify-center rounded-md transition-colors outline-none',
        'focus-visible:ring-brand-500 focus-visible:ring-2',
        compact
          ? 'size-8'
          : 'border-line bg-surface h-8 gap-1.5 border px-2.5 text-[0.75rem] font-medium',
        className,
      )}
      aria-label={t('common.themeLabel', { active: activeLabel, next: nextLabel })}
      title={t('common.themeLabel', { active: activeLabel, next: nextLabel })}
    >
      <active.icon className="size-3.5 shrink-0" aria-hidden="true" />
      {!compact ? <span className="hidden sm:inline">{activeLabel}</span> : null}
      <span className="sr-only">{nextOption.label}</span>
    </button>
  )
}
