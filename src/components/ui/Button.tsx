'use client'

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'

import { Spinner } from './Spinner'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md' | 'lg'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  /** Swaps the label for a spinner and blocks the click. */
  loading?: boolean
  /** Rendered before the label. Ignored while loading. */
  icon?: ReactNode
}

const cx = (...v: Array<string | false | null | undefined>) => v.filter(Boolean).join(' ')

const BASE = [
  'inline-flex items-center justify-center gap-[8px] rounded-none border align-middle',
  'font-sans font-semibold leading-none whitespace-nowrap select-none cursor-pointer',
  'transition-[background-color,border-color,color] duration-[160ms] ease-[var(--ease-out-quint)]',
  'active:translate-y-[1px]',
  'focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-amber',
  // pointer-events-none keeps the hover styles below from firing while disabled.
  'disabled:pointer-events-none disabled:opacity-45',
].join(' ')

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-amber border-amber text-[#0a0b0c] hover:bg-amber-soft hover:border-amber-soft',
  secondary:
    'bg-transparent border-[rgba(255,255,255,0.16)] text-ink hover:bg-[#1a1d1f] hover:border-[rgba(255,255,255,0.24)]',
  ghost:
    'bg-transparent border-transparent text-mute hover:text-ink hover:bg-[rgba(255,255,255,0.045)]',
  danger:
    'bg-transparent border-rust text-rust hover:bg-[rgba(212,97,74,0.12)] hover:text-rust-soft',
}

const SIZES: Record<ButtonSize, string> = {
  sm: 'px-[13px] py-[7px] text-[11.5px]',
  md: 'px-[18px] py-[10px] text-[13px]',
  lg: 'px-[26px] py-[14px] text-[14px]',
}

const SPINNER_SIZE: Record<ButtonSize, number> = { sm: 3, md: 3, lg: 4 }

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    loading = false,
    icon,
    disabled,
    type = 'button',
    className,
    children,
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-variant={variant}
      className={cx(BASE, VARIANTS[variant], SIZES[size], className)}
      {...rest}
    >
      {loading ? (
        <Spinner size={SPINNER_SIZE[size]} label="Bezig" />
      ) : (
        <>
          {icon ? (
            <span aria-hidden="true" className="inline-flex shrink-0 items-center">
              {icon}
            </span>
          ) : null}
          {children}
        </>
      )}
    </button>
  )
})

export default Button
