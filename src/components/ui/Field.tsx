'use client'

import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react'

const cx = (...v: Array<string | false | null | undefined>) => v.filter(Boolean).join(' ')

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

/* ------------------------------------------------------------- shared look -- */

/** The one control look: dark well, hairline, amber focus. Reused by Select. */
export const fieldControlClass = [
  'block w-full rounded-none appearance-none',
  'bg-field text-ink text-[14px] leading-[1.5]',
  'px-[14px] py-[12px]',
  'border border-[rgba(255,255,255,0.14)]',
  'transition-[border-color,box-shadow] duration-[160ms] ease-[var(--ease-out-quint)]',
  'outline-none focus:outline-none focus-visible:outline-none',
  'focus:border-amber focus:shadow-[0_0_0_1px_rgba(224,164,88,0.35)]',
  'disabled:opacity-50 disabled:cursor-not-allowed',
].join(' ')

/** Applied on top of the base class when a control is in error. */
export const fieldInvalidClass =
  'border-rust focus:border-rust focus:shadow-[0_0_0_1px_rgba(212,97,74,0.35)]'

/** Mono kicker used for every control label in the app. */
export const fieldLabelClass =
  'font-mono text-[10px] uppercase tracking-[0.12em] leading-none text-mute-3'

/* ---------------------------------------------------------------- context -- */

export interface FieldContextValue {
  id: string
  describedBy?: string
  invalid: boolean
}

const FieldContext = createContext<FieldContextValue | null>(null)

/** Lets a control pick up the id, aria-describedby and error state of its Field. */
export function useFieldContext(): FieldContextValue | null {
  return useContext(FieldContext)
}

/* ------------------------------------------------------------------ Field -- */

export interface FieldProps {
  label?: ReactNode
  /** Overrides the generated id that gets handed to the control. */
  htmlFor?: string
  hint?: ReactNode
  error?: ReactNode
  required?: boolean
  children: ReactNode
  className?: string
}

/**
 * Label plus control plus hint or error. Children pick up the id and the
 * describedby wiring on their own, so no manual plumbing per form.
 */
export function Field({
  label,
  htmlFor,
  hint,
  error,
  required,
  children,
  className,
}: FieldProps) {
  const generated = useId()
  const id = htmlFor ?? generated
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined

  return (
    <FieldContext.Provider value={{ id, describedBy, invalid: Boolean(error) }}>
      <div className={cx('flex flex-col', className)}>
        {label ? (
          <label htmlFor={id} className={cx(fieldLabelClass, 'mb-[8px]')}>
            {label}
            {required ? (
              <span aria-hidden="true" className="text-amber">
                {' *'}
              </span>
            ) : null}
          </label>
        ) : null}

        {children}

        {error ? (
          <p id={errorId} className="mt-[6px] text-[12px] leading-[1.45] text-rust">
            {error}
          </p>
        ) : hint ? (
          <p id={hintId} className="mt-[6px] text-[12px] leading-[1.45] text-mute-3">
            {hint}
          </p>
        ) : null}
      </div>
    </FieldContext.Provider>
  )
}

/* ------------------------------------------------------------------ Input -- */

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, invalid, id, 'aria-describedby': describedBy, ...rest },
  ref,
) {
  const field = useFieldContext()
  const bad = invalid ?? field?.invalid ?? false

  return (
    <input
      ref={ref}
      id={id ?? field?.id}
      aria-describedby={describedBy ?? field?.describedBy}
      aria-invalid={bad || undefined}
      className={cx(fieldControlClass, bad && fieldInvalidClass, className)}
      {...rest}
    />
  )
})

/* --------------------------------------------------------------- Textarea -- */

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean
  /** Rows it starts at. */
  minRows?: number
  /** Rows it stops growing at, after which it scrolls. */
  maxRows?: number
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  {
    className,
    invalid,
    id,
    minRows = 3,
    maxRows = 8,
    onInput,
    value,
    defaultValue,
    'aria-describedby': describedBy,
    ...rest
  },
  ref,
) {
  const field = useFieldContext()
  const bad = invalid ?? field?.invalid ?? false
  const inner = useRef<HTMLTextAreaElement | null>(null)

  useImperativeHandle(ref, () => inner.current as HTMLTextAreaElement, [])

  const grow = useCallback(() => {
    const el = inner.current
    if (!el) return
    const cs = window.getComputedStyle(el)
    const line = Number.parseFloat(cs.lineHeight) || Number.parseFloat(cs.fontSize) * 1.5 || 21
    const pad = Number.parseFloat(cs.paddingTop) + Number.parseFloat(cs.paddingBottom)
    const border = Number.parseFloat(cs.borderTopWidth) + Number.parseFloat(cs.borderBottomWidth)
    const min = line * minRows + pad + border
    const max = line * maxRows + pad + border

    el.style.height = 'auto'
    const wanted = el.scrollHeight + border
    el.style.height = `${Math.min(Math.max(wanted, min), max)}px`
    el.style.overflowY = wanted > max ? 'auto' : 'hidden'
  }, [maxRows, minRows])

  useIsoLayoutEffect(() => {
    grow()
  }, [grow, value, defaultValue])

  useEffect(() => {
    window.addEventListener('resize', grow)
    return () => window.removeEventListener('resize', grow)
  }, [grow])

  return (
    <textarea
      ref={inner}
      id={id ?? field?.id}
      rows={minRows}
      value={value}
      defaultValue={defaultValue}
      aria-describedby={describedBy ?? field?.describedBy}
      aria-invalid={bad || undefined}
      onInput={(event) => {
        grow()
        onInput?.(event)
      }}
      className={cx(
        fieldControlClass,
        'resize-none overflow-hidden',
        bad && fieldInvalidClass,
        className,
      )}
      {...rest}
    />
  )
})

