'use client'

import { motion, useReducedMotion } from 'motion/react'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useTransition } from 'react'

import { deleteCourse } from '@/app/actions/plan'
import { Button } from '@/components/ui/Button'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { useToast } from '@/components/ui/Toast'
import { AVAILABILITY, coursePrice, courseWhen } from '@/lib/design'
import type { PlanCourse } from '@/lib/queries'

/**
 * Een cursus uit het plan, plus of hij nergens meer dan als optie hangt. Dat
 * laatste bepaalt of hij meetelt in het bedrag bovenaan de pagina.
 */
export type LibraryCourse = PlanCourse & { optionOnly: boolean }

/** De kolommen van de kop en van de rijen, op één plek zodat ze uitgelijnd blijven. */
export const COURSE_COLS = '1.6fr 120px 120px 160px 124px 178px'

export type CourseRowProps = {
  course: LibraryCourse
  /** Positie in de zichtbare lijst, alleen voor de trap bij het eerste tekenen. */
  index: number
  onEdit: () => void
  /** Wordt geroepen zodra de server de cursus echt weg heeft. */
  onRemoved: (id: string) => void
}

export function CourseRow({ course, index, onEdit, onRemoved }: CourseRowProps) {
  const confirm = useConfirm()
  const toast = useToast()
  const router = useRouter()
  const reduce = useReducedMotion()
  const [pending, startTransition] = useTransition()

  // De trap loopt alleen bij het eerste tekenen. Daarna moet een rij die van
  // plek wisselt meteen reageren.
  const firstPaint = useRef(true)
  useEffect(() => {
    firstPaint.current = false
  }, [])

  const unused = course.usedBy === 0
  const when = courseWhen(course.startsOn, course.dateNote)
  const seats = AVAILABILITY[course.availability]
  const meta = [course.provider, course.location].filter(Boolean).join(' · ')

  async function askDelete() {
    // De bewaking en de meldingen hangen aan de cursus, dus die gaan mee weg.
    // Dat moet in de tekst staan, anders klopt "er verandert verder niets" niet.
    const lines = [
      unused
        ? `"${course.title}" hangt aan geen enkele eis.`
        : `"${course.title}" verdwijnt bij ${course.usedBy} ${
            course.usedBy === 1 ? 'eis' : 'eisen'
          }. ${
            course.usedBy === 1 ? 'Die eis blijft staan' : 'Die eisen blijven staan'
          }, alleen deze cursus staat er niet meer bij.`,
    ]
    if (course.monitored) {
      lines.push('De bewaking van deze pagina stopt, en de meldingen erover gaan mee weg.')
    } else if (unused) {
      lines.push('Er verandert verder niets aan je plan.')
    }

    const yes = await confirm({
      eyebrow: 'BEVESTIGEN',
      title: 'Deze cursus verwijderen?',
      body: lines.join(' '),
      confirmLabel: 'Verwijderen',
    })
    if (!yes) return

    startTransition(async () => {
      const res = await deleteCourse(course.id)
      if (res.ok) {
        toast({ title: 'Cursus verwijderd', description: course.title })
        onRemoved(course.id)
        router.refresh()
      } else {
        toast({ title: 'Dat lukte niet', description: res.error, tone: 'bad' })
      }
    })
  }

  return (
    <motion.div
      layout={reduce ? false : 'position'}
      className="grid items-center border border-edge bg-row"
      style={{
        gridTemplateColumns: COURSE_COLS,
        columnGap: 24,
        padding: '20px 22px',
        borderLeft: unused ? '2px dashed #d4614a' : '2px solid rgba(255,255,255,0.07)',
      }}
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={
        reduce
          ? { opacity: 0, transition: { duration: 0.16 } }
          : { opacity: 0, x: 20, transition: { duration: 0.2, ease: [0.4, 0, 1, 1] } }
      }
      transition={
        reduce
          ? { duration: 0.01 }
          : {
              type: 'spring',
              stiffness: 420,
              damping: 34,
              mass: 0.7,
              delay: firstPaint.current ? Math.min(index, 14) * 0.03 : 0,
            }
      }
    >
      {/* cursus, aanbieder en plaats */}
      <div className="min-w-0">
        {course.url ? (
          <a
            href={course.url}
            target="_blank"
            rel="noreferrer noopener"
            title={course.title}
            className="truncate-url block text-[15px] font-semibold leading-[1.35] tracking-[-0.01em] text-ink hover:text-amber"
          >
            {course.title}
          </a>
        ) : (
          <div
            title={course.title}
            className="truncate-url text-[15px] font-semibold leading-[1.35] tracking-[-0.01em] text-ink"
          >
            {course.title}
          </div>
        )}

        <div className="mt-[6px] flex items-center gap-[10px]">
          <span className="truncate-url font-mono text-[11px] leading-none text-mute-3">
            {meta || 'geen aanbieder bekend'}
          </span>
          {course.monitored ? (
            <span className="shrink-0 font-mono text-[10px] uppercase leading-none tracking-[0.12em] text-amber">
              Bewaakt
            </span>
          ) : null}
        </div>
      </div>

      {/* datum */}
      <div className="min-w-0">
        {when.exact ? (
          <span className="tabular font-mono text-[12px] text-ink-dim">{when.text}</span>
        ) : (
          <span className="inline-block max-w-full truncate border border-dashed border-[rgba(255,255,255,0.18)] px-[8px] py-[3px] font-mono text-[10.5px] leading-none text-mute-3">
            {when.text}
          </span>
        )}
      </div>

      {/* prijs */}
      <div className="tabular min-w-0 truncate font-mono text-[13px] text-ink-dim">
        {coursePrice(course.priceCents, course.priceNote)}
      </div>

      {/* beschikbaarheid */}
      <div className="flex min-w-0 items-center gap-[9px]">
        <span
          aria-hidden="true"
          className="block size-[8px] shrink-0"
          style={{
            background: seats.dot,
            border: seats.dot === 'transparent' ? '1px solid rgba(255,255,255,0.28)' : undefined,
          }}
        />
        <span className="truncate text-[12.5px] leading-[1.3]" style={{ color: seats.fg }}>
          {seats.label}
        </span>
      </div>

      {/* hoeveel eisen hem gebruiken */}
      <div className="min-w-0">
        {unused ? (
          <span className="whitespace-nowrap border border-dashed border-[rgba(212,97,74,0.55)] px-[8px] py-[4px] font-mono text-[10px] uppercase leading-none tracking-[0.12em] text-rust-soft">
            Niet gebruikt
          </span>
        ) : (
          <span className="tabular font-mono text-[12px] leading-none text-ink-dim">
            {course.usedBy} {course.usedBy === 1 ? 'eis' : 'eisen'}
          </span>
        )}
      </div>

      {/* acties */}
      <div className="flex min-w-0 items-center justify-end gap-[8px]">
        <Button variant="secondary" size="sm" disabled={pending} onClick={onEdit}>
          Bewerken
        </Button>
        <Button variant="danger" size="sm" loading={pending} onClick={() => void askDelete()}>
          Verwijderen
        </Button>
      </div>
    </motion.div>
  )
}

export default CourseRow
