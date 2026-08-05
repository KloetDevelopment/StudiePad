'use client'

import { useActionState, type ReactNode } from 'react'
import { useFormStatus } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'

import { Button } from '@/components/ui/Button'
import type { FormState } from '@/lib/validation/auth'

const SPRING = { type: 'spring', stiffness: 380, damping: 32 } as const

type Props = {
  action: (state: FormState, formData: FormData) => Promise<FormState>
  title: string
  description?: string
  submitLabel: string
  children: ReactNode
  footer?: ReactNode
}

export function AuthForm({ action, title, description, submitLabel, children, footer }: Props) {
  const [state, formAction] = useActionState<FormState, FormData>(action, null)
  const extra = state?.fieldErrors ? Object.values(state.fieldErrors) : []

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={SPRING}
      className="border border-edge bg-panel"
    >
      <div className="border-b border-edge px-6 py-5">
        <h1 className="font-display text-ink" style={{ fontSize: 19, letterSpacing: '-0.02em' }}>
          {title}
        </h1>
        {description ? (
          <p className="mt-1.5 text-mute" style={{ fontSize: 13, lineHeight: 1.55 }}>
            {description}
          </p>
        ) : null}
      </div>

      <form action={formAction} className="px-6 py-6" noValidate>
        <AnimatePresence initial={false}>
          {state && !state.ok && state.error ? (
            <motion.div
              key="auth-error"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={SPRING}
              style={{ overflow: 'hidden' }}
            >
              <div
                role="alert"
                className="mb-5 border border-rust/45 bg-rust/8 px-3.5 py-3 text-rust-soft"
                style={{ fontSize: 13, lineHeight: 1.55 }}
              >
                {state.error}
                {extra.length > 0 ? (
                  <ul className="mt-1.5 space-y-1 text-mute" style={{ fontSize: 12.5 }}>
                    {extra.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>

        <div className="space-y-4">{children}</div>

        <div className="mt-6">
          <Submit label={submitLabel} />
        </div>
      </form>

      {footer ? (
        <div
          className="border-t border-edge px-6 py-4 text-mute"
          style={{ fontSize: 13, lineHeight: 1.6 }}
        >
          {footer}
        </div>
      ) : null}
    </motion.div>
  )
}

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus()
  return (
    <Button type="submit" variant="primary" size="lg" loading={pending} className="w-full">
      {label}
    </Button>
  )
}

export default AuthForm
