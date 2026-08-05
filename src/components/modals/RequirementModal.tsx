'use client'

import { useEffect, useId, useMemo, useState } from 'react'

import { createRequirement, deleteRequirement, updateRequirement } from '@/app/actions/plan'
import { Button } from '@/components/ui/Button'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { Field, Input, Textarea, fieldLabelClass } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import type { RequirementStatus } from '@/db/schema'
import { PALETTE, REQUIREMENT_STATUS } from '@/lib/design'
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
  /** Everybody in the household. Each one can be put on this eis with an own status. */
  people: { id: string; name: string; color: string }[]
  onSaved?: (id: string) => void
}

type Person = { id: string; name: string; color: string }

const STATUSES: RequirementStatus[] = ['none', 'risk', 'option', 'planned', 'self', 'covered']

const STATUS_OPTIONS = STATUSES.map((value) => ({
  value,
  label: REQUIREMENT_STATUS[value].label,
  color: REQUIREMENT_STATUS[value].dot,
}))

const isRequirementStatus = (value: string): value is RequirementStatus =>
  STATUSES.some((status) => status === value)

/** Key of the row that stands in while nobody is assigned. */
const NOBODY = '__nobody__'

const cx = (...v: Array<string | false | null | undefined>) => v.filter(Boolean).join(' ')

