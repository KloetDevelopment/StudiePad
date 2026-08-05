'use client'

import { useEffect, useState } from 'react'

import { createCourse, deleteCourse, updateCourse } from '@/app/actions/plan'
import { Button } from '@/components/ui/Button'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { Field, Input, MoneyInput, Textarea } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import type { Availability } from '@/db/schema'
import { AVAILABILITY } from '@/lib/design'
import type { PlanCourse } from '@/lib/queries'

import { ERROR_PANEL, useAction } from './useAction'

/** Enough to hang a brand new course straight onto an eis. */
export interface CourseLink {
  requirementId: string
  personId: string | null
  state: string
}

export interface CourseModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Null opens the modal in create mode. */
  course: PlanCourse | null
  /** Only used when creating: the eis the new cursus gets attached to. */
  link?: CourseLink | null
  people: { id: string; name: string; color: string }[]
  onSaved?: (id: string) => void
}

const AVAILABILITIES: Availability[] = [
  'unknown',
  'open',
  'limited',
  'full',
  'waitlist',
  'unpublished',
]

const AVAILABILITY_OPTIONS = AVAILABILITIES.map((value) => ({
  value,
  label: AVAILABILITY[value].label,
  color: AVAILABILITY[value].dot,
}))

const isAvailability = (value: string): value is Availability =>
  AVAILABILITIES.some((item) => item === value)

const NOBODY = '__nobody__'
const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/

function badUrl(value: string): boolean {
  if (!value) return false
  try {
    const parsed = new URL(value)
    return parsed.protocol !== 'http:' && parsed.protocol !== 'https:'
  } catch {
    return true
  }
}

function toWholeNumber(value: string): number | null {
  const text = value.trim()
  if (!text) return null
  const parsed = Number(text)
  return Number.isInteger(parsed) ? parsed : null
}

type Problem = {
  title?: string
  url?: string
  startsOn?: string
  durationDays?: string
}

