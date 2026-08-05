'use client'

import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useMemo, useState, type FormEvent, type RefObject } from 'react'

import { adoptCourse, findCourses, type FoundCourse } from '@/app/actions/ai'
import { Button } from '@/components/ui/Button'
import { Select, type SelectOption } from '@/components/ui/Select'
import { useToast } from '@/components/ui/Toast'
import { AVAILABILITY, REQUIREMENT_STATUS, coursePrice, courseWhen } from '@/lib/design'
import type { Plan } from '@/lib/queries'

/** Radix wil een waarde die geen lege string is, vandaar deze sleutel voor null. */
const NO_LINK = 'geen'

export type SearchPanelProps = {
  plan: Plan
  aiOn: boolean
  personId: string | null
  query: string
  onQueryChange: (value: string) => void
  inputRef: RefObject<HTMLInputElement | null>
}

export function SearchPanel({
  plan,
  aiOn,
  personId,
  query,
  onQueryChange,
  inputRef,
}: SearchPanelProps) {
  const toast = useToast()
  const reduce = useReducedMotion()

  const [results, setResults] = useState<FoundCourse[]>([])
  const [pending, setPending] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  /** Per gevonden cursus: aan welke eis hij komt te hangen. */
  const [links, setLinks] = useState<Record<string, string>>({})
  /** De knop die nu draait, als `url|watch`. */
  const [busy, setBusy] = useState<string | null>(null)

  const options = useMemo<SelectOption[]>(() => {
    const out: SelectOption[] = [{ value: NO_LINK, label: 'Nog niet koppelen' }]
    for (const goal of plan.goals) {
      if (goal.requirements.length === 0) continue
      out.push({ value: `doel:${goal.id}`, label: goal.title.toUpperCase(), disabled: true })
      for (const req of goal.requirements) {
        out.push({
          value: req.id,
          label: req.title,
          color: REQUIREMENT_STATUS[req.status].dot,
        })
      }
    }
    return out
  }, [plan])

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!aiOn || pending) return

    const text = query.trim()
    if (text.length < 3) {
      setNote('Typ iets meer, dan wordt het zoeken beter.')
      return
    }

    setNote(null)
    setPending(true)
    const res = await findCourses({
      query: text,
      requirementId: null,
      goalId: null,
      maxResults: 6,
    })
    setPending(false)

    if (!res.ok) {
      setResults([])
      setNote(res.error)
      toast({ title: 'Zoeken lukte niet', description: res.error, tone: 'bad' })
      return
    }

    setResults(res.data)
    if (res.data.length === 0) {
      setNote('Hier kwam niets uit. Probeer andere woorden, of noem een plaats.')
    }
  }

  async function adopt(found: FoundCourse, watch: boolean) {
    const key = `${found.url}|${watch}`
    if (busy) return
    setBusy(key)

    const picked = links[found.url] ?? NO_LINK
    const res = await adoptCourse({
      requirementId: picked === NO_LINK ? null : picked,
      personId,
      watch,
      course: {
        title: found.title,
        provider: found.provider,
        url: found.url,
        location: found.location,
        priceCents: found.priceCents,
        priceNote: found.priceNote,
        startsOn: found.startsOn,
        dateNote: found.dateNote,
        durationDays: found.durationDays,
        availability: found.availability,
        summary: found.summary,
      },
    })
    setBusy(null)

    if (!res.ok) {
      toast({ title: 'Toevoegen lukte niet', description: res.error, tone: 'bad' })
      return
    }

    setResults((list) => list.filter((item) => item.url !== found.url))
    toast({
      title: watch ? 'Toegevoegd, de pagina wordt nu gelezen' : 'Toegevoegd aan het plan',
      description: found.title,
      tone: 'ok',
    })
  }

  return (
    <section className="w-full max-w-[900px]">
      <form onSubmit={onSubmit} className="flex items-stretch" style={{ opacity: aiOn ? 1 : 0.55 }}>
        <div className="flex min-w-0 flex-1 items-center gap-[12px] border border-[rgba(255,255,255,0.14)] bg-field px-[16px]">
          <span aria-hidden="true" className="font-mono text-[16px] leading-none text-mute-3">
            &#8981;
          </span>
          <input
            ref={inputRef}
            type="text"
            value={query}
            disabled={!aiOn}
            maxLength={300}
            autoComplete="off"
            aria-label="Zoekvraag"
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Waar zoek je een cursus voor?"
            className="w-full min-w-0 border-0 bg-transparent py-[14px] text-[15px] leading-[1.4] text-ink outline-none placeholder:text-mute-3 disabled:cursor-not-allowed"
          />
        </div>

        <Button
          type="submit"
          variant="primary"
          size="md"
          loading={pending}
          disabled={!aiOn}
          className="shrink-0 text-[13px] font-semibold"
          style={{ paddingLeft: 26, paddingRight: 26, marginLeft: -1 }}
        >
          Zoek het web af
        </Button>
      </form>

      {!aiOn ? (
        <p className="mt-[12px] text-[13px] leading-[1.6] text-mute">
          De OpenAI-sleutel staat niet in de omgeving, dus er kan nu niets gezocht worden. Zet
          OPENAI_API_KEY klaar en herstart de app.
        </p>
      ) : note ? (
        <p className="mt-[12px] text-[13px] leading-[1.6] text-rust-soft">{note}</p>
      ) : null}

      {pending ? (
        <div className="mt-[24px] grid grid-cols-1 gap-[16px] min-[900px]:grid-cols-2">
          <div className="skeleton h-[228px] border border-edge" />
          <div className="skeleton h-[228px] border border-edge" />
          <div className="skeleton h-[228px] border border-edge" />
        </div>
      ) : null}

      {!pending && results.length > 0 ? (
        <div className="mt-[24px] grid grid-cols-1 items-start gap-[16px] min-[900px]:grid-cols-2">
          <AnimatePresence initial={false} mode="popLayout">
            {results.map((found) => (
              <ResultCard
                key={found.url}
                found={found}
                options={options}
                picked={links[found.url] ?? NO_LINK}
                onPick={(value) => setLinks((prev) => ({ ...prev, [found.url]: value }))}
                busy={busy}
                reduce={Boolean(reduce)}
                onAdopt={adopt}
              />
            ))}
          </AnimatePresence>
        </div>
      ) : null}
    </section>
  )
}

