'use client'

import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useRouter } from 'next/navigation'
import { useMemo, useState, useTransition } from 'react'

import { deleteCourse } from '@/app/actions/plan'
import { CourseModal } from '@/components/modals'
import { Button } from '@/components/ui/Button'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { Input } from '@/components/ui/Field'
import { useToast } from '@/components/ui/Toast'
import { money } from '@/lib/design'

import { COURSE_COLS, CourseRow, type LibraryCourse } from './CourseRow'

export type { LibraryCourse }

type FilterKey = 'alles' | 'ongebruikt' | 'bewaakt'

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'alles', label: 'Alles' },
  { key: 'ongebruikt', label: 'Ongebruikt' },
  { key: 'bewaakt', label: 'Bewaakt' },
]

export type CourseLibraryProps = {
  courses: LibraryCourse[]
  people: { id: string; name: string; color: string }[]
}

export function CourseLibrary({ courses, people }: CourseLibraryProps) {
  const confirm = useConfirm()
  const toast = useToast()
  const router = useRouter()
  const reduce = useReducedMotion()

  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<FilterKey>('alles')
  // De cursus blijft na het sluiten staan, zodat de uitgaande animatie zijn
  // titel nog heeft.
  const [editing, setEditing] = useState<LibraryCourse | null>(null)
  const [editOpen, setEditOpen] = useState(false)
  /** Al weg op de server, maar nog even hier voor de uitgaande animatie. */
  const [gone, setGone] = useState<string[]>([])
  const [bulkPending, startBulk] = useTransition()

  const live = useMemo(
    () => courses.filter((course) => !gone.includes(course.id)),
    [courses, gone],
  )

  const unusedCount = live.filter((course) => course.usedBy === 0).length
  const watchedCount = live.filter((course) => course.monitored).length
  const totalCents = live.reduce(
    (sum, course) => (course.optionOnly ? sum : sum + (course.priceCents ?? 0)),
    0,
  )

  const counts: Record<FilterKey, number> = {
    alles: live.length,
    ongebruikt: unusedCount,
    bewaakt: watchedCount,
  }

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return live.filter((course) => {
      if (filter === 'ongebruikt' && course.usedBy !== 0) return false
      if (filter === 'bewaakt' && !course.monitored) return false
      if (!needle) return true
      return [course.title, course.provider, course.location, course.summary].some((value) =>
        value ? value.toLowerCase().includes(needle) : false,
      )
    })
  }, [live, filter, query])

  const bulkTargets = shown.filter((course) => course.usedBy === 0)
  const showBulk = filter === 'ongebruikt' && bulkTargets.length > 0
  const narrowed = query.trim().length > 0

  function openEdit(course: LibraryCourse) {
    setEditing(course)
    setEditOpen(true)
  }

  function markGone(id: string) {
    setGone((prev) => (prev.includes(id) ? prev : [...prev, id]))
  }

  async function askBulk() {
    const targets = bulkTargets
    if (targets.length === 0) return

    // Bewaakte cursussen nemen hun bewaking en meldingen mee, dus dat hoort in
    // de vraag te staan.
    const watched = targets.filter((course) => course.monitored).length
    const lines = [
      targets.length === 1
        ? 'Deze cursus hangt aan geen enkele eis. Hij gaat weg, en dat kun je niet terugdraaien.'
        : `Deze ${targets.length} cursussen hangen aan geen enkele eis. Ze gaan allemaal weg, en dat kun je niet terugdraaien.`,
    ]
    if (watched > 0) {
      lines.push(
        targets.length === 1
          ? 'De bewaking van de cursuspagina stopt ook.'
          : watched === 1
            ? 'Bij een ervan stopt ook de bewaking van de cursuspagina.'
            : `Bij ${watched} ervan stopt ook de bewaking van de cursuspagina.`,
      )
    }

    const yes = await confirm({
      eyebrow: 'BEVESTIGEN',
      title:
        targets.length === 1 ? 'Deze cursus verwijderen?' : `${targets.length} cursussen verwijderen?`,
      body: lines.join(' '),
      confirmLabel: 'Verwijderen',
    })
    if (!yes) return

    startBulk(async () => {
      const done: string[] = []
      let firstError: string | null = null

      for (const course of targets) {
        const res = await deleteCourse(course.id)
        if (res.ok) done.push(course.id)
        else if (!firstError) firstError = res.error
      }

      setGone((prev) => [...prev, ...done.filter((id) => !prev.includes(id))])

      if (done.length === targets.length) {
        toast({
          title:
            done.length === 1 ? '1 cursus verwijderd' : `${done.length} cursussen verwijderd`,
        })
      } else {
        toast({
          title: `${done.length} van de ${targets.length} verwijderd`,
          description: firstError ?? 'De rest staat er nog, probeer die per rij.',
          tone: 'bad',
        })
      }

      router.refresh()
    })
  }

  return (
    <main className="mx-auto w-full max-w-[1420px] px-[44px] pb-[120px] pt-[64px]">
      <div className="flex flex-col gap-[48px]">
        <header className="flex flex-wrap items-end gap-[56px]">
          <div className="min-w-0 max-w-[600px] flex-1">
            <div className="font-mono text-[11px] uppercase leading-none tracking-[0.14em] text-amber">
              Cursussen
            </div>

            <h1 className="mt-[16px] font-display text-[44px] font-semibold leading-[1.04] tracking-[-0.035em] text-ink">
              Alles wat er aan cursussen ligt
            </h1>

            <p className="mt-[18px] text-[14.5px] leading-[1.65] text-mute">
              Dit zijn alle cursussen in het plan, ook de cursussen waar geen eis meer aan hangt.
              Verwijder je er een, dan gaat hij ook weg bij elke eis waar hij aan hing. De eis zelf
              blijft staan.
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-[44px]">
            <Stat value={String(live.length)} label="cursussen" />
            <Stat value={String(watchedCount)} label="bewaakt" />
            <Stat value={money(totalCents)} label="totaal zonder opties" />
          </div>
        </header>

        <section>
          <div className="flex flex-wrap items-center gap-[16px]">
            <div className="min-w-[260px] flex-1">
              <Input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Zoek in je cursussen"
                aria-label="Zoek in je cursussen"
                autoComplete="off"
                spellCheck={false}
              />
            </div>

            <div className="flex items-center gap-[2px] border border-edge bg-lane p-[3px]">
              {FILTERS.map((item) => {
                const active = filter === item.key
                return (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilter(item.key)}
                    className="relative cursor-pointer px-[14px] py-[9px] font-mono text-[10.5px] uppercase leading-none tracking-[0.12em] transition-colors duration-[160ms] focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-amber"
                    style={{ color: active ? '#0a0b0c' : '#8b8f94' }}
                  >
                    {active ? (
                      <motion.span
                        layoutId="cursus-filter-pill"
                        aria-hidden="true"
                        className="absolute inset-0 bg-amber"
                        transition={
                          reduce
                            ? { duration: 0.01 }
                            : { type: 'spring', stiffness: 420, damping: 36, mass: 0.7 }
                        }
                      />
                    ) : null}
                    <span className="relative z-10">{item.label}</span>
                    <span className="tabular relative z-10 ml-[8px] opacity-70">
                      {counts[item.key]}
                    </span>
                  </button>
                )
              })}
            </div>

            {showBulk ? (
              <Button
                variant="danger"
                size="md"
                loading={bulkPending}
                onClick={() => void askBulk()}
              >
                {narrowed
                  ? `Verwijder deze ongebruikte (${bulkTargets.length})`
                  : `Verwijder alle ongebruikte (${bulkTargets.length})`}
              </Button>
            ) : null}
          </div>

          {live.length === 0 ? (
            <div className="mt-[28px] border border-dashed border-[rgba(255,255,255,0.16)] px-[22px] py-[26px]">
              <div className="font-mono text-[10.5px] uppercase leading-none tracking-[0.14em] text-mute-3">
                Nog niets
              </div>
              <p className="mt-[14px] max-w-[620px] text-[13.5px] leading-[1.6] text-mute">
                Er staat nog geen enkele cursus in het plan. Een cursus komt hier te staan zodra je
                er een aan een eis toevoegt, of zodra de zoekopdracht met AI er een vindt en je die
                overneemt.
              </p>
            </div>
          ) : (
            <>
              <div
                className="mt-[28px] grid pb-[10px] pl-[24px] pr-[23px]"
                style={{ gridTemplateColumns: COURSE_COLS, columnGap: 24 }}
              >
                <HeadCell>CURSUS / AANBIEDER</HeadCell>
                <HeadCell>DATUM</HeadCell>
                <HeadCell>PRIJS</HeadCell>
                <HeadCell>BESCHIKBAARHEID</HeadCell>
                <HeadCell>GEBRUIKT DOOR</HeadCell>
                <HeadCell className="text-right">ACTIES</HeadCell>
              </div>

              <div className="flex flex-col gap-[8px]">
                <AnimatePresence initial={false}>
                  {shown.map((course, index) => (
                    <CourseRow
                      key={course.id}
                      course={course}
                      index={index}
                      onEdit={() => openEdit(course)}
                      onRemoved={markGone}
                    />
                  ))}
                </AnimatePresence>

                {shown.length === 0 ? (
                  <div className="border border-dashed border-[rgba(255,255,255,0.16)] px-[22px] py-[26px] text-[13.5px] leading-[1.6] text-mute">
                    Geen cursus die hierop past. Pas je zoekterm aan, of kies een ander filter.
                  </div>
                ) : null}
              </div>
            </>
          )}
        </section>
      </div>

      <CourseModal
        open={editOpen}
        onOpenChange={setEditOpen}
        course={editing}
        people={people}
      />
    </main>
  )
}

function HeadCell({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={`font-mono text-[10px] uppercase leading-none tracking-[0.1em] text-mute-3 ${className ?? ''}`}
    >
      {children}
    </div>
  )
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <div className="tabular font-mono text-[28px] leading-none text-ink">{value}</div>
      <div className="mt-[10px] text-[12px] leading-none text-mute-3">{label}</div>
    </div>
  )
}

export default CourseLibrary
