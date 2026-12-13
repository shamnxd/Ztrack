import { render, screen } from '@testing-library/react'
import {
  DollarSign,
  Euro,
  IndianRupee,
  JapaneseYen,
  PoundSterling,
  RussianRuble,
  SwissFranc,
} from 'lucide-react'
import { describe, expect, it } from 'vitest'

import { OutstandingCell } from '@/features/customers/components/CustomerTable'
import { NotificationIcon } from '@/features/notifications/components/NotificationIcon'

import { CurrencyIcon } from './CurrencyIcon'
import { getCurrencyIconComponent, resolveCurrencyLucideIcon } from './currency-icon'

describe('resolveCurrencyLucideIcon', () => {
  it('maps major currencies to dedicated Lucide vector icons', () => {
    expect(resolveCurrencyLucideIcon('INR')).toBe(IndianRupee)
    expect(resolveCurrencyLucideIcon('USD')).toBe(DollarSign)
    expect(resolveCurrencyLucideIcon('EUR')).toBe(Euro)
    expect(resolveCurrencyLucideIcon('GBP')).toBe(PoundSterling)
    expect(resolveCurrencyLucideIcon('JPY')).toBe(JapaneseYen)
    expect(resolveCurrencyLucideIcon('CNY')).toBe(JapaneseYen)
    expect(resolveCurrencyLucideIcon('CHF')).toBe(SwissFranc)
    expect(resolveCurrencyLucideIcon('RUB')).toBe(RussianRuble)
    expect(resolveCurrencyLucideIcon('inr')).toBe(IndianRupee)
  })

  it('returns null for regional currencies without a dedicated Lucide icon', () => {
    expect(resolveCurrencyLucideIcon('OMR')).toBeNull()
    expect(resolveCurrencyLucideIcon('AED')).toBeNull()
    expect(resolveCurrencyLucideIcon('SAR')).toBeNull()
  })
})

describe('CurrencyIcon & getCurrencyIconComponent', () => {
  it('renders the localized symbol for OMR and AED dynamically', () => {
    const { rerender, container } = render(<CurrencyIcon currency="OMR" locale="en" />)
    expect(container.textContent).toBe('OMR')

    rerender(<CurrencyIcon currency="OMR" locale="ar" />)
    expect(container.textContent).toBe('ر.ع.')

    rerender(<CurrencyIcon currency="AED" locale="ar" />)
    expect(container.textContent).toBe('د.إ.')
  })

  it('builds a MetricTile-compatible icon component for any currency', () => {
    const OmrIcon = getCurrencyIconComponent('OMR', 'en')
    const { container } = render(<OmrIcon className="size-3.5" />)
    expect(container.textContent).toBe('OMR')

    const UsdIcon = getCurrencyIconComponent('USD', 'en')
    expect(UsdIcon).toBe(DollarSign)
  })
})

describe('NotificationIcon dynamic currency rendering', () => {
  it('uses the notification currency instead of a hardcoded dollar icon', () => {
    const { container, rerender } = render(
      <NotificationIcon
        kind="rental_balance_outstanding"
        severity="attention"
        currency="OMR"
        locale="en"
      />,
    )
    expect(container.textContent).toContain('OMR')

    rerender(
      <NotificationIcon
        kind="rental_balance_outstanding"
        severity="attention"
        currency="OMR"
        locale="ar"
      />,
    )
    expect(container.textContent).toContain('ر.ع.')

    rerender(
      <NotificationIcon
        kind="rental_balance_outstanding"
        severity="attention"
        currency="INR"
        locale="en"
      />,
    )
    expect(container.querySelector('svg')).not.toBeNull()
    expect(container.textContent).toBe('')
  })
})

describe('OutstandingCell fallback currency', () => {
  it('uses defaultCurrency rather than hardcoded USD when outstanding_currency is null', () => {
    render(
      <OutstandingCell
        customer={{
          outstanding_currency_count: 1,
          outstanding_minor: 15_000,
          outstanding_currency: null,
        }}
        locale="en"
        defaultCurrency="OMR"
      />,
    )
    expect(screen.getByText(/OMR/)).toHaveTextContent('15.000')
  })
})
