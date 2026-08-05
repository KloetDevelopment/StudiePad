'use client'

import { useEffect, useState } from 'react'

import { startMonitor } from '@/app/actions/monitors'
import { updateCourse } from '@/app/actions/plan'
import { Button } from '@/components/ui/Button'
import { Field, Input } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'
import { useToast } from '@/components/ui/Toast'
import type { PlanCourse } from '@/lib/queries'

export type AddWatchModalProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** De cursus die nog geen link heeft. */
  course: PlanCourse | null
}

export function AddWatchModal({ open, onOpenChange, course }: AddWatchModalProps) {
  const toast = useToast()
  const [url, setUrl] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setUrl(course?.url ?? '')
    setError(null)
  }, [open, course])

  async function save() {
    if (!course || saving) return

    const problem = checkUrl(url)
    if (problem) {
      setError(problem)
      return
    }

    setError(null)
    setSaving(true)

    const saved = await updateCourse(course.id, {
      title: course.title,
      provider: course.provider,
      url: url.trim(),
      location: course.location,
      priceCents: course.priceCents,
      priceNote: course.priceNote,
      startsOn: course.startsOn,
      dateNote: course.dateNote,
      durationDays: course.durationDays,
      availability: course.availability,
      summary: course.summary,
    })

    if (!saved.ok) {
      setSaving(false)
      setError(saved.error)
      return
    }

    const watched = await startMonitor({ courseId: course.id, intervalMinutes: 360 })
    setSaving(false)

    if (!watched.ok) {
      toast({ title: 'De link staat er, bewaken lukte niet', description: watched.error, tone: 'warn' })
      onOpenChange(false)
      return
    }

    toast({ title: 'De pagina wordt nu gelezen', description: course.title })
    onOpenChange(false)
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (saving) return
        onOpenChange(next)
      }}
      size="md"
      eyebrow="BEWAKEN"
      title={course ? course.title : 'Link toevoegen'}
      description="Zonder link valt er niets te lezen, dus deze cursus kan nog niet bewaakt worden."
      dismissable={!saving}
      hideClose={saving}
      footer={
        <>
          <Button variant="ghost" size="sm" disabled={saving} onClick={() => onOpenChange(false)}>
            Annuleren
          </Button>
          <Button variant="primary" size="sm" loading={saving} onClick={save}>
            Opslaan en bewaken
          </Button>
        </>
      }
    >
      <p className="m-0 mb-[20px] text-[13.5px] leading-[1.6] text-mute">
        Plak de link naar de pagina van de aanbieder zelf, dus de pagina waar de prijs, de datum en
        het aantal plekken op staan. Die pagina wordt daarna elke zes uur opnieuw gelezen.
      </p>

      <Field
        label="Link naar de cursuspagina"
        error={error}
        hint="Begin met https:// en gebruik geen zoekresultaat of overzichtspagina."
      >
        <Input
          type="url"
          value={url}
          autoFocus
          spellCheck={false}
          placeholder="https://"
          onChange={(event) => {
            setUrl(event.target.value)
            if (error) setError(null)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void save()
            }
          }}
        />
      </Field>
    </Modal>
  )
}

/** Geeft de klacht terug, of null als de link bruikbaar is. */
function checkUrl(value: string): string | null {
  const text = value.trim()
  if (!text) return 'Zet hier de link naar de cursuspagina.'

  let parsed: URL
  try {
    parsed = new URL(text)
  } catch {
    return 'Dat is geen geldige link. Plak hem in zijn geheel, inclusief https://.'
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return 'De link moet met http of https beginnen.'
  }
  if (!parsed.hostname.includes('.')) {
    return 'Er ontbreekt een domeinnaam in die link.'
  }
  return null
}

export default AddWatchModal
