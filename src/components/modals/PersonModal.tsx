'use client'

import { useEffect, useState } from 'react'

import { createPerson, deletePerson, updatePerson } from '@/app/actions/plan'
import { Button } from '@/components/ui/Button'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { Field, Input } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'
import { PALETTE, PERSON_COLORS } from '@/lib/design'

import { ERROR_PANEL, useAction } from './useAction'

export interface PersonModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Null opens the modal in create mode. */
  person: { id: string; name: string; color: string } | null
  onSaved?: (id: string) => void
}

export function PersonModal({ open, onOpenChange, person, onSaved }: PersonModalProps) {
  const confirm = useConfirm()

  const [name, setName] = useState('')
  const [color, setColor] = useState<string>(PERSON_COLORS[0])
  const [problem, setProblem] = useState<string | null>(null)

  const save = useAction(
    async (values: Record<string, unknown>) =>
      person ? updatePerson(person.id, values) : createPerson(values),
    {
      success: person ? 'Persoon bijgewerkt.' : 'Persoon toegevoegd.',
      onDone: (res) => {
        const id = res.id ?? person?.id
        if (id) onSaved?.(id)
        onOpenChange(false)
      },
    },
  )

  const remove = useAction(deletePerson, {
    success: 'Persoon verwijderd.',
    onDone: () => onOpenChange(false),
  })

  // Keyed on the id, not the object: a refresh in the background must not wipe
  // out what somebody is typing.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return
    setName(person?.name ?? '')
    setColor(person?.color ?? PERSON_COLORS[0])
    setProblem(null)
    save.clearError()
    remove.clearError()
  }, [open, person?.id, save.clearError, remove.clearError])

  const busy = save.pending || remove.pending
  const error = save.error ?? remove.error

  function submit() {
    if (name.trim().length < 1) {
      setProblem('Vul een naam in.')
      return
    }
    setProblem(null)
    void save.run({ name: name.trim(), color })
  }

  async function askDelete() {
    if (!person) return
    const yes = await confirm({
      title: 'Deze persoon verwijderen?',
      body: `${person.name} verdwijnt uit het huishouden. De cursussen blijven staan, alleen de koppeling aan die persoon verdwijnt.`,
      confirmLabel: 'Verwijderen',
    })
    if (!yes) return
    void remove.run(person.id)
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (busy) return
        onOpenChange(next)
      }}
      size="sm"
      eyebrow={person ? 'Persoon bewerken' : 'Nieuwe persoon'}
      title={person ? person.name : 'Wie volgt de cursussen?'}
      dismissable={!busy}
      footer={
        <>
          {person ? (
            <Button
              variant="danger"
              size="sm"
              className="mr-auto"
              disabled={busy}
              onClick={() => void askDelete()}
            >
              Verwijderen
            </Button>
          ) : null}

          <Button variant="ghost" size="sm" disabled={busy} onClick={() => onOpenChange(false)}>
            Annuleren
          </Button>

          <Button variant="primary" size="sm" loading={save.pending} onClick={submit}>
            {person ? 'Opslaan' : 'Toevoegen'}
          </Button>
        </>
      }
    >
      {error ? <div className={ERROR_PANEL}>{error}</div> : null}

      <div className="flex flex-col gap-[20px]">
        <Field label="Naam" required error={problem ?? undefined}>
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Roepnaam is genoeg"
            maxLength={60}
            autoComplete="off"
          />
        </Field>

        <div>
          <div className="mb-[10px] font-mono text-[10px] uppercase leading-none tracking-[0.12em] text-mute-3">
            Kleur
          </div>

          <div role="radiogroup" aria-label="Kleur" className="flex flex-wrap gap-[12px]">
            {PERSON_COLORS.map((option) => {
              const active = option === color
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={option}
                  onClick={() => setColor(option)}
                  className="size-[28px] shrink-0 cursor-pointer rounded-none border-0 p-0"
                  style={{
                    background: option,
                    outline: active ? `1px solid ${PALETTE.amber}` : 'none',
                    outlineOffset: active ? 3 : 0,
                  }}
                />
              )
            })}
          </div>

          <p className="m-0 mt-[12px] text-[12px] leading-[1.45] text-mute-3">
            De kleur komt terug op de tijdlijn en bij elke cursus van deze persoon.
          </p>
        </div>
      </div>
    </Modal>
  )
}

export default PersonModal