export function RequirementModal({
  open,
  onOpenChange,
  requirement,
  goalId,
  goals,
  people,
  onSaved,
}: RequirementModalProps) {
  const confirm = useConfirm()
  const groupId = useId()

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [goal, setGoal] = useState(goalId)
  /** Only the people who are on the eis. Absent means the toggle is off. */
  const [picked, setPicked] = useState<Record<string, RequirementStatus>>({})
  /** Status of the eis itself while nobody is on it. */
  const [fallback, setFallback] = useState<RequirementStatus>('none')
  /** Notes already on the rows. They are not editable here, so they get carried. */
  const [notes, setNotes] = useState<Record<string, string | null>>({})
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

  /**
   * Everybody who may get a row: the household, plus anybody already on the eis
   * who is missing from that list. Somebody who is not in `people` would
   * otherwise be dropped without the user ever seeing them.
   */
  const rows = useMemo<Person[]>(() => {
    const map = new Map<string, Person>()
    for (const person of people) map.set(person.id, person)
    for (const a of requirement?.assignees ?? []) {
      if (!a.personId || map.has(a.personId)) continue
      map.set(a.personId, {
        id: a.personId,
        name: a.personName ?? 'Onbekend',
        color: a.personColor ?? PALETTE.ghost,
      })
    }
    return [...map.values()]
  }, [people, requirement])

  // Keyed on the id, not the object: a refresh in the background must not wipe
  // out what somebody is typing.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return
    setTitle(requirement?.title ?? '')
    setDescription(requirement?.description ?? '')
    setGoal(requirement?.goalId ?? goalId)

    const seeded: Record<string, RequirementStatus> = {}
    const seededNotes: Record<string, string | null> = {}
    let unassigned: RequirementStatus = 'none'

    for (const a of requirement?.assignees ?? []) {
      if (a.personId) {
        seeded[a.personId] = a.status
        seededNotes[a.personId] = a.note
      } else {
        unassigned = a.status
        seededNotes[NOBODY] = a.note
      }
    }

    setPicked(seeded)
    setNotes(seededNotes)
    setFallback(unassigned)
    setProblem({})
    save.clearError()
    remove.clearError()
  }, [open, requirement?.id, goalId, save.clearError, remove.clearError])

  const busy = save.pending || remove.pending
  const error = save.error ?? remove.error
  const goalOptions = goals.map((item) => ({ value: item.id, label: item.title }))

  const chosen = rows.filter((person) => picked[person.id] !== undefined)

  function toggle(person: Person) {
    setPicked((current) => {
      const next = { ...current }
      if (next[person.id] !== undefined) {
        delete next[person.id]
        return next
      }
      // De eerste die je aanvinkt neemt de stand van de eis zelf over. Anders
      // valt een eis die op gepland stond terug naar niets gepland zodra je
      // er een naam aan hangt.
      next[person.id] = Object.keys(current).length === 0 ? fallback : 'none'
      return next
    })
  }

  function setStatusFor(personId: string, status: RequirementStatus) {
    setPicked((current) => ({ ...current, [personId]: status }))
  }

  function submit() {
    const next: { title?: string; goal?: string } = {}
    if (title.trim().length < 2) next.title = 'Vul een titel in van minstens twee tekens.'
    if (!goal) next.goal = 'Kies een doel.'
    setProblem(next)
    if (Object.keys(next).length > 0) return

    // Always the full set. An empty array makes the action drop everybody and
    // leave one unassigned row behind, which is silent data loss.
    const assignees =
      chosen.length > 0
        ? chosen.map((person) => ({
            personId: person.id,
            status: picked[person.id],
            note: notes[person.id] ?? null,
          }))
        : [{ personId: null, status: fallback, note: notes[NOBODY] ?? null }]

    void save.run({
      goalId: goal,
      title: title.trim(),
      description: description.trim(),
      assignees,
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

        <Field label="Doel" error={problem.goal} hint="Verplaatsen kan door een ander doel te kiezen.">
          <Select
            options={goalOptions}
            value={goal}
            onValueChange={setGoal}
            placeholder="Kies een doel"
          />
        </Field>

        <div role="group" aria-labelledby={groupId} className="flex flex-col">
          <span id={groupId} className={cx(fieldLabelClass, 'mb-[8px]')}>
            Wie moet dit kunnen
          </span>

          <div className="border border-edge bg-card">
            {rows.length === 0 ? (
              <p className="m-0 px-[14px] py-[18px] text-center text-[12.5px] text-mute-3">
                Er staat nog niemand in dit huishouden.
              </p>
            ) : (
              rows.map((person) => {
                const status = picked[person.id]
                const on = status !== undefined

                return (
                  <div
                    key={person.id}
                    className="flex items-center gap-[12px] border-b border-edge px-[14px] py-[10px] last:border-b-0"
                  >
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      aria-label={`${person.name} moet dit kunnen`}
                      onClick={() => toggle(person)}
                      className={cx(
                        'block size-[16px] shrink-0 rounded-none border',
                        'transition-[background-color,border-color] duration-[140ms] ease-[var(--ease-out-quint)]',
                        on ? 'border-amber bg-amber' : 'border-edge-3 bg-transparent hover:border-edge-4',
                      )}
                    />

                    <button
                      type="button"
                      onClick={() => toggle(person)}
                      className="flex min-w-0 flex-1 items-center gap-[10px] text-left"
                    >
                      <span
                        aria-hidden="true"
                        className="block size-[8px] shrink-0"
                        style={{ background: person.color }}
                      />
                      <span
                        className={cx(
                          'truncate text-[13.5px] leading-[1.4]',
                          on ? 'text-ink' : 'text-mute-3',
                        )}
                      >
                        {person.name}
                      </span>
                    </button>

                    <div className="w-[164px] shrink-0 text-right">
                      {on ? (
                        <Select
                          options={STATUS_OPTIONS}
                          value={status}
                          aria-label={`Status van ${person.name}`}
                          onValueChange={(value) => {
                            if (isRequirementStatus(value)) setStatusFor(person.id, value)
                          }}
                        />
                      ) : (
                        <span className="font-mono text-[10px] uppercase leading-none tracking-[0.12em] text-mute-4">
                          Hoeft niet
                        </span>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>

          {chosen.length === 0 ? (
            <div className="mt-[12px]">
              <label
                htmlFor={`${groupId}-fallback`}
                className={cx(fieldLabelClass, 'mb-[8px] block')}
              >
                Nog niemand toegewezen
              </label>
              <Select
                id={`${groupId}-fallback`}
                options={STATUS_OPTIONS}
                value={fallback}
                onValueChange={(value) => {
                  if (isRequirementStatus(value)) setFallback(value)
                }}
              />
              <p className="mt-[6px] text-[12px] leading-[1.45] text-mute-3">
                Vink iemand aan zodra je weet wie dit moet doen. Tot die tijd houdt de eis zelf deze
                status.
              </p>
            </div>
          ) : (
            <p className="mt-[6px] text-[12px] leading-[1.45] text-mute-3">
              Iedereen die je aanvinkt houdt een eigen status bij. De eis staat pas op gedekt als ze
              er allemaal doorheen zijn.
            </p>
          )}
        </div>
      </div>
    </Modal>
  )
}

export default RequirementModal
