import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { Check, ChevronDown } from 'lucide-react'
import {
  type ChangeEvent,
  type SelectHTMLAttributes,
  forwardRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import { cn } from '@/lib/utils/cn'

import { controlBaseClasses, controlStateClasses } from './control-styles'
import { useFieldControlProps } from './field-context'

export interface SelectOption {
  readonly value: string
  readonly label: string
  readonly disabled?: boolean
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  options: readonly SelectOption[]
  /** Rendered as a disabled first option — use for "Choose a country", never as a real value. */
  placeholder?: string
  /** Optional classes applied to the outer wrapper div (useful for inline fixed widths). */
  containerClassName?: string
}

/**
 * Custom full-width dropdown select backed by a hidden native `<select>`.
 *
 * Keeping the native `<select>` synchronized preserves `react-hook-form`
 * `register()` refs, native form submission, label associations, and
 * `user.selectOptions()` in tests while giving every screen a consistent,
 * full-width Radix dropdown menu.
 */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  {
    className,
    containerClassName,
    options,
    placeholder,
    id,
    value,
    defaultValue,
    disabled,
    onChange,
    onBlur,
    'aria-label': ariaLabel,
    ...props
  },
  forwardedRef,
) {
  const { hasError, ...fieldAria } = useFieldControlProps(id)
  const selectRef = useRef<HTMLSelectElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)

  const isControlled = value !== undefined
  const [uncontrolledValue, setUncontrolledValue] = useState<string>(() => {
    if (defaultValue !== undefined) return String(defaultValue)
    if (placeholder) return ''
    return options[0]?.value ?? ''
  })

  const currentValue = isControlled ? String(value ?? '') : uncontrolledValue

  const syncFromDom = useCallback(() => {
    const el = selectRef.current
    if (!el || isControlled) return
    const next = el.value
    setUncontrolledValue((prev) => (prev === next ? prev : next))
  }, [isControlled])

  const mergedRef = useCallback(
    (node: HTMLSelectElement | null) => {
      selectRef.current = node
      if (typeof forwardedRef === 'function') {
        forwardedRef(node)
      } else if (forwardedRef) {
        forwardedRef.current = node
      }

      if (!node || isControlled) return

      // Intercept programmatic `.value = ...` writes (e.g. react-hook-form `setValue` / `reset`)
      // so the visible trigger label updates immediately alongside the DOM element.
      const existingDescriptor =
        Object.getOwnPropertyDescriptor(node, 'value') ??
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')
      const protoDescriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')
      if (protoDescriptor?.get && protoDescriptor?.set && !('_ztrackPatched' in node)) {
        Object.defineProperty(node, '_ztrackPatched', { value: true, configurable: false })
        Object.defineProperty(node, 'value', {
          configurable: true,
          get() {
            return (existingDescriptor?.get ?? protoDescriptor.get!).call(this) as string
          },
          set(nextValue: string) {
            ;(existingDescriptor?.set ?? protoDescriptor.set!).call(this, nextValue)
            const normalized = String(nextValue ?? '')
            queueMicrotask(() => {
              setUncontrolledValue((prev) => (prev === normalized ? prev : normalized))
            })
          },
        })
      }

      const initial = node.value
      queueMicrotask(() => {
        setUncontrolledValue((prev) => (prev === initial ? prev : initial))
      })
    },
    [forwardedRef, isControlled],
  )

  useEffect(() => {
    syncFromDom()
  }, [options, syncFromDom])

  const selectedOption = useMemo(
    () => options.find((option) => option.value === currentValue) ?? null,
    [options, currentValue],
  )

  const displayLabel = selectedOption?.label ?? placeholder ?? options[0]?.label ?? ''
  const isPlaceholderShown = !selectedOption && Boolean(placeholder)

  const handleNativeChange = (event: ChangeEvent<HTMLSelectElement>) => {
    if (!isControlled) {
      setUncontrolledValue(event.target.value)
    }
    onChange?.(event)
  }

  const selectOption = (nextValue: string) => {
    const el = selectRef.current
    if (!el) {
      setOpen(false)
      return
    }

    if (el.value !== nextValue) {
      const valueDescriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')
      valueDescriptor?.set?.call(el, nextValue)
      if (!isControlled) {
        setUncontrolledValue(nextValue)
      }
      el.dispatchEvent(new Event('change', { bubbles: true }))
    }

    setOpen(false)
  }

  return (
    <div className={cn('relative w-full', containerClassName)}>
      <select
        ref={mergedRef}
        tabIndex={-1}
        aria-label={ariaLabel}
        value={isControlled ? currentValue : undefined}
        defaultValue={!isControlled ? defaultValue : undefined}
        disabled={disabled}
        onChange={handleNativeChange}
        onBlur={onBlur}
        onFocus={() => {
          triggerRef.current?.focus()
        }}
        className="sr-only"
        {...fieldAria}
        {...props}
      >
        {placeholder ? (
          <option value="" disabled>
            {placeholder}
          </option>
        ) : null}
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>

      <DropdownMenu.Root open={open} onOpenChange={setOpen}>
        <DropdownMenu.Trigger asChild disabled={disabled}>
          <button
            ref={triggerRef}
            type="button"
            disabled={disabled}
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-invalid={fieldAria['aria-invalid']}
            className={cn(
              controlBaseClasses,
              controlStateClasses(hasError),
              'flex h-11 w-full cursor-pointer items-center justify-between gap-2 ps-3 pe-2.5 text-start sm:h-9',
              open && 'border-brand-600 ring-brand-600/20 ring-2',
              className,
            )}
          >
            <span
              className={cn('min-w-0 flex-1 truncate', isPlaceholderShown && 'text-ink-subtle')}
            >
              {displayLabel}
            </span>
            <ChevronDown
              className={cn(
                'text-ink-subtle size-4 shrink-0 transition-transform duration-150',
                open && 'rotate-180',
              )}
              aria-hidden="true"
            />
          </button>
        </DropdownMenu.Trigger>

        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="start"
            sideOffset={6}
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              triggerRef.current?.focus()
            }}
            className={cn(
              'bg-surface border-line-strong shadow-overlay z-[60] max-h-72 w-(--radix-dropdown-menu-trigger-width) min-w-[8rem] overflow-y-auto rounded-lg border p-1',
              'overlay-enter',
            )}
          >
            {placeholder ? (
              <DropdownMenu.Item
                disabled
                className="text-ink-subtle flex items-center rounded-md px-2.5 py-2 text-[0.8125rem] opacity-60 outline-none select-none"
              >
                <span className="truncate">{placeholder}</span>
              </DropdownMenu.Item>
            ) : null}
            {options.map((option) => {
              const isSelected = option.value === currentValue
              return (
                <DropdownMenu.Item
                  key={option.value}
                  disabled={option.disabled}
                  onSelect={() => selectOption(option.value)}
                  className={cn(
                    'flex min-h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-2 text-sm outline-none select-none sm:min-h-0 sm:text-[0.8125rem]',
                    'transition-colors duration-100',
                    'data-disabled:pointer-events-none data-disabled:opacity-50',
                    isSelected
                      ? 'bg-brand-50/70 text-brand-700 data-highlighted:bg-brand-50 font-medium'
                      : 'text-ink data-highlighted:bg-surface-inset',
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{option.label}</span>
                  {isSelected ? (
                    <Check className="text-brand-600 size-3.5 shrink-0" aria-hidden="true" />
                  ) : null}
                </DropdownMenu.Item>
              )
            })}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  )
})
