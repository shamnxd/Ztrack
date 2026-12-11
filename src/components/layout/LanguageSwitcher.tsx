import { Check, Globe } from 'lucide-react'

import { useAppTranslation } from '@/lib/i18n/i18n'
import {
  getAutoDetectedRegionalLocale,
  setLocalePreference,
  useEffectiveLocale,
  useLocalePreference,
} from '@/lib/i18n/locale-preference'
import { SUPPORTED_LOCALES, getLocaleOption } from '@/lib/i18n/regions'
import { cn } from '@/lib/utils/cn'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/DropdownMenu'

export interface LanguageSwitcherProps {
  readonly variant?: 'header' | 'icon'
  readonly align?: 'start' | 'end'
  readonly side?: 'top' | 'bottom'
  readonly className?: string
}

/**
 * Header & toolbar language picker. Selecting Arabic (`ar`) updates UI copy,
 * Intl formatting, and sets `<html dir="rtl">` across the entire application.
 */
export function LanguageSwitcher({
  variant = 'header',
  align = 'end',
  side = 'bottom',
  className,
}: LanguageSwitcherProps) {
  const { t } = useAppTranslation()
  const preference = useLocalePreference()
  const effectiveLocale = useEffectiveLocale()
  const activeOption = getLocaleOption(effectiveLocale)
  const regionLocale = getLocaleOption(getAutoDetectedRegionalLocale())
  const isIconOnly = variant === 'icon'

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        type="button"
        className={cn(
          'text-ink-muted hover:bg-surface-inset hover:text-ink inline-flex shrink-0 items-center justify-center rounded-md transition-colors outline-none',
          'focus-visible:ring-brand-500 focus-visible:ring-2',
          isIconOnly
            ? 'size-8'
            : 'border-line bg-surface h-8 gap-1.5 border px-2.5 text-[0.75rem] font-medium',
          className,
        )}
        aria-label={`${t('common.language')}: ${activeOption.label}`}
        title={`${t('common.language')}: ${activeOption.label}`}
      >
        <Globe className="size-3.5 shrink-0" aria-hidden="true" />
        {!isIconOnly ? <span className="uppercase">{activeOption.value}</span> : null}
      </DropdownMenuTrigger>

      <DropdownMenuContent align={align} side={side} className="w-56">
        <DropdownMenuLabel className="eyebrow">{t('common.chooseLanguage')}</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => void setLocalePreference('auto')}>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-medium">{t('common.languageAuto')}</span>
            <span className="text-ink-subtle truncate text-[0.6875rem]">
              {t('common.regionDetected', { language: regionLocale.label })}
            </span>
          </span>
          {preference === 'auto' ? (
            <Check className="text-brand-600 size-4 shrink-0" aria-hidden="true" />
          ) : null}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {SUPPORTED_LOCALES.map((option) => {
          const isSelected = preference !== 'auto' && effectiveLocale === option.value
          return (
            <DropdownMenuItem
              key={option.value}
              onSelect={() => void setLocalePreference(option.value)}
            >
              <span className="text-ink-subtle w-6 shrink-0 text-[0.6875rem] font-semibold uppercase">
                {option.value}
              </span>
              <span className="min-w-0 flex-1 truncate">{option.label}</span>
              {isSelected ? (
                <Check className="text-brand-600 size-4 shrink-0" aria-hidden="true" />
              ) : null}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
