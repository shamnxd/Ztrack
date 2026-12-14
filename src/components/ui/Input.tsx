import { type InputHTMLAttributes, type ReactNode, forwardRef } from 'react'

import { cn } from '@/lib/utils/cn'

import { controlBaseClasses, controlStateClasses } from './control-styles'
import { useFieldControlProps } from './field-context'

// `prefix` shadows a legacy HTML attribute of the same name; ours is a node
// rendered inside the control, so the attribute is omitted.
export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'prefix'> {
  /** Static text or icon rendered inside the leading edge, e.g. a currency symbol. */
  prefix?: ReactNode
  /** Static text rendered inside the trailing edge, e.g. a unit. */
  suffix?: ReactNode
  /** Sets tabular numerals and right alignment for monetary and numeric entry. */
  numeric?: boolean
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, prefix, suffix, numeric = false, id, type, dir, ...props },
  ref,
) {
  const { hasError, ...aria } = useFieldControlProps(id)
  const resolvedDir =
    dir ??
    (type === 'email' || type === 'url' || type === 'tel'
      ? 'ltr'
      : type === 'number' || type === 'date' || type === 'datetime-local' || type === 'time'
        ? undefined
        : 'auto')

  const isWidePrefix = typeof prefix === 'string' && prefix.trim().length > 2
  const isTemporal =
    type === 'date' ||
    type === 'datetime-local' ||
    type === 'time' ||
    type === 'month' ||
    type === 'week'

  const input = (
    <input
      ref={ref}
      type={type}
      dir={resolvedDir}
      className={cn(
        controlBaseClasses,
        controlStateClasses(hasError),
        'h-11 px-3 sm:h-9',
        isTemporal && 'flex appearance-none items-center overflow-hidden text-start',
        numeric && 'text-end tabular-nums',
        prefix && (isWidePrefix ? 'ps-12' : 'ps-9'),
        suffix && 'pe-12',
        className,
      )}
      {...aria}
      {...props}
    />
  )

  if (!prefix && !suffix) return input

  return (
    <div className="relative min-w-0 max-w-full">
      {prefix ? (
        <span
          className={cn(
            'text-ink-subtle pointer-events-none absolute inset-y-0 start-0 flex items-center justify-center select-none',
            isWidePrefix
              ? 'w-11 text-[0.6875rem] font-semibold tracking-tight'
              : 'w-9 text-sm sm:text-[0.8125rem]',
          )}
        >
          {prefix}
        </span>
      ) : null}
      {input}
      {suffix ? (
        <span className="text-ink-subtle pointer-events-none absolute inset-y-0 end-0 flex items-center pe-3 text-sm sm:text-[0.8125rem]">
          {suffix}
        </span>
      ) : null}
    </div>
  )
})
