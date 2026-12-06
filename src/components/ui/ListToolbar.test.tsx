import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ListToolbar } from './ListToolbar'

describe('ListToolbar', () => {
  it('renders search input and debounces onSearchChange after 250ms', () => {
    vi.useFakeTimers()
    const onSearchChange = vi.fn()

    render(
      <ListToolbar
        search=""
        onSearchChange={onSearchChange}
        searchPlaceholder="Search invoices..."
        searchAriaLabel="Search invoices"
      />,
    )

    const input = screen.getByRole('searchbox', { name: 'Search invoices' })
    fireEvent.change(input, { target: { value: 'INV-101' } })
    expect(onSearchChange).not.toHaveBeenCalled()

    act(() => {
      vi.advanceTimersByTime(250)
    })
    expect(onSearchChange).toHaveBeenCalledWith('INV-101')
    vi.useRealTimers()
  })

  it('omits Filters button when no filter controls are passed', () => {
    render(
      <ListToolbar search="" onSearchChange={() => {}} searchPlaceholder="Search deposits..." />,
    )

    expect(screen.queryByRole('button', { name: /Filters/i })).not.toBeInTheDocument()
  })

  it('toggles collapsible filter drawer, renders active count badge, and triggers Clear all filters', () => {
    const onClearAll = vi.fn()
    render(
      <ListToolbar
        search=""
        onSearchChange={() => {}}
        searchPlaceholder="Search maintenance..."
        activeFilterCount={2}
        onClearAll={onClearAll}
      >
        <div>Status filter</div>
      </ListToolbar>,
    )

    const toggle = screen.getByRole('button', { name: /Filters/i })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Status filter')).not.toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Status filter')).toBeInTheDocument()

    const clearBtn = screen.getByRole('button', { name: /Clear all filters/i })
    fireEvent.click(clearBtn)
    expect(onClearAll).toHaveBeenCalledTimes(1)
  })
})
