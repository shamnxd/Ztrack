import { type ButtonHTMLAttributes, type ReactNode, forwardRef } from 'react'

import { cn } from '@/lib/utils/cn'

import { Spinner } from './Spinner'
import { buttonStyles, type ButtonSize, type ButtonVariant } from './button-styles'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  /** Shows a spinner and blocks interaction. The label stays visible so the button does not resize. */
  isLoading?: boolean
  leadingIcon?: ReactNode
  trailingIcon?: ReactNode
  fullWidth?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    isLoading = false,
    leadingIcon,
    trailingIcon,
    fullWidth = false,
    className,
    children,
    disabled,
    type = 'button',
    ...props
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled === true || isLoading}
      aria-busy={isLoading || undefined}
      className={cn(buttonStyles(variant, size, fullWidth), className)}
      {...props}
    >
      {isLoading ? (
        <Spinner className="size-4 shrink-0" />
      ) : (
        leadingIcon && <span className="shrink-0 [&_svg]:size-4">{leadingIcon}</span>
      )}
      {children}
      {!isLoading && trailingIcon && (
        <span className="shrink-0 [&_svg]:size-4">{trailingIcon}</span>
      )}
    </button>
  )
})
