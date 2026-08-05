'use client'

import { useEffect, useState } from 'react'

import { createRequirement, deleteRequirement, updateRequirement } from '@/app/actions/plan'
import { Button } from '@/components/ui/Button'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { Field, Input, Textarea } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import type { RequirementStatus } from '@/db/schema'
import { REQUIREMENT_STATUS } from '@/lib/design'
import type { PlanRequirement } from '@/lib/queries'

import { ERROR_PANEL, useAction } from './useAction'

export interface RequirementModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Null opens the modal in create mode. */
  requirement: PlanRequirement | null
  /** The goal a new eis lands under, and the fallback for an existing one. */
  goalId: string
  /** Every goal in the household, so an eis can be moved. */
  goals: { id: string; title: string }[]
  onSaved?: (id: string) => void
}

const STATUSES: RequirementStatus[] = ['none', 'risk', 'option', 'planned', 'self', 'covered']

const STATUS_OPTIONS = STATUSES.map((value) => ({
  value,
  label: REQUIREMENT_STATUS[value].label,
  color: REQUIREMENT_STATUS[value].dot,
}))

const isRequirementStatus = (value: string): value is RequirementStatus =>
  STATUSES.some((status) => status === value)

export function RequirementModal({
  open,
  onOpenChange,
  requirement,
  goalId,
  goals,
  onSaved,
}: RequirementModalProps) {
  const confirm = useConfirm()

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [goal, setGoal] = useState(goalId)
  const [status, setStatus] = useState<RequirementStatus>('none')
  const [problem, setProblem] = useState<{ title?: string; goal?: string }>({})

  const save = useAction(
    async (values: Record<string, unknown>) =>
      requirement ? updateRequirement(requirement.id, values) : createRequirement(values),
    {
      success: requirement ? 'Eis bijgewerkt.' : 'Eis toegevoegd.',
      onDone: (res) => {
        const id = res.id ?? requirement?.id
        if (id) onSaved?.(id)
        onOpenChange(false)
      },
    },
  )

  const remove = useAction(deleteRequirement, {
    success: 'Eis verwijderd.',
    onDone: () => onOpenChange(false),
  })

  // Keyed on the id, not the object: a refresh in the background must not wipe
  // out what somebody is typing.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return
    setTitle(requirement?.title ?? '')
    setDescription(requirement?.description ?? '')
    setGoal(requirement?.goalId ?? goalId)
    setStatus(requirement?.status ?? 'none')
    setProblem({})
    save.clearError()
    remove.clearError()
  }, [open, requirement?.id, goalId, save.clearError, remove.clearError])

  const busy = save.pending || remove.pending
  const error = save.error ?? remove.error
  const goalOptions = goals.map((item) => ({ value: item.id, label: item.title }))

  function submit() {
    const next: { title?: string; goal?: string } = {}
    if (title.trim().length < 2) next.title = 'Vul een titel in van minstens twee tekens.'
    if (!goal) next.goal = 'Kies een doel.'
    setProblem(next)
    if (Object.keys(next).length > 0) return

    void save.run({
      goalId: goal,
      title: title.trim(),
      description: description.trim(),
      status,
    })
  }

  async function askDelete() {
    if (!requirement) return
    const count = requirement.enrollments.length
    const yes = await confirm({
      title: 'Deze eis verwijderen?',
      body:
        count > 0
          ? `"${requirement.title}" gaat weg. De ${count} gekoppelde cursussen raken deze eis kwijt, maar blijven in je cursuslijst staan.`
          : `"${requirement.title}" gaat weg. Dat kun je niet terugdraaien.`,
      confirmLabel: 'Verwijderen',
    })
    if (!yes) return
    void remove.run(requirement.id)
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (busy) return
        onOpenChange(next)
      }}
      size="md"
      eyebrow={requirement ? 'Eis bewerken' : 'Nieuwe eis'}
      title={requirement ? requirement.title : 'Wat moet er gebeuren?'}
      description={
        requirement ? undefined : 'Een eis is een stap die af moet zijn voordat het doel klopt.'
      }
      dismissable={!busy}
      footer={
        <>
          {requirement ? (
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
            {requirement ? 'Opslaan' : 'Eis toevoegen'}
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
            placeholder="Bijvoorbeeld: theorie-examen halen"
            maxLength={160}
            autoComplete="off"
          />
        </Field>

        <Field label="Omschrijving" hint="Beschrijf hoe 'klaar' eruitziet.">
          <Textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Wanneer streep je dit af?"
            maxLength={1000}
            minRows={3}
          />
        </Field>

        <div className="grid grid-cols-1 gap-[18px] sm:grid-cols-2">
          <Field label="Doel" error={problem.goal} hint="Verplaatsen kan door een ander doel te kiezen.">
            <Select
              options={goalOptions}
              value={goal}
              onValueChange={setGoal}
              placeholder="Kies een doel"
            />
          </Field>

          <Field label="Status">
            <Select
              options={STATUS_OPTIONS}
              value={status}
              onValueChange={(value) => {
                if (isRequirementStatus(value)) setStatus(value)
              }}
            />
          </Field>
        </div>
      </div>
    </Modal>
  )
}

export default RequirementModal
