'use client'

import * as RadixSelect from '@radix-ui/react-select'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useState } from 'react'

import { fieldInvalidClass, useFieldContext } from './Field'

const cx = (...v: Array<string | false | null | undefined>) => v.filter(Boolean).join(' ')

export interface SelectOption {
  value: string
  label: string
  /** Mono kicker on the right of the row, e.g. a count or a date. */
  hint?: string
  /** Draws an 8px square swatch before the label. */
  color?: string
  disabled?: boolean
}

export interface SelectProps {
  options: SelectOption[]
  /** Posts the chosen value through a hidden input, for server actions. */
  name?: string
  /** Controlled value. Leave out to keep it uncontrolled. */
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  placeholder?: string
  disabled?: boolean
  required?: boolean
  invalid?: boolean
  id?: string
  className?: string
  contentClassName?: string
  'aria-label'?: string
}

/** Same well as Input, plus room for the caret. */
const TRIGGER = [
  'flex w-full items-center justify-between gap-[10px] rounded-none text-left',
  'bg-field text-ink text-[14px] leading-[1.5]',
  'px-[14px] py-[12px]',
  'border border-[rgba(255,255,255,0.14)]',
  'transition-[border-color,box-shadow] duration-[160ms] ease-[var(--ease-out-quint)]',
  'outline-none focus:outline-none focus-visible:outline-none',
  'focus:border-amber focus:shadow-[0_0_0_1px_rgba(224,164,88,0.35)]',
  'data-[placeholder]:text-mute-3',
  'disabled:opacity-50 disabled:cursor-not-allowed',
].join(' ')

const ITEM = [
  'relative flex cursor-pointer select-none items-center gap-[12px] rounded-none',
  'px-[14px] py-[10px] text-[14px] leading-[1.4] text-ink-dim outline-none',
  'transition-[background-color,color] duration-[120ms]',
  'data-[highlighted]:bg-chip data-[highlighted]:text-ink',
  'data-[highlighted]:shadow-[inset_2px_0_0_0_#e0a458]',
  'data-[state=checked]:text-ink',
  'data-[disabled]:pointer-events-none data-[disabled]:opacity-40',
].join(' ')

export function Select({
  options,
  name,
  value,
  defaultValue,
  onValueChange,
  placeholder = 'Kies',
  disabled,
  required,
  invalid,
  id,
  className,
  contentClassName,
  'aria-label': ariaLabel,
}: SelectProps) {
  const field = useFieldContext()
  const bad = invalid ?? field?.invalid ?? false
  const reduce = useReducedMotion()

  const [open, setOpen] = useState(false)
  const [inner, setInner] = useState(defaultValue ?? '')
  const controlled = value !== undefined
  const current = controlled ? (value ?? '') : inner
  const selected = options.find((o) => o.value === current)

  function handleChange(next: string) {
    if (!controlled) setInner(next)
    onValueChange?.(next)
  }

  return (
    <RadixSelect.Root
      // Always a string, never undefined. Flipping between the two would hand
      // control back to Radix halfway and lose the value.
      value={current}
      onValueChange={handleChange}
      open={open}
      onOpenChange={setOpen}
      disabled={disabled}
      required={required}
    >
      <RadixSelect.Trigger
        id={id ?? field?.id}
        aria-label={ariaLabel}
        aria-describedby={field?.describedBy}
        aria-invalid={bad || undefined}
        className={cx(TRIGGER, bad && fieldInvalidClass, className)}
      >
        <span className="flex min-w-0 items-center truncate">
          {/*
            The label is rendered here rather than left to Radix. Radix portals
            the text out of the matching Select.Item, and this component only
            mounts its Content while the menu is open, so the trigger would go
            blank the moment the list closed.
          */}
          <RadixSelect.Value placeholder={placeholder}>
            {selected ? (
              <span className="inline-flex min-w-0 items-center gap-[10px]">
                {selected.color ? (
                  <span
                    aria-hidden="true"
                    className="block size-[8px] shrink-0"
                    style={{ background: selected.color }}
                  />
                ) : null}
                <span className="truncate">{selected.label}</span>
              </span>
            ) : (
              // Radix only falls back to the placeholder on an empty value, so a
              // value that is not in the list would leave the trigger blank.
              // That happens when a person is removed while a form is open.
              <span className="truncate text-mute-3">{placeholder}</span>
            )}
          </RadixSelect.Value>
        </span>
        <RadixSelect.Icon asChild>
          <span
            aria-hidden="true"
            className="shrink-0 font-mono text-[11px] leading-none text-mute-3"
          >
            &#9662;
          </span>
        </RadixSelect.Icon>
      </RadixSelect.Trigger>

      {/* Plain form posts read this, not the Radix internals. */}
      {name ? <input type="hidden" name={name} value={current} /> : null}

      <AnimatePresence>
        {open ? (
          <RadixSelect.Portal forceMount>
            <RadixSelect.Content
              forceMount
              position="popper"
              sideOffset={6}
              collisionPadding={12}
              className="z-[80]"
            >
              <motion.div
                initial={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
                animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0 }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
                transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                className={cx(
                  'min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-none',
                  'border border-[rgba(255,255,255,0.14)] bg-field',
                  'shadow-[0_30px_60px_rgba(0,0,0,0.6)]',
                  contentClassName,
                )}
              >
                <RadixSelect.Viewport className="max-h-[280px] overflow-y-auto py-[4px]">
                  {options.map((option) => (
                    <RadixSelect.Item
                      key={option.value}
                      value={option.value}
                      disabled={option.disabled}
                      className={ITEM}
                    >
                      <RadixSelect.ItemText>
                        <span className="inline-flex min-w-0 items-center gap-[10px]">
                          {option.color ? (
                            <span
                              aria-hidden="true"
                              className="block size-[8px] shrink-0"
                              style={{ background: option.color }}
                            />
                          ) : null}
                          <span className="truncate">{option.label}</span>
                        </span>
                      </RadixSelect.ItemText>

                      {option.hint ? (
                        <span className="ml-auto shrink-0 pl-[16px] font-mono text-[10px] uppercase tracking-[0.12em] text-mute-3">
                          {option.hint}
                        </span>
                      ) : null}
                    </RadixSelect.Item>
                  ))}
                </RadixSelect.Viewport>
              </motion.div>
            </RadixSelect.Content>
          </RadixSelect.Portal>
        ) : null}
      </AnimatePresence>
    </RadixSelect.Root>
  )
}

export default Select
