import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { setDateTimeFormatPreferences } from '@/lib/datetime/format'

import { Dialog, DialogContent } from './Dialog'
import { Field } from './Field'
import { Input } from './Input'

describe('Input mobile overflow safeguards and config-aware temporal controls', () => {
  afterEach(() => {
    cleanup()
    setDateTimeFormatPreferences({ dateFormat: 'dd/MM/yyyy', timeFormat: '24h' })
  })

  it('constrains temporal inputs so they never exceed container width and formats by config', () => {
    render(
      <Field label="Returned at">
        <Input type="datetime-local" aria-label="Returned at" defaultValue="2026-12-14T06:11" />
      </Field>,
    )

    const input = screen.getByLabelText<HTMLInputElement>('Returned at')
    expect(input).toHaveValue('14/12/2026 06:11')
    expect(input.className).toContain('min-w-0')
    expect(input.className).toContain('max-w-full')
    expect(input.className).toContain('appearance-none')
    expect(input.className).toContain('overflow-hidden')
    expect(input.parentElement?.className).toContain('min-w-0')

    act(() => {
      setDateTimeFormatPreferences({ dateFormat: 'MM/dd/yyyy', timeFormat: '12h' })
    })
    expect(input).toHaveValue('12/14/2026 06:11 AM')
  })

  it('constrains date inputs with leading/trailing adornments inside a min-w-0 wrapper', () => {
    render(<Input type="date" aria-label="From date" suffix="UTC" defaultValue="2026-12-14" />)

    const input = screen.getByLabelText<HTMLInputElement>('From date')
    expect(input).toHaveValue('14/12/2026')
    expect(input.className).toContain('min-w-0')
    expect(input.className).toContain('max-w-full')
    expect(input.parentElement?.className).toContain('min-w-0')
    expect(input.parentElement?.className).toContain('max-w-full')
  })

  it('emits canonical ISO values when typing formatted input or using the picker inside a Dialog', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn<(nextValue: string) => void>()

    render(
      <Dialog open onOpenChange={() => undefined}>
        <DialogContent title="Test">
          <Field label="Collection">
            <Input
              type="datetime-local"
              value="2026-12-14T15:30"
              onChange={(e) => onChange(e.target.value)}
            />
          </Field>
        </DialogContent>
      </Dialog>,
    )

    const collection = screen.getByLabelText<HTMLInputElement>('Collection')
    expect(collection).toHaveValue('14/12/2026 15:30')

    fireEvent.change(collection, { target: { value: '18/12/2026 09:00' } })
    expect(onChange).toHaveBeenCalledWith('2026-12-18T09:00')

    await user.click(screen.getByRole('button', { name: 'Open date picker' }))
    expect(screen.getByRole('button', { name: 'Previous month' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '16/12/2026' }))
    expect(onChange).toHaveBeenLastCalledWith('2026-12-16T15:30')

    await user.click(screen.getByRole('button', { name: 'Hour 09' }))
    expect(onChange).toHaveBeenLastCalledWith('2026-12-14T09:30')
  })
})
