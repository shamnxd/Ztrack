import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { CarFront, ShieldAlert, Users, Wallet } from 'lucide-react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { setThemeStyle } from '@/lib/theme/theme'

import { SegmentedKpiStrip } from './SegmentedKpiStrip'

describe('SegmentedKpiStrip', () => {
  afterEach(() => {
    cleanup()
    setThemeStyle('default')
  })

  it('renders static figures alongside interactive filter buttons', () => {
    const onFilter = vi.fn()
    render(
      <SegmentedKpiStrip
        items={[
          { key: 'total', label: 'Customers', value: 18, icon: Users, tone: 'brand' },
          {
            key: 'active',
            label: 'On active rental',
            value: 5,
            icon: CarFront,
            tone: 'info',
            active: true,
            onClick: onFilter,
          },
          {
            key: 'owed',
            label: 'With balance due',
            value: 2,
            icon: Wallet,
            tone: 'caution',
            active: false,
            onClick: onFilter,
          },
          {
            key: 'expired',
            label: 'Expired licence',
            value: 1,
            icon: ShieldAlert,
            tone: 'critical',
          },
        ]}
      />,
    )

    expect(screen.queryByRole('button', { name: /Customers/ })).not.toBeInTheDocument()
    expect(screen.getByText('18')).toBeInTheDocument()

    const activeBtn = screen.getByRole('button', { name: /On active rental/ })
    expect(activeBtn).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(activeBtn)
    expect(onFilter).toHaveBeenCalledTimes(1)
  })

  it('keeps labels visible during loading', () => {
    render(
      <SegmentedKpiStrip
        isLoading
        items={[
          { label: 'Vehicles', value: 12, icon: CarFront },
          { label: 'Available', value: 5, icon: Users },
        ]}
      />,
    )

    expect(screen.getByText('Vehicles')).toBeInTheDocument()
    expect(screen.getByText('Available')).toBeInTheDocument()
    expect(screen.queryByText('12')).not.toBeInTheDocument()
  })

  it('adapts icon and active styling across all four themes', () => {
    const items = [
      {
        key: 'a',
        label: 'Active',
        value: 4,
        icon: CarFront,
        tone: 'brand' as const,
        active: true,
        onClick: vi.fn(),
      },
    ]

    setThemeStyle('vivid')
    const { rerender, container } = render(<SegmentedKpiStrip items={items} />)
    expect(container.querySelector('.rounded-lg.text-white')).toBeInTheDocument()

    setThemeStyle('volt')
    rerender(<SegmentedKpiStrip items={items} />)
    expect(screen.getByRole('button')).toHaveClass('bg-brand-600')

    setThemeStyle('mono')
    rerender(<SegmentedKpiStrip items={items} />)
    expect(container.firstChild).toHaveClass('border-line-strong')
  })
})
