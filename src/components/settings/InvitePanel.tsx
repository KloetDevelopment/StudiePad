'use client'

import { useActionState, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'

import { inviteAction } from '@/app/actions/auth'
import { Button } from '@/components/ui/Button'
import { Field, Input } from '@/components/ui/Field'
import { Select, type SelectOption } from '@/components/ui/Select'
import { useToast } from '@/components/ui/Toast'
import type { InviteState } from '@/lib/validation/auth'

/** Someone in the plan who does not have a login yet. */
export type InvitePerson = {
  id: string
  name: string
  color: string
}

export type InvitePanelProps = {
  /** People without a login, offered under "Koppel aan". */
  people: InvitePerson[]
}

/** Radix refuses an empty option value, so the first option carries a sentinel. */
const NEW_PERSON = 'nieuw'

const SPRING = { type: 'spring', stiffness: 380, damping: 32 } as const
const LABEL = 'font-mono text-[10px] uppercase tracking-[0.12em] leading-none text-mute-3'

/**
 * Invite by email. When the mail key is missing the action hands back a link
 * instead of sending anything, so that case gets its own block.
 */
export function InvitePanel({ people }: InvitePanelProps) {
  const toast = useToast()
  const reduce = useReducedMotion()
  const formRef = useRef<HTMLFormElement>(null)
  const [personId, setPersonId] = useState(NEW_PERSON)
  const [state, formAction, pending] = useActionState<InviteState, FormData>(inviteAction, null)

  // A fresh state object per submit, so this only fires on a new result.
  useEffect(() => {
    if (state?.ok) {
      formRef.current?.reset()
      setPersonId(NEW_PERSON)
    }
  }, [state])

  const options: SelectOption[] = [
    { value: NEW_PERSON, label: 'Nieuwe persoon' },
    ...people.map((person) => ({ value: person.id, label: person.name, color: person.color })),
  ]

  const emailError = state && !state.ok ? state.fieldErrors?.email : undefined
  const done = state?.ok ? state : null
  const link = done?.link ?? null

  async function copyLink(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      toast({ title: 'Link gekopieerd', tone: 'ok' })
    } catch {
      toast({
        title: 'Kopiëren lukte niet',
        description: 'Selecteer de link hierboven en kopieer hem zelf.',
        tone: 'bad',
      })
    }
  }

  return (
    <div>
      <AnimatePresence initial={false}>
        {state && !state.ok ? (
          <motion.div
            key="invite-error"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={SPRING}
            role="alert"
            className="mb-[16px] px-[14px] py-[12px]"
            style={{
              border: '1px solid rgba(212,97,74,0.45)',
              background: 'rgba(212,97,74,0.08)',
            }}
          >
            <p className="m-0 text-[13px] leading-[1.55] text-rust-soft">{state.error}</p>
            {/* Het e-mailveld toont zijn eigen fout, die staat hier niet nog een keer. */}
            {state.fieldErrors ? (
              <ul className="m-0 mt-[6px] list-none p-0">
                {Object.entries(state.fieldErrors)
                  .filter(([field]) => field !== 'email')
                  .map(([field, message]) => (
                    <li key={field} className="text-[12.5px] leading-[1.5] text-mute">
                      {message}
                    </li>
                  ))}
              </ul>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>

      <form ref={formRef} action={formAction} noValidate>
        <div className="flex flex-wrap items-end gap-[12px]">
          <Field label="E-mailadres" error={emailError} className="min-w-[240px] flex-1">
            <Input
              name="email"
              type="email"
              autoComplete="email"
              placeholder="naam@voorbeeld.nl"
              required
            />
          </Field>

          {people.length > 0 ? (
            <Field label="Koppel aan" className="w-[220px]">
              <Select
                options={options}
                value={personId}
                onValueChange={setPersonId}
                aria-label="Koppel aan"
              />
            </Field>
          ) : null}

          <Button type="submit" variant="primary" size="md" loading={pending} className="h-[47px]">
            Uitnodiging sturen
          </Button>
        </div>

        {/* The Select posts a sentinel, the server wants an empty value for a new person. */}
        <input type="hidden" name="personId" value={personId === NEW_PERSON ? '' : personId} />
      </form>

      <AnimatePresence initial={false}>
        {done ? (
          <motion.div
            key={link ?? 'invite-sent'}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={SPRING}
            className="mt-[18px]"
          >
            {link ? (
              <div className="border border-edge-2 bg-lane px-[16px] py-[14px]">
                <div className={LABEL}>Deel deze link</div>

                <p className="m-0 mt-[10px] break-all font-mono text-[12px] leading-[1.65] text-ink-dim">
                  {link}
                </p>

                <div className="mt-[14px]">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      void copyLink(link)
                    }}
                  >
                    Kopieer link
                  </Button>
                </div>

                <p className="m-0 mt-[14px] text-[12.5px] leading-[1.55] text-mute-3">
                  {done.message}
                </p>
                <p className="m-0 mt-[4px] text-[12.5px] leading-[1.55] text-mute-3">
                  De mailsleutel ontbreekt, dus de mail kon niet weg. Geef de link zelf door, hij
                  werkt zeven dagen.
                </p>
              </div>
            ) : (
              <p className="m-0 text-[13px] leading-[1.55] text-teal-soft">{done.message}</p>
            )}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}

export default InvitePanel
