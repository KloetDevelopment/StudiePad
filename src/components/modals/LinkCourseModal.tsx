'use client'

import { useEffect, useMemo, useState } from 'react'

import { linkCourse } from '@/app/actions/plan'
import { Button } from '@/components/ui/Button'
import { Chip } from '@/components/ui/Chip'
import { Field, Input } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import type { EnrollmentState } from '@/db/schema'
import { ENROLLMENT_STATE, PALETTE, coursePrice, courseWhen } from '@/lib/design'
import type { PlanCourse, PlanRequirement } from '@/lib/queries'

import { ERROR_PANEL, useAction } from './useAction'

export interface LinkCourseModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  requirement: PlanRequirement
  /** Every cursus in the household, linked ones included. */
  courses: PlanCourse[]
  people: { id: string; name: string; color: string }[]
  /** Closes this modal and opens the cursus form. */
  onCreateNew: () => void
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

const cx = (...values: Array<string | false | null | undefined>) =>
  values.filter(Boolean).join(' ')

export function LinkCourseModal({
  open,
  onOpenChange,
  requirement,
  courses,
  people,
  onCreateNew,
  onSaved,
}: LinkCourseModalProps) {
  const [query, setQuery] = useState('')
  const [courseId, setCourseId] = useState<string | null>(null)
  const [personId, setPersonId] = useState<string | null>(null)
  const [state, setState] = useState<EnrollmentState>('option')
  const [problem, setProblem] = useState<string | null>(null)

  const link = useAction(linkCourse, {
    success: 'Cursus gekoppeld.',
    onDone: (res) => {
      if (res.id) onSaved?.(res.id)
      onOpenChange(false)
    },
  })

  useEffect(() => {
    if (!open) return
    setQuery('')
    setCourseId(null)
    setPersonId(null)
    setState('option')
    setProblem(null)
    link.clearError()
  }, [open, requirement.id, link.clearError])

  const taken = useMemo(
    () => new Set(requirement.enrollments.map((item) => item.course.id)),
    [requirement.enrollments],
  )

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return courses
    return courses.filter((course) =>
      [course.title, course.provider, course.location]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(needle),
    )
  }, [courses, query])

  function submit() {
    if (!courseId) {
      setProblem('Kies eerst een cursus uit de lijst.')
      return
    }
    setProblem(null)
    void link.run({
      requirementId: requirement.id,
      courseId,
      personId,
      state,
      note: null,
    })
  }

  const empty = courses.length === 0

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (link.pending) return
        onOpenChange(next)
      }}
      size="lg"
      eyebrow="Cursus koppelen"
      title={requirement.title}
      description="Kies iets uit je eigen lijst, of maak een nieuwe cursus aan."
      dismissable={!link.pending}
      footer={
        <>
          <Button
            variant="secondary"
            size="sm"
            className="mr-auto"
            disabled={link.pending}
            onClick={() => {
              onOpenChange(false)
              onCreateNew()
            }}
          >
            Nieuwe cursus
          </Button>

          <Button
            variant="ghost"
            size="sm"
            disabled={link.pending}
            onClick={() => onOpenChange(false)}
          >
            Annuleren
          </Button>

          <Button
            variant="primary"
            size="sm"
            loading={link.pending}
            disabled={empty}
            onClick={submit}
          >
            Koppelen
          </Button>
        </>
      }
    >
      {link.error ? <div className={ERROR_PANEL}>{link.error}</div> : null}

      {empty ? (
        <div className="border border-edge bg-card px-[20px] py-[26px] text-center">
          <p className="m-0 text-[13.5px] leading-[1.5] text-ink-dim">
            Je hebt nog geen cursussen staan.
          </p>
          <p className="m-0 mt-[8px] text-[12.5px] leading-[1.5] text-mute-3">
            Voeg er een toe met de knop Nieuwe cursus, hieronder links.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-[18px]">
          <Field label="Zoeken" error={problem ?? undefined}>
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Zoek in je cursussen"
              autoComplete="off"
            />
          </Field>

          <div className="max-h-[320px] overflow-y-auto border border-edge bg-card">
            {shown.length === 0 ? (
              <p className="m-0 px-[16px] py-[22px] text-center text-[13px] text-mute-3">
                Niets gevonden voor die zoekterm.
              </p>
            ) : (
              shown.map((course) => {
                const already = taken.has(course.id)
                const selected = courseId === course.id
                const when = courseWhen(course.startsOn, course.dateNote)

                return (
                  <button
                    key={course.id}
                    type="button"
                    disabled={already}
                    aria-pressed={selected}
                    onClick={() => {
                      setCourseId(course.id)
                      setProblem(null)
                    }}
                    className={cx(
                      'flex w-full items-start gap-[14px] rounded-none border-0 border-b border-edge px-[16px] py-[12px] text-left last:border-b-0',
                      'transition-colors duration-[140ms] ease-[var(--ease-out-quint)]',
                      already
                        ? 'cursor-not-allowed bg-transparent opacity-45'
                        : 'cursor-pointer bg-transparent hover:bg-[rgba(255,255,255,0.03)]',
                      selected && 'bg-chip hover:bg-chip',
                      'focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-amber',
                    )}
                    style={selected ? { boxShadow: 'inset 2px 0 0 0 #e0a458' } : undefined}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] leading-[1.35] text-ink">
                        {course.title}
                      </span>
                      <span className="mt-[5px] block truncate font-mono text-[10px] uppercase leading-none tracking-[0.12em] text-mute-3">
                        {[course.provider, course.location].filter(Boolean).join(' / ') ||
                          'geen aanbieder'}
                      </span>
                    </span>

                    {already ? (
                      <Chip color={PALETTE.mute} tone="outline" className="mt-[1px] shrink-0">
                        staat er al
                      </Chip>
                    ) : null}

                    <span className="shrink-0 text-right">
                      <span
                        className={cx(
                          'tabular block font-mono text-[11px] leading-none',
                          when.exact ? 'text-mute-2' : 'text-mute-3',
                        )}
                      >
                        {when.text}
                      </span>
                      <span className="tabular mt-[6px] block font-mono text-[11px] leading-none text-ink-dim">
                        {coursePrice(course.priceCents, course.priceNote)}
                      </span>
                    </span>
                  </button>
                )
              })
            )}
          </div>

          <div className="grid grid-cols-1 gap-[18px] sm:grid-cols-2">
            <Field label="Voor wie" hint="Kan later nog veranderen.">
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
        </div>
      )}
    </Modal>
  )
}

export default LinkCourseModal
