import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { IndianRupee } from 'lucide-react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { MetricTile } from '@/features/overview/components/MetricTile'
import {
  THEME_STYLES,
  setThemePreference,
  setThemeStyle,
  setUiExperience,
  useForceLightTheme,
} from '@/lib/theme/theme'

import { AppearanceSection } from './AppearanceSection'

function ForcedLightHarness() {
  useForceLightTheme()
  return <div>Public surface</div>
}

describe('AppearanceSection & theme state', () => {
  beforeEach(() => {
    window.localStorage.clear()
    setThemePreference('light')
    setThemeStyle('default')
    setUiExperience('classic')
  })

  afterEach(() => {
    cleanup()
    window.localStorage.clear()
    setThemePreference('light')
    setThemeStyle('default')
    setUiExperience('classic')
  })

  it('renders all four distinct themes and colour modes with Ztrack Default selected initially', () => {
    render(<AppearanceSection />)

    expect(screen.getByRole('radio', { name: /^Light$/i })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radio', { name: /^Dark$/i })).toHaveAttribute('aria-checked', 'false')

    expect(THEME_STYLES).toHaveLength(4)
    for (const theme of THEME_STYLES) {
      const card = screen.getByRole('radio', { name: new RegExp(`^${theme.name}$`, 'i') })
      expect(card).toHaveAttribute('aria-checked', theme.id === 'default' ? 'true' : 'false')
    }
    expect(
      screen.queryByRole('button', { name: /Reset to Ztrack Default/i }),
    ).not.toBeInTheDocument()
  })

  it('switches colour mode independently and persists the choice', async () => {
    const user = userEvent.setup()
    render(<AppearanceSection />)

    await user.click(screen.getByRole('radio', { name: /^Dark$/i }))

    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(window.localStorage.getItem('ztrack.theme')).toBe('dark')
    expect(screen.getByRole('radio', { name: /^Dark$/i })).toHaveAttribute('aria-checked', 'true')
  })

  it('switches between all four themes, syncs recommended mode (Volt Carbon -> dark), and resets', async () => {
    const user = userEvent.setup()
    render(<AppearanceSection />)

    await user.click(screen.getByRole('radio', { name: /^Chroma iOS$/i }))
    expect(document.documentElement.dataset.themeStyle).toBe('vivid')
    expect(document.documentElement.dataset.theme).toBe('light')

    await user.click(screen.getByRole('radio', { name: /^Volt Carbon$/i }))
    expect(document.documentElement.dataset.themeStyle).toBe('volt')
    expect(document.documentElement.dataset.theme).toBe('dark')

    await user.click(screen.getByRole('radio', { name: /^Mono Dispatch$/i }))
    expect(document.documentElement.dataset.themeStyle).toBe('mono')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(window.localStorage.getItem('ztrack.theme-style')).toBe('mono')

    const resetButton = screen.getByRole('button', { name: /Reset to Ztrack Default/i })
    await user.click(resetButton)

    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.documentElement.dataset.themeStyle).toBe('default')
    expect(window.localStorage.getItem('ztrack.theme')).toBe('light')
    expect(window.localStorage.getItem('ztrack.theme-style')).toBe('default')
  })

  it('locks public surfaces to Ztrack Default Light and restores saved dashboard theme on unmount', () => {
    setThemePreference('dark')
    setThemeStyle('volt')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.documentElement.dataset.themeStyle).toBe('volt')

    const { unmount } = render(<ForcedLightHarness />)
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.documentElement.dataset.themeStyle).toBe('default')

    unmount()
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.documentElement.dataset.themeStyle).toBe('volt')
  })

  it('adapts MetricTile icon badges and Volt hero styling per theme without altering Default', () => {
    setThemeStyle('default')
    const { container, rerender } = render(
      <MetricTile label="Revenue" value="₹10,000" icon={IndianRupee} iconColor="#16a34a" isHero />,
    )
    expect(container.querySelector('svg')).toBeNull()
    expect(container.firstElementChild?.className).toContain('bg-surface')

    setThemeStyle('vivid')
    rerender(
      <MetricTile label="Revenue" value="₹10,000" icon={IndianRupee} iconColor="#16a34a" isHero />,
    )
    expect(container.querySelector('svg')).not.toBeNull()
    expect(container.querySelector('span[style]')?.getAttribute('style')).toContain(
      'background-color: rgb(22, 163, 74)',
    )

    setThemeStyle('volt')
    rerender(
      <MetricTile label="Revenue" value="₹10,000" icon={IndianRupee} iconColor="#16a34a" isHero />,
    )
    expect(container.querySelector('svg')).not.toBeNull()
    expect(container.firstElementChild?.className).toContain('bg-brand-600')
    expect(container.firstElementChild?.className).toContain('text-ink-on-brand')

    setThemeStyle('mono')
    rerender(
      <MetricTile label="Revenue" value="₹10,000" icon={IndianRupee} iconColor="#16a34a" isHero />,
    )
    expect(container.querySelector('svg')).not.toBeNull()
    expect(container.firstElementChild?.className).toContain('bg-surface')
  })

  it('defaults to Classic UI and toggles Mobile v2 UI with reset and forced-light restore', async () => {
    const user = userEvent.setup()
    render(<AppearanceSection />)

    const classicRadio = screen.getByRole('radio', { name: /^Classic UI$/i })
    const v2Radio = screen.getByRole('radio', { name: /^Mobile v2 UI$/i })

    expect(classicRadio).toHaveAttribute('aria-checked', 'true')
    expect(v2Radio).toHaveAttribute('aria-checked', 'false')
    expect(document.documentElement.dataset.ui).toBeUndefined()

    await user.click(v2Radio)

    expect(v2Radio).toHaveAttribute('aria-checked', 'true')
    expect(document.documentElement.dataset.ui).toBe('v2')
    expect(window.localStorage.getItem('ztrack.ui')).toBe('v2')

    const { unmount } = render(<ForcedLightHarness />)
    expect(document.documentElement.dataset.ui).toBeUndefined()

    unmount()
    expect(document.documentElement.dataset.ui).toBe('v2')

    await user.click(screen.getByRole('button', { name: /Reset to Ztrack Default/i }))

    expect(classicRadio).toHaveAttribute('aria-checked', 'true')
    expect(document.documentElement.dataset.ui).toBeUndefined()
    expect(window.localStorage.getItem('ztrack.ui')).toBe('classic')
  })
})