/* ------------------------------------------------------------- MoneyInput -- */

const NL_MONEY = new Intl.NumberFormat('nl-NL', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

/**
 * Reads what people actually type: "1.795,50", "1795.5", "€ 1795", "1795".
 * Returns cents, or null when there is no number in there.
 */
export function parseMoneyToCents(raw: string): number | null {
  const cleaned = raw.replace(/[^\d.,-]/g, '').trim()
  if (!cleaned) return null

  const negative = cleaned.trimStart().startsWith('-')
  const body = cleaned.replace(/-/g, '')
  if (!body) return null

  const lastDot = body.lastIndexOf('.')
  const lastComma = body.lastIndexOf(',')

  let separator = ''
  if (lastDot >= 0 && lastComma >= 0) {
    separator = lastDot > lastComma ? '.' : ','
  } else if (lastComma >= 0) {
    // A comma with one or two digits behind it is decimal, otherwise it groups.
    separator = /,\d{1,2}$/.test(body) ? ',' : ''
  } else if (lastDot >= 0) {
    separator = /\.\d{1,2}$/.test(body) ? '.' : ''
  }

  let whole = body
  let fraction = ''
  if (separator) {
    const at = body.lastIndexOf(separator)
    whole = body.slice(0, at)
    fraction = body.slice(at + 1)
  }

  whole = whole.replace(/[^\d]/g, '')
  fraction = fraction.replace(/[^\d]/g, '')
  if (!whole && !fraction) return null

  const cents = Number(whole || '0') * 100 + Number(`${fraction}00`.slice(0, 2))
  if (!Number.isFinite(cents)) return null
  return negative ? -cents : cents
}

/** Cents back to "1.795,50". Empty string for null. */
export function formatCents(cents: number | null | undefined): string {
  if (cents == null || !Number.isFinite(cents)) return ''
  return NL_MONEY.format(cents / 100)
}

export interface MoneyInputProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    'value' | 'defaultValue' | 'onChange' | 'type'
  > {
  /** Name of the hidden input that carries the cents into the form post. */
  name?: string
  /** Uncontrolled starting amount, in cents. */
  defaultCents?: number | null
  /** Controlled amount, in cents. Leave out to keep it uncontrolled. */
  cents?: number | null
  onCentsChange?: (cents: number | null) => void
  invalid?: boolean
}

/**
 * Euro amount with a fixed prefix. What the user types stays untouched while
 * typing and gets tidied on blur. The value that reaches the server action is
 * always an integer number of cents, in a hidden input named `name`.
 */
export const MoneyInput = forwardRef<HTMLInputElement, MoneyInputProps>(function MoneyInput(
  {
    name,
    defaultCents = null,
    cents,
    onCentsChange,
    invalid,
    className,
    id,
    onBlur,
    'aria-describedby': describedBy,
    ...rest
  },
  ref,
) {
  const field = useFieldContext()
  const bad = invalid ?? field?.invalid ?? false
  const controlled = cents !== undefined

  const [text, setText] = useState(() => formatCents(controlled ? cents : defaultCents))
  const [innerCents, setInnerCents] = useState<number | null>(
    controlled ? (cents ?? null) : defaultCents,
  )

  const current = controlled ? (cents ?? null) : innerCents

  // Keep the visible text in step when the parent drives the value.
  useEffect(() => {
    if (!controlled) return
    setText(formatCents(cents))
  }, [controlled, cents])

  return (
    <div className="relative">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-[14px] top-1/2 -translate-y-1/2 font-mono text-[13px] text-mute-3"
      >
        &euro;
      </span>

      <input
        ref={ref}
        id={id ?? field?.id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={text}
        aria-describedby={describedBy ?? field?.describedBy}
        aria-invalid={bad || undefined}
        onChange={(event) => {
          const next = event.target.value
          setText(next)
          const parsed = parseMoneyToCents(next)
          if (!controlled) setInnerCents(parsed)
          onCentsChange?.(parsed)
        }}
        onBlur={(event) => {
          const parsed = parseMoneyToCents(event.target.value)
          setText(formatCents(parsed))
          if (!controlled) setInnerCents(parsed)
          onBlur?.(event)
        }}
        className={cx(
          fieldControlClass,
          'tabular pl-[32px]',
          bad && fieldInvalidClass,
          className,
        )}
        {...rest}
      />

      {name ? <input type="hidden" name={name} value={current ?? ''} /> : null}
    </div>
  )
})

export default Field