/* ------------------------------------------------------------------ kaart -- */

function ResultCard({
  found,
  options,
  picked,
  onPick,
  busy,
  reduce,
  onAdopt,
}: {
  found: FoundCourse
  options: SelectOption[]
  picked: string
  onPick: (value: string) => void
  busy: string | null
  reduce: boolean
  onAdopt: (found: FoundCourse, watch: boolean) => void
}) {
  const when = courseWhen(found.startsOn, found.dateNote)
  const price = coursePrice(found.priceCents, found.priceNote)
  const seats = AVAILABILITY[found.availability]
  const pct = Math.round(Math.max(0, Math.min(1, found.relevance)) * 100)

  return (
    <motion.article
      layout
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 10 }}
      animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0 }}
      exit={
        reduce
          ? { opacity: 0, transition: { duration: 0.16 } }
          : { opacity: 0, scale: 0.97, transition: { duration: 0.2, ease: [0.4, 0, 1, 1] } }
      }
      transition={
        reduce ? { duration: 0.18 } : { type: 'spring', stiffness: 400, damping: 34, mass: 0.7 }
      }
      className="flex flex-col gap-[14px] border border-edge bg-row p-[20px]"
    >
      <div>
        <h3 className="m-0 font-display text-[15px] font-semibold leading-[1.3] tracking-[-0.02em] text-ink">
          {found.title}
        </h3>
        <div className="mt-[6px] text-[12.5px] leading-[1.4] text-mute-3">
          {[found.provider, found.location].filter(Boolean).join(' · ') || 'aanbieder onbekend'}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-[18px] gap-y-[8px]">
        <span
          className="font-mono text-[12px] text-ink-dim"
          style={{ opacity: when.exact ? 1 : 0.75 }}
        >
          {when.text}
        </span>
        <span className="font-mono text-[12px] text-ink-dim">{price}</span>
        <span className="inline-flex items-center gap-[8px] text-[12.5px]" style={{ color: seats.fg }}>
          <span
            aria-hidden="true"
            className="block size-[8px] shrink-0"
            style={{
              background: seats.dot,
              border: seats.dot === 'transparent' ? '1px solid rgba(255,255,255,0.28)' : undefined,
            }}
          />
          {seats.label}
        </span>
      </div>

      {found.why ? (
        <p className="m-0 text-[13px] leading-[1.55] text-mute">{found.why}</p>
      ) : null}

      <div>
        <div className="h-[3px] w-full bg-[rgba(255,255,255,0.08)]">
          <motion.div
            className="h-full bg-amber"
            initial={reduce ? false : { width: 0 }}
            animate={{ width: `${pct}%` }}
            transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
          />
        </div>
        <div className="mt-[7px] flex items-center justify-between gap-[12px]">
          <a
            href={found.url}
            target="_blank"
            rel="noreferrer noopener"
            className="truncate-url min-w-0 font-mono text-[11px] text-mute-3 hover:text-amber"
          >
            {hostOf(found.url)}
          </a>
          <span className="tabular shrink-0 font-mono text-[10px] uppercase tracking-[0.12em] text-mute-3">
            {pct}% match
          </span>
        </div>
      </div>

      <Select
        options={options}
        value={picked}
        onValueChange={onPick}
        aria-label="Koppelen aan een eis"
        className="py-[9px] text-[13px]"
      />

      <div className="flex flex-wrap items-center gap-[8px]">
        <Button
          variant="primary"
          size="sm"
          loading={busy === `${found.url}|false`}
          disabled={busy !== null && busy !== `${found.url}|false`}
          onClick={() => onAdopt(found, false)}
        >
          Toevoegen
        </Button>
        <Button
          variant="secondary"
          size="sm"
          loading={busy === `${found.url}|true`}
          disabled={busy !== null && busy !== `${found.url}|true`}
          onClick={() => onAdopt(found, true)}
        >
          Toevoegen en bewaken
        </Button>
      </div>
    </motion.article>
  )
}

function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return url
  }
}

export default SearchPanel
