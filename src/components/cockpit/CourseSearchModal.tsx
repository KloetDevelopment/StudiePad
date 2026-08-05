'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { AnimatePresence, motion } from 'motion/react'

import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { useToast } from '@/components/ui/Toast'
import { adoptCourse, findCourses, type FoundCourse } from '@/app/actions/ai'
import { AVAILABILITY, coursePrice, courseWhen } from '@/lib/design'
import type { PlanRequirement } from '@/lib/queries'

export type CourseSearchModalProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  requirement: PlanRequirement | null
  goalTitle: string
  people: { id: string; name: string; color: string }[]
  defaultPersonId: string | null
}

export function CourseSearchModal({
  open,
  onOpenChange,
  requirement,
  goalTitle,
  people,
  defaultPersonId,
}: CourseSearchModalProps) {
  const router = useRouter()
  const toast = useToast()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<FoundCourse[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [personId, setPersonId] = useState<string>(defaultPersonId ?? 'none')
  const [searching, startSearch] = useTransition()
  const [adopting, setAdopting] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // A fresh requirement means a fresh search, so nothing stale is shown.
  useEffect(() => {
    if (!open) return
    setQuery(requirement ? suggestQuery(requirement, goalTitle) : '')
    setResults(null)
    setError(null)
    setPersonId(defaultPersonId ?? 'none')
    const t = setTimeout(() => inputRef.current?.focus(), 120)
    return () => clearTimeout(t)
  }, [open, requirement, goalTitle, defaultPersonId])

  function run() {
    if (query.trim().length < 3) {
      setError('Typ iets meer, dan wordt het zoeken beter.')
      return
    }
    setError(null)
    startSearch(async () => {
      const res = await findCourses({
        query: query.trim(),
        requirementId: requirement?.id ?? null,
        goalId: null,
        maxResults: 6,
      })
      if (res.ok) {
        setResults(res.data)
        if (res.data.length === 0) setError('Niets gevonden. Probeer andere woorden.')
      } else {
        setError(res.error)
        setResults(null)
      }
    })
  }

  async function adopt(course: FoundCourse, watch: boolean) {
    setAdopting(course.url)
    const res = await adoptCourse({
      requirementId: requirement?.id ?? null,
      personId: personId === 'none' ? null : personId,
      watch,
      course: {
        title: course.title,
        provider: course.provider,
        url: course.url,
        location: course.location,
        priceCents: course.priceCents,
        priceNote: course.priceNote,
        startsOn: course.startsOn,
        dateNote: course.dateNote,
        durationDays: course.durationDays,
        availability: course.availability,
        summary: course.summary,
      },
    })
    setAdopting(null)

    if (res.ok) {
      setResults((cur) => cur?.filter((c) => c.url !== course.url) ?? null)
      toast({
        title: watch ? 'Toegevoegd en in de gaten gehouden' : 'Toegevoegd aan je plan',
        description: course.title,
        tone: 'ok',
      })
      router.refresh()
    } else {
      toast({ title: 'Dat lukte niet', description: res.error, tone: 'bad' })
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      size="xl"
      eyebrow="CURSUS ZOEKEN"
      title={requirement ? requirement.title : 'Cursus zoeken'}
      description="Het model zoekt het web af naar cursussen die deze eis afdekken. Controleer de link altijd zelf voordat je boekt."
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap gap-3">
          <div className="flex min-w-[280px] flex-1 items-center gap-3.5 border border-edge-3 bg-field px-4">
            <span className="text-base text-mute-3">⌕</span>
            <Input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  run()
                }
              }}
              placeholder="Waar zoek je een cursus voor?"
              className="!border-0 !bg-transparent !px-0 !shadow-none"
            />
          </div>
          <Button variant="primary" size="lg" onClick={run} loading={searching}>
            Zoek het web af
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="font-mono text-[10px] tracking-[0.12em] text-mute-3">OP NAAM VAN</span>
          <div className="min-w-[200px]">
            <Select
              value={personId}
              onValueChange={setPersonId}
              options={[
                { value: 'none', label: 'Nog niemand' },
                ...people.map((p) => ({ value: p.id, label: p.name, color: p.color })),
              ]}
            />
          </div>
        </div>

        <AnimatePresence>
          {error && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <p className="border border-[rgba(212,97,74,0.4)] bg-[rgba(212,97,74,0.07)] px-4 py-3 text-[13px] text-rust-soft">
                {error}
              </p>
            </motion.div>
          )}
        </AnimatePresence>

        {searching && (
          <div className="grid gap-4 md:grid-cols-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="skeleton h-[168px] border border-edge" />
            ))}
          </div>
        )}

        {!searching && results && results.length > 0 && (
          <div className="grid gap-4 md:grid-cols-2">
            <AnimatePresence mode="popLayout">
              {results.map((c) => (
                <ResultCard
                  key={c.url}
                  course={c}
                  busy={adopting === c.url}
                  onAdopt={adopt}
                />
              ))}
            </AnimatePresence>
          </div>
        )}

        {!searching && !results && !error && (
          <p className="border border-dashed border-edge-2 px-5 py-8 text-center text-[13px] text-mute-2">
            Nog niets gezocht. Pas de zoekwoorden aan als het resultaat naast de plank ligt.
          </p>
        )}
      </div>
    </Modal>
  )
}

