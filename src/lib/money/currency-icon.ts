import {
  DollarSign,
  Euro,
  IndianRupee,
  JapaneseYen,
  type LucideIcon,
  PoundSterling,
  RussianRuble,
  SwissFranc,
} from 'lucide-react'
import { type ComponentType, createElement } from 'react'

import { CurrencyIcon } from './CurrencyIcon'
import { DOLLAR_CURRENCIES } from './currency-icon-meta'

/**
 * Resolves a Lucide vector glyph when one matches the currency directly, or
 * returns `null` so callers fall back to rendering the localized currency symbol.
 */
export function resolveCurrencyLucideIcon(currency: string): LucideIcon | null {
  const code = currency.trim().toUpperCase()
  if (code === 'INR') return IndianRupee
  if (code === 'EUR') return Euro
  if (code === 'GBP') return PoundSterling
  if (code === 'JPY' || code === 'CNY') return JapaneseYen
  if (code === 'CHF') return SwissFranc
  if (code === 'RUB') return RussianRuble
  if (DOLLAR_CURRENCIES.has(code)) return DollarSign
  return null
}

/**
 * Returns an icon component compatible with `MetricTile` / `SegmentedKpiStrip`
 * for the active currency and locale.
 */
export function getCurrencyIconComponent(
  currency: string,
  locale = 'en',
): ComponentType<{ className?: string; strokeWidth?: number }> {
  const LucideGlyph = resolveCurrencyLucideIcon(currency)
  if (LucideGlyph) return LucideGlyph

  return function DynamicCurrencyIcon(props: { className?: string; strokeWidth?: number }) {
    return createElement(CurrencyIcon, {
      currency,
      locale,
      ...props,
    })
  }
}
