'use client'

import { useEffect, useState } from 'react'

import { unlinkCourse, updateEnrollment } from '@/app/actions/plan'
import { Button } from '@/components/ui/Button'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { Field, Textarea } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import type { EnrollmentState } from '@/db/schema'
import { ENROLLMENT_STATE, coursePrice, courseWhen } from '@/lib/design'
import type { PlanEnrollment } from '@/lib/queries'

import { ERROR_PANEL, useAction } from './useAction'

export interface EnrollmentModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The koppeling itself. The cursus is shown read only. */
  enrollment: PlanEnrollment
  requirementTitle: string
  people: { id: string; name: string; color: string }[]
  onSaved?: (id: string) => void
}

const STATES: EnrollmentState[] = ['option', 'planned', 'booked', 'waitlist', 'done']

const STATE_OPTIONS = STATES.map((value) => ({
  value,
  label: ENROLLMENT_STATE[value].label,
  color: ENROLLMENT_STATE[value].fg,
}))

const isEnrollmentState = (value: string): value is EnrollmentState =>
  STATES.some((state) => state === value)

const NOBODY = '__nobody__'

export function EnrollmentModal({
  open,
  onOpenChange,
  enrollment,
  requirementTitle,
  people,
  onSaved,
}: EnrollmentModalProps) {
  const confirm = useConfirm()

  const [personId, setPersonId] = useState<string | null>(null)
  const [state, setState] = useState<EnrollmentState>('option')
  const [note, setNote] = useState('')

  const save = useAction(
    async (values: Record<string, unknown>) => updateEnrollment(enrollment.id, values),
    {
      success: 'Koppeling bijgewerkt.',
      onDone: () => {
        onSaved?.(enrollment.id)
        onOpenChange(false)
      },
    },
  )

  const detach = useAction(unlinkCourse, {
    success: 'Cursus losgemaakt.',
    onDone: () => onOpenChange(false),
  })

  // Keyed on the id, not the object: a refresh in the background must not wipe
  // out what somebody is typing.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return
    setPersonId(enrollment.personId)
    setState(enrollment.state)
    setNote(enrollment.note ?? '')
    save.clearError()
    detach.clearError()
  }, [open, enrollment.id, save.clearError, detach.clearError])

  const busy = save.pending || detach.pending
  const error = save.error ?? detach.error
  const course = enrollment.course
  const when = courseWhen(course.startsOn, course.dateNote)

  function submit() {
    void save.run({ personId, state, note: note.trim() })
  }

  async function askDetach() {
    const yes = await confirm({
      title: 'Cursus losmaken van deze eis?',
      body: `"${course.title}" verdwijnt bij "${requirementTitle}". De cursus zelf blijft in je lijst staan en kun je later opnieuw koppelen.`,
      confirmLabel: 'Losmaken',
    })
    if (!yes) return
    void detach.run(enrollment.id)
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (busy) return
        onOpenChange(next)
      }}
      size="md"
      eyebrow={requirementTitle}
      title="Koppeling bewerken"
      dismissable={!busy}
      footer={
        <>
          <Button
            variant="danger"
            size="sm"
            className="mr-auto"
            disabled={busy}
            onClick={() => void askDetach()}
          >
            Losmaken
          </Button>

          <Button variant="ghost" size="sm" disabled={busy} onClick={() => onOpenChange(false)}>
            Annuleren
          </Button>

          <Button variant="primary" size="sm" loading={save.pending} onClick={submit}>
            Opslaan
          </Button>
        </>
      }
    >
      {error ? <div className={ERROR_PANEL}>{error}</div> : null}

      <div className="mb-[20px] border border-edge bg-card px-[16px] py-[14px]">
        <div className="font-mono text-[10px] uppercase leading-none tracking-[0.12em] text-mute-3">
          Cursus
        </div>

        <div className="mt-[9px] text-[14px] leading-[1.35] text-ink">{course.title}</div>

        {course.provider || course.location ? (
          <div className="mt-[5px] text-[12.5px] leading-[1.4] text-mute">
            {[course.provider, course.location].filter(Boolean).join(', ')}
          </div>
        ) : null}

        <div className="mt-[12px] flex flex-wrap items-center gap-x-[22px] gap-y-[8px]">
          <span className="tabular font-mono text-[11px] leading-none text-mute-2">
            {when.text}
          </span>
          <span className="tabular font-mono text-[11px] leading-none text-ink-dim">
            {coursePrice(course.priceCents, course.priceNote)}
          </span>
          {course.url ? (
            <a
              href={course.url}
              target="_blank"
              rel="noopener noreferrer"
              className="truncate-url max-w-[220px] font-mono text-[11px] leading-none text-mute-3 hover:text-amber"
            >
              pagina openen
            </a>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col gap-[18px]">
        <div className="grid grid-cols-1 gap-[18px] sm:grid-cols-2">
          <Field label="Voor wie">
            <Select
              options={[
                { value: NOBODY, label: 'Nog niet bekend' },
                ...people.map((person) => ({
                  value: person.id,
                  label: person.name,
                  color: person.color,
                })),
              ]}
              value={personId ?? NOBODY}
              onValueChange={(value) => setPersonId(value === NOBODY ? null : value)}
            />
          </Field>

          <Field label="Stand van zaken">
            <Select
              options={STATE_OPTIONS}
              value={state}
              onValueChange={(value) => {
                if (isEnrollmentState(value)) setState(value)
              }}
            />
          </Field>
        </div>

        <Field label="Notitie" hint="Bijvoorbeeld een inschrijfnummer of een afspraak.">
          <Textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Alleen voor jezelf."
            maxLength={300}
            minRows={3}
          />
        </Field>
      </div>
    </Modal>
  )
}

export default EnrollmentModal
