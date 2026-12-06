import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useForm } from 'react-hook-form'
import { describe, expect, it, vi } from 'vitest'

import { Field } from './Field'
import { Select } from './Select'

const OPTIONS = [
  { value: 'general', label: 'General question' },
  { value: 'bug', label: 'Bug / issue' },
  { value: 'billing', label: 'Billing & subscription' },
] as const

describe('Select', () => {
  it('opens the custom full-width dropdown and commits a controlled selection', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(
      <Field label="Category">
        <Select
          options={OPTIONS}
          value="general"
          onChange={(event) => {
            onChange(event.target.value)
          }}
        />
      </Field>,
    )

    const trigger = screen.getByRole('button', { name: /General question/i })
    await user.click(trigger)

    const bugOption = await screen.findByRole('menuitem', { name: 'Bug / issue' })
    await user.click(bugOption)

    expect(onChange).toHaveBeenCalledWith('bug')
  })

  it('stays compatible with react-hook-form register() and setValue()', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()

    function TestForm() {
      const { register, handleSubmit, setValue } = useForm({
        defaultValues: { category: 'general' },
      })
      return (
        <form
          onSubmit={(e) =>
            void handleSubmit((values) => {
              onSubmit(values)
            })(e)
          }
        >
          <Field label="Category">
            <Select options={OPTIONS} {...register('category')} />
          </Field>
          <button type="button" onClick={() => setValue('category', 'billing')}>
            Set billing
          </button>
          <button type="submit">Save</button>
        </form>
      )
    }

    render(<TestForm />)

    expect(screen.getByRole('button', { name: /General question/i })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Set billing/i }))
    expect(
      await screen.findByRole('button', { name: /Billing & subscription/i }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Billing & subscription/i }))
    await user.click(await screen.findByRole('menuitem', { name: 'Bug / issue' }))

    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSubmit).toHaveBeenCalledWith({ category: 'bug' })
  })

  it('applies containerClassName to the outer wrapper without leaking it onto <select>', () => {
    const { container } = render(
      <Select options={OPTIONS} aria-label="Inline filter" containerClassName="w-40 shrink-0" />,
    )
    const wrapper = container.firstElementChild as HTMLElement
    expect(wrapper.className).toContain('w-40')
    expect(wrapper.className).toContain('shrink-0')
  })
})
