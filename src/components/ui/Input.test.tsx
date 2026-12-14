import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { Field } from './Field'
import { Input } from './Input'

describe('Input mobile overflow safeguards', () => {
  it('constrains native temporal inputs so they never exceed container width', () => {
    render(
      <Field label="Returned at">
        <Input type="datetime-local" aria-label="Returned at" defaultValue="2026-12-14T06:11" />
      </Field>,
    )

    const input = screen.getByLabelText('Returned at')
    expect(input.className).toContain('min-w-0')
    expect(input.className).toContain('max-w-full')
    expect(input.className).toContain('appearance-none')
    expect(input.className).toContain('overflow-hidden')
    expect(input.parentElement?.className).toContain('min-w-0')
  })

  it('constrains date inputs with leading/trailing adornments inside a min-w-0 wrapper', () => {
    render(<Input type="date" aria-label="From date" suffix="UTC" defaultValue="2026-12-14" />)

    const input = screen.getByLabelText('From date')
    expect(input.className).toContain('min-w-0')
    expect(input.className).toContain('max-w-full')
    expect(input.parentElement?.className).toContain('min-w-0')
    expect(input.parentElement?.className).toContain('max-w-full')
  })
})