function ResultCard({
  course,
  busy,
  onAdopt,
}: {
  course: FoundCourse
  busy: boolean
  onAdopt: (course: FoundCourse, watch: boolean) => void
}) {
  const when = courseWhen(course.startsOn, course.dateNote)
  const avail = AVAILABILITY[course.availability]
  let host = course.url
  try {
    host = new URL(course.url).host.replace(/^www\./, '')
  } catch {
    /* keep the raw string when the URL will not parse */
  }

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 380, damping: 34 }}
      className="flex flex-col gap-3 border border-edge-2 bg-card p-[20px_22px]"
    >
      <div className="flex flex-col gap-1">
        <span className="text-[15px] font-semibold leading-[1.25] tracking-[-0.015em]">
          {course.title}
        </span>
        <span className="font-mono text-[10.5px] text-mute-2">
          {[course.provider, course.location].filter(Boolean).join(' · ') || host}
        </span>
      </div>

      <p className="text-[12.5px] text-mute text-pretty">{course.why}</p>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-[11.5px]">
        <span>{when.text}</span>
        <span>{coursePrice(course.priceCents, course.priceNote)}</span>
        <span className="inline-flex items-center gap-2" style={{ color: avail.fg }}>
          <span className="h-2 w-2" style={{ background: avail.dot }} />
          {avail.label}
        </span>
      </div>

      <div className="flex items-center gap-3">
        <span className="h-[3px] flex-1 bg-[rgba(255,255,255,0.08)]">
          <motion.span
            className="block h-full bg-amber"
            initial={{ scaleX: 0 }}
            animate={{ scaleX: Math.max(0.02, course.relevance) }}
            style={{ transformOrigin: 'left' }}
            transition={{ type: 'spring', stiffness: 140, damping: 24 }}
          />
        </span>
        <span className="tabular font-mono text-[10px] text-mute-3">
          {Math.round(course.relevance * 100)}%
        </span>
      </div>

      <div className="mt-1 flex flex-wrap items-center gap-2 border-t border-edge pt-3">
        <Button size="sm" variant="primary" loading={busy} onClick={() => onAdopt(course, false)}>
          Toevoegen
        </Button>
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => onAdopt(course, true)}>
          Toevoegen en bewaken
        </Button>
        <a
          href={course.url}
          target="_blank"
          rel="noreferrer noopener"
          className="ml-auto font-mono text-[10.5px] text-mute-3 hover:text-amber"
        >
          {host} ↗
        </a>
      </div>
    </motion.div>
  )
}

function suggestQuery(requirement: PlanRequirement, goalTitle: string): string {
  const base = requirement.title.toLowerCase()
  return `cursus ${base} (${goalTitle.toLowerCase()})`
}