export function CourseModal({
  open,
  onOpenChange,
  course,
  link,
  people,
  onSaved,
}: CourseModalProps) {
  const confirm = useConfirm()

  const [title, setTitle] = useState('')
  const [provider, setProvider] = useState('')
  const [location, setLocation] = useState('')
  const [url, setUrl] = useState('')
  const [priceCents, setPriceCents] = useState<number | null>(null)
  const [priceNote, setPriceNote] = useState('')
  const [startsOn, setStartsOn] = useState('')
  const [dateNote, setDateNote] = useState('')
  const [durationDays, setDurationDays] = useState('')
  const [availability, setAvailability] = useState<Availability>('unknown')
  const [summary, setSummary] = useState('')
  const [personId, setPersonId] = useState<string | null>(null)
  const [problem, setProblem] = useState<Problem>({})
  // Remounts the money field, which is uncontrolled so typing stays smooth.
  const [moneyKey, setMoneyKey] = useState(0)

  const attaching = !course && !!link

  const save = useAction(
    async (values: Record<string, unknown>) =>
      course
        ? updateCourse(course.id, values)
        : createCourse(values, link ? { ...link, personId } : undefined),
    {
      success: course ? 'Cursus bijgewerkt.' : 'Cursus toegevoegd.',
      onDone: (res) => {
        const id = 'data' in res ? res.data.courseId : (res.id ?? course?.id)
        if (id) onSaved?.(id)
        onOpenChange(false)
      },
    },
  )

  const remove = useAction(deleteCourse, {
    success: 'Cursus verwijderd.',
    onDone: () => onOpenChange(false),
  })

  // Keyed on the id, not the object: a refresh in the background must not wipe
  // out what somebody is typing.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return
    setTitle(course?.title ?? '')
    setProvider(course?.provider ?? '')
    setLocation(course?.location ?? '')
    setUrl(course?.url ?? '')
    setPriceCents(course?.priceCents ?? null)
    setPriceNote(course?.priceNote ?? '')
    setStartsOn(course?.startsOn ?? '')
    setDateNote(course?.dateNote ?? '')
    setDurationDays(course?.durationDays != null ? String(course.durationDays) : '')
    setAvailability(course?.availability ?? 'unknown')
    setSummary(course?.summary ?? '')
    setPersonId(link?.personId ?? null)
    setProblem({})
    setMoneyKey((value) => value + 1)
    save.clearError()
    remove.clearError()
  }, [
    open,
    course?.id,
    link?.requirementId,
    link?.personId,
    save.clearError,
    remove.clearError,
  ])

  const busy = save.pending || remove.pending
  const error = save.error ?? remove.error

  function handleCents(next: number | null) {
    setPriceCents(next)
    if (next != null && priceNote) setPriceNote('')
  }

  function handlePriceNote(next: string) {
    setPriceNote(next)
    if (next.trim() && priceCents != null) {
      setPriceCents(null)
      setMoneyKey((value) => value + 1)
    }
  }

  function submit() {
    const days = toWholeNumber(durationDays)
    const next: Problem = {}

    if (title.trim().length < 2) next.title = 'Vul een titel in van minstens twee tekens.'
    if (badUrl(url.trim())) next.url = 'Dat is geen geldige link. Begin met http of https.'
    if (startsOn && (!DATE_SHAPE.test(startsOn) || Number.isNaN(Date.parse(startsOn)))) {
      next.startsOn = 'Dat is geen bestaande datum.'
    }
    if (durationDays.trim() && (days === null || days < 0 || days > 365)) {
      next.durationDays = 'Vul een heel aantal dagen in, tussen 0 en 365.'
    }

    setProblem(next)
    if (Object.keys(next).length > 0) return

    void save.run({
      title: title.trim(),
      provider: provider.trim(),
      url: url.trim() || null,
      location: location.trim(),
      priceCents,
      priceNote: priceNote.trim(),
      startsOn,
      dateNote: dateNote.trim(),
      durationDays: days,
      availability,
      summary: summary.trim(),
    })
  }

  async function askDelete() {
    if (!course) return
    const yes = await confirm({
      title: 'Deze cursus verwijderen?',
      body:
        course.usedBy > 0
          ? `"${course.title}" staat bij ${course.usedBy} ${course.usedBy === 1 ? 'eis' : 'eisen'}. Die koppelingen verdwijnen mee, en de bewaking van deze pagina stopt.`
          : `"${course.title}" gaat weg, samen met de bewaking van deze pagina.`,
      confirmLabel: 'Verwijderen',
    })
    if (!yes) return
    void remove.run(course.id)
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (busy) return
        onOpenChange(next)
      }}
      size="lg"
      eyebrow={course ? 'Cursus bewerken' : 'Nieuwe cursus'}
      title={course ? course.title : 'Welke cursus is dit?'}
      description={
        attaching ? 'De cursus wordt meteen aan de eis gekoppeld.' : undefined
      }
      dismissable={!busy}
      footer={
        <>
          {course ? (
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
            {course ? 'Opslaan' : 'Cursus opslaan'}
          </Button>
        </>
      }
    >
      {error ? <div className={ERROR_PANEL}>{error}</div> : null}

      <div className="grid grid-cols-1 gap-x-[16px] gap-y-[18px] sm:grid-cols-2">
        <Field className="sm:col-span-2" label="Titel" required error={problem.title}>
          <Input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Naam zoals de aanbieder hem noemt"
            maxLength={200}
            autoComplete="off"
          />
        </Field>

        <Field label="Aanbieder">
          <Input
            value={provider}
            onChange={(event) => setProvider(event.target.value)}
            placeholder="Wie geeft de cursus"
            maxLength={120}
            autoComplete="off"
          />
        </Field>

        <Field label="Plaats">
          <Input
            value={location}
            onChange={(event) => setLocation(event.target.value)}
            placeholder="Waar het gebeurt"
            maxLength={120}
            autoComplete="off"
          />
        </Field>

        <Field
          className="sm:col-span-2"
          label="Link"
          error={problem.url}
          hint="Met een link kan de bewaking de pagina in de gaten houden."
        >
          <Input
            type="url"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
          />
        </Field>

        <Field label="Prijs">
          <MoneyInput
            key={moneyKey}
            defaultCents={priceCents}
            onCentsChange={handleCents}
            placeholder="0,00"
          />
        </Field>

        <Field label="Of, als er geen bedrag staat">
          <Input
            value={priceNote}
            onChange={(event) => handlePriceNote(event.target.value)}
            placeholder="op aanvraag"
            maxLength={80}
            autoComplete="off"
          />
        </Field>

        <p className="m-0 -mt-[6px] text-[12px] leading-[1.45] text-mute-3 sm:col-span-2">
          Een bedrag en een notitie sluiten elkaar uit. Wat je als laatste invult, blijft staan.
        </p>

        <Field label="Startdatum" error={problem.startsOn}>
          <Input
            type="date"
            value={startsOn}
            onChange={(event) => setStartsOn(event.target.value)}
          />
        </Field>

        <Field
          label="Datumnotitie"
          hint="Gebruik dit als de aanbieder alleen een maand noemt."
        >
          <Input
            value={dateNote}
            onChange={(event) => setDateNote(event.target.value)}
            placeholder="2027-04 of datum onbekend"
            maxLength={80}
            autoComplete="off"
          />
        </Field>

        <Field label="Aantal dagen" error={problem.durationDays}>
          <Input
            type="number"
            min={0}
            max={365}
            step={1}
            value={durationDays}
            onChange={(event) => setDurationDays(event.target.value)}
            placeholder="1"
            inputMode="numeric"
          />
        </Field>

        <Field label="Beschikbaarheid">
          <Select
            options={AVAILABILITY_OPTIONS}
            value={availability}
            onValueChange={(value) => {
              if (isAvailability(value)) setAvailability(value)
            }}
          />
        </Field>

        {attaching ? (
          <Field className="sm:col-span-2" label="Voor wie" hint="Kan later nog veranderen.">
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
        ) : null}

        <Field className="sm:col-span-2" label="Samenvatting">
          <Textarea
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
            placeholder="Wat je moet weten voordat je boekt."
            maxLength={600}
            minRows={3}
          />
        </Field>
      </div>
    </Modal>
  )
}

export default CourseModal
