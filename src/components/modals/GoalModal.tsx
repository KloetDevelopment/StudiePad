'use client'

import { useEffect, useState } from 'react'

import { createGoal, deleteGoal, updateGoal } from '@/app/actions/plan'
import { Button } from '@/components/ui/Button'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { Field, Input, Textarea } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import type { GoalStatus } from '@/db/schema'
import { GOAL_STATUS, PALETTE } from '@/lib/design'
import type { PlanGoal } from '@/lib/queries'

import { ERROR_PANEL, useAction } from './useAction'

export interface GoalModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Null opens the modal in create mode. */
  goal: PlanGoal | null
  onSaved?: (id: string) => void
}

const STATUSES: GoalStatus[] = ['idea', 'later', 'active', 'done']

const STATUS_OPTIONS = STATUSES.map((value) => ({
  value,
  label: GOAL_STATUS[value].label,
  color: GOAL_STATUS[value].dot,
}))

const isGoalStatus = (value: string): value is GoalStatus =>
  STATUSES.some((status) => status === value)

const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/

export function GoalModal({ open, onOpenChange, goal, onSaved }: GoalModalProps) {
  const confirm = useConfirm()

  const [title, setTitle] = useState('')
  const [note, setNote] = useState('')
  const [targetDate, setTargetDate] = useState('')
  const [status, setStatus] = useState<GoalStatus>('active')
  const [isPrimary, setIsPrimary] = useState(false)
  const [problem, setProblem] = useState<{ title?: string; targetDate?: string }>({})

  const save = useAction(
    async (values: Record<string, unknown>) =>
      goal ? updateGoal(goal.id, values) : createGoal(values),
    {
      success: goal ? 'Doel bijgewerkt.' : 'Doel toegevoegd.',
      onDone: (res) => {
        const id = res.id ?? goal?.id
        if (id) onSaved?.(id)
        onOpenChange(false)
      },
    },
  )

  const remove = useAction(deleteGoal, {
    success: 'Doel verwijderd.',
    onDone: () => onOpenChange(false),
  })

  // Keyed on the id, not the object: a refresh in the background must not wipe
  // out what somebody is typing.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return
    setTitle(goal?.title ?? '')
    setNote(goal?.note ?? '')
    setTargetDate(goal?.targetDate ?? '')
    setStatus(goal?.status ?? 'active')
    setIsPrimary(goal?.isPrimary ?? false)
    setProblem({})
    save.clearError()
    remove.clearError()
  }, [open, goal?.id, save.clearError, remove.clearError])

  const busy = save.pending || remove.pending
  const error = save.error ?? remove.error

  function submit() {
    const next: { title?: string; targetDate?: string } = {}
    if (title.trim().length < 2) next.title = 'Vul een titel in van minstens twee tekens.'
    if (targetDate && (!DATE_SHAPE.test(targetDate) || Number.isNaN(Date.parse(targetDate)))) {
      next.targetDate = 'Dat is geen bestaande datum.'
    }
    setProblem(next)
    if (Object.keys(next).length > 0) return

    void save.run({
      title: title.trim(),
      note: note.trim(),
      targetDate,
      status,
      isPrimary,
    })
  }

  async function askDelete() {
    if (!goal) return
    const yes = await confirm({
      title: 'Dit doel verwijderen?',
      body: `"${goal.title}" gaat weg, samen met de ${goal.requirementCount} eisen eronder en de cursussen die aan die eisen hangen. De cursussen zelf blijven in je lijst staan.`,
      confirmLabel: 'Verwijderen',
    })
    if (!yes) return
    void remove.run(goal.id)
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (busy) return
        onOpenChange(next)
      }}
      size="md"
      eyebrow={goal ? 'Doel bewerken' : 'Nieuw doel'}
      title={goal ? goal.title : 'Waar werk je naartoe?'}
      dismissable={!busy}
      footer={
        <>
          {goal ? (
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
            {goal ? 'Opslaan' : 'Doel toevoegen'}
          </Button>
        </>
      }
    >
      {error ? <div className={ERROR_PANEL}>{error}</div> : null}

      <div className="flex flex-col gap-[18px]">
        <Field label="Titel" required error={problem.title}>
          <Input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Bijvoorbeeld: zeilbewijs halen"
            maxLength={120}
            autoComplete="off"
          />
        </Field>

        <Field label="Toelichting" hint="Waarom dit doel er is, in je eigen woorden.">
          <Textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Kort en concreet."
            maxLength={1000}
            minRows={3}
          />
        </Field>

        <div className="grid grid-cols-1 gap-[18px] sm:grid-cols-2">
          <Field
            label="Streefdatum"
            error={problem.targetDate}
            hint="Leeg laten kan. Zonder datum blijft het doel een idee."
          >
            <Input
              type="date"
              value={targetDate}
              onChange={(event) => setTargetDate(event.target.value)}
            />
          </Field>

          <Field label="Status">
            <Select
              options={STATUS_OPTIONS}
              value={status}
              onValueChange={(value) => {
                if (isGoalStatus(value)) setStatus(value)
              }}
            />
          </Field>
        </div>

        <div>
          <button
            type="button"
            role="checkbox"
            aria-checked={isPrimary}
            onClick={() => setIsPrimary((value) => !value)}
            className="inline-flex cursor-pointer items-center gap-[10px] rounded-none border-0 bg-transparent p-0 text-left focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-amber"
          >
            <span
              aria-hidden="true"
              className="block size-[16px] shrink-0 transition-colors duration-[160ms] ease-[var(--ease-out-quint)]"
              style={{
                background: isPrimary ? PALETTE.amber : 'transparent',
                border: `1px solid ${isPrimary ? PALETTE.amber : 'rgba(255,255,255,0.24)'}`,
              }}
            />
            <span className="text-[13.5px] leading-[1.4] text-ink-dim">Dit is het hoofddoel</span>
          </button>

          <p className="m-0 mt-[8px] text-[12px] leading-[1.45] text-mute-3">
            Het hoofddoel staat vooraan in de cockpit. Er kan er maar een zijn, dus een ander doel
            verliest die markering.
          </p>
        </div>
      </div>
    </Modal>
  )
}

export default GoalModal
