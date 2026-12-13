import {
  DollarSign,
  Euro,
  IndianRupee,
  JapaneseYen,
  PoundSterling,
  RussianRuble,
  SwissFranc,
} from 'lucide-react'

import { cn } from '@/lib/utils/cn'

import { DOLLAR_CURRENCIES, symbolSizeClass } from './currency-icon-meta'
import { getCurrencySymbol } from './money'

export interface CurrencyIconProps {
  readonly currency: string
  readonly locale?: string
  readonly className?: string
  readonly strokeWidth?: number
}

/**
 * Renders the icon or typographic symbol corresponding to an ISO 4217 currency
 * code (`INR` -> ₹, `USD` -> $, `EUR` -> €, `GBP` -> £, `OMR` -> OMR / ر.ع., etc.).
 */
export function CurrencyIcon({
  currency,
  locale = 'en',
  className,
  strokeWidth,
}: CurrencyIconProps) {
  const code = currency.trim().toUpperCase()
  const strokeProps = strokeWidth !== undefined ? { strokeWidth } : {}

  switch (code) {
    case 'INR':
      return <IndianRupee className={className} {...strokeProps} aria-hidden="true" />
    case 'EUR':
      return <Euro className={className} {...strokeProps} aria-hidden="true" />
    case 'GBP':
      return <PoundSterling className={className} {...strokeProps} aria-hidden="true" />
    case 'JPY':
    case 'CNY':
      return <JapaneseYen className={className} {...strokeProps} aria-hidden="true" />
    case 'CHF':
      return <SwissFranc className={className} {...strokeProps} aria-hidden="true" />
    case 'RUB':
      return <RussianRuble className={className} {...strokeProps} aria-hidden="true" />
    default:
      if (DOLLAR_CURRENCIES.has(code)) {
        return <DollarSign className={className} {...strokeProps} aria-hidden="true" />
      }
      break
  }

  const symbol = getCurrencySymbol(code, locale)
  return (
    <span
      aria-hidden="true"
      dir="ltr"
      className={cn(
        'inline-flex shrink-0 items-center justify-center leading-none font-bold whitespace-nowrap select-none',
        className,
        symbolSizeClass(symbol),
      )}
    >
      {symbol}
    </span>
  )
}
