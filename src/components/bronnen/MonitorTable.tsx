'use client'

import { motion, useReducedMotion } from 'motion/react'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'

import {
  checkMonitorNow,
  deleteMonitor,
  setMonitorEnabled,
  setMonitorInterval,
  startMonitor,
} from '@/app/actions/monitors'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Select'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { useToast } from '@/components/ui/Toast'
import {
  AVAILABILITY,
  MONITOR_STATUS,
  PALETTE,
  coursePrice,
  monitorAccent,
  prettyUrl,
  shortDate,
  whenLabel,
} from '@/lib/design'
import { INTERVALS, intervalLabel } from '@/lib/monitors'
import type { MonitorRow, Plan, PlanCourse } from '@/lib/queries'

import { AddWatchModal } from './AddWatchModal'

const COLS = '1.6fr 130px 150px 130px 120px 120px'

const INTERVAL_OPTIONS = INTERVALS.map((minutes) => ({
  value: String(minutes),
  label: intervalLabel(minutes),
}))

const PAUSED = { label: 'GEPAUZEERD', fg: PALETTE.mute, border: 'rgba(255,255,255,0.18)' }

export type MonitorTableProps = {
  monitors: MonitorRow[]
  plan: Plan
  onSearchFor: (title: string) => void
}

export function MonitorTable({ monitors, plan, onSearchFor }: MonitorTableProps) {
  const toast = useToast()
  const reduce = useReducedMotion()

  const [showRest, setShowRest] = useState(false)
  const [linkFor, setLinkFor] = useState<PlanCourse | null>(null)

  /** Per doel de eerste eis waar niets voor gepland staat, plus hoeveel er wachten. */
  const gaps = useMemo(() => {
    const out: { goalId: string; goalTitle: string; title: string; count: number }[] = []
    for (const goal of plan.goals) {
      const open = goal.requirements.filter((r) => r.status === 'none')
      if (open.length === 0) continue
      out.push({ goalId: goal.id, goalTitle: goal.title, title: open[0].title, count: open.length })
    }
    return out
  }, [plan])

  const unwatched = useMemo(() => plan.courses.filter((c) => !c.monitored), [plan])

  return (
    <section>
      <div className="font-mono text-[10.5px] uppercase leading-none tracking-[0.14em] text-mute-3">
        {`BEWAAKTE PAGINA'S`}
      </div>

      <div
        className="mt-[20px] grid pb-[10px] pl-[24px] pr-[23px]"
        style={{ gridTemplateColumns: COLS, columnGap: 24 }}
      >
        <HeadCell>CURSUS / URL</HeadCell>
        <HeadCell>DATUM</HeadCell>
        <HeadCell>BESCHIKBAARHEID</HeadCell>
        <HeadCell>PRIJS</HeadCell>
        <HeadCell>GECHECKT</HeadCell>
        <HeadCell className="text-right">STATUS</HeadCell>
      </div>

      <div className="flex flex-col gap-[8px]">
        {monitors.map((monitor, index) => (
          <Row
            key={monitor.id}
            monitor={monitor}
            index={index}
            reduce={Boolean(reduce)}
            onDone={(title, description, bad) =>
              toast({ title, description, tone: bad ? 'bad' : 'ok' })
            }
          />
        ))}

        {monitors.length === 0 ? (
          <div className="border border-dashed border-[rgba(255,255,255,0.16)] px-[22px] py-[26px] text-[13.5px] leading-[1.6] text-mute">
            Er wordt nog geen enkele pagina gelezen. Zoek hierboven een cursus, of zet de bewaking
            aan bij een cursus die al in het plan staat.
          </div>
        ) : null}

        {gaps.map((gap) => (
          <div
            key={gap.goalId}
            className="flex flex-wrap items-center justify-between gap-[16px] border border-dashed border-[rgba(255,255,255,0.16)] px-[22px] py-[18px]"
          >
            <div className="min-w-0">
              <div className="truncate text-[14px] font-semibold leading-[1.35] text-mute">
                {gap.title}, nog geen aanbieder
              </div>
              <div className="mt-[6px] font-mono text-[11px] text-mute-3">
                {gap.count === 1 ? '1 eis wacht hierop' : `${gap.count} eisen wachten hierop`}
              </div>
            </div>

            <Button variant="primary" size="sm" onClick={() => onSearchFor(gap.title)}>
              Zoeken
            </Button>
          </div>
        ))}
      </div>

      {unwatched.length > 0 ? (
        <div className="mt-[16px]">
          <button
            type="button"
            onClick={() => setShowRest((v) => !v)}
            className="cursor-pointer font-mono text-[10.5px] uppercase leading-none tracking-[0.12em] text-mute-3 transition-colors duration-[160ms] hover:text-amber"
          >
            <span aria-hidden="true" className="mr-[8px] inline-block">
              {showRest ? '-' : '+'}
            </span>
            Nog niet bewaakt ({unwatched.length})
          </button>

          {showRest ? (
            <div className="mt-[12px] flex flex-col gap-[6px]">
              {unwatched.map((course) => (
                <UnwatchedRow
                  key={course.id}
                  course={course}
                  onNeedsLink={() => setLinkFor(course)}
                />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      <AddWatchModal
        open={linkFor !== null}
        onOpenChange={(next) => {
          if (!next) setLinkFor(null)
        }}
        course={linkFor}
      />
    </section>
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

/* -------------------------------------------------------------------- rij -- */

function Row({
  monitor,
  index,
  reduce,
  onDone,
}: {
  monitor: MonitorRow
  index: number
  reduce: boolean
  onDone: (title: string, description: string | undefined, bad: boolean) => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const paused = !monitor.enabled
  const token = paused ? PAUSED : MONITOR_STATUS[monitor.status]
  const seats = AVAILABILITY[monitor.availability]

  // De trap loopt alleen bij de eerste keer tekenen. Daarna moet een rij die van
  // status wisselt meteen reageren, niet pas na zijn plek in de rij.
  const firstPaint = useRef(true)
  useEffect(() => {
    firstPaint.current = false
  }, [])

  return (
    <motion.div
      className="relative grid items-center border border-edge bg-row"
      style={{
        gridTemplateColumns: COLS,
        columnGap: 24,
        padding: '20px 22px',
        borderLeft: `2px solid ${monitorAccent(monitor.status)}`,
        zIndex: menuOpen ? 30 : undefined,
      }}
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: paused && !menuOpen ? 0.55 : 1, y: 0 }}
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
      {/* cursus en url */}
      <div className="min-w-0">
        <a
          href={monitor.url}
          target="_blank"
          rel="noreferrer noopener"
          className="truncate-url block text-[14.5px] font-semibold leading-[1.35] tracking-[-0.01em] text-ink hover:text-amber"
          title={monitor.courseTitle}
        >
          {monitor.courseTitle}
        </a>
        <div className="truncate-url mt-[5px] font-mono text-[11px] leading-none text-mute-3">
          {monitor.prettyUrl}
        </div>
        {monitor.lastError ? (
          <div
            className="truncate-url mt-[6px] font-mono text-[11px] leading-none text-rust-soft"
            title={monitor.lastError}
          >
            {monitor.lastError}
          </div>
        ) : null}
      </div>

      {/* datum */}
      <div className="min-w-0">
        {monitor.startsOn ? (
          <span className="tabular font-mono text-[12px] text-ink-dim">
            {shortDate(monitor.startsOn)}
          </span>
        ) : (
          <span className="inline-block max-w-full truncate border border-dashed border-[rgba(255,255,255,0.18)] px-[8px] py-[3px] font-mono text-[10.5px] leading-none text-mute-3">
            {monitor.dateNote || 'geen datum'}
          </span>
        )}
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

      {/* prijs */}
      <div className="tabular min-w-0 truncate font-mono text-[13px] text-ink-dim">
        {coursePrice(monitor.priceCents, monitor.priceNote)}
      </div>

      {/* gecheckt */}
      <div
        suppressHydrationWarning
        className="min-w-0 truncate font-mono text-[11px] leading-[1.3] text-mute-2"
      >
        {monitor.lastCheckedAt ? whenLabel(monitor.lastCheckedAt) : 'nog niet'}
      </div>

      {/* status en menu */}
      <div className="flex min-w-0 items-center justify-end gap-[8px]">
        <span
          className="whitespace-nowrap border font-mono text-[10.5px] uppercase leading-none tracking-[0.08em]"
          style={{
            color: token.fg,
            borderColor: token.border,
            borderWidth: 1,
            borderStyle: 'solid',
            padding: '5px 10px',
          }}
        >
          {token.label}
        </span>

        <RowMenu
          monitor={monitor}
          open={menuOpen}
          onOpenChange={setMenuOpen}
          onDone={onDone}
        />
      </div>
    </motion.div>
  )
}

/* ------------------------------------------------------------------- menu -- */

function RowMenu({
  monitor,
  open,
  onOpenChange,
  onDone,
}: {
  monitor: MonitorRow
  open: boolean
  onOpenChange: (open: boolean) => void
  onDone: (title: string, description: string | undefined, bad: boolean) => void
}) {
  const confirm = useConfirm()
  const root = useRef<HTMLDivElement | null>(null)
  const [pending, startTransition] = useTransition()

  useEffect(() => {
    if (!open) return

    function onPointerDown(event: PointerEvent) {
      const target = event.target as HTMLElement | null
      if (!target) return
      if (root.current?.contains(target)) return
      // De Select en de bevestiging hangen in een portal buiten dit paneel.
      if (target.closest('[data-radix-popper-content-wrapper]')) return
      if (target.closest('[role="dialog"]')) return
      onOpenChange(false)
    }

    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onOpenChange(false)
    }

    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, onOpenChange])

  function run(work: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string) {
    startTransition(async () => {
      const res = await work()
      if (res.ok) onDone(done, monitor.courseTitle, false)
      else onDone('Dat lukte niet', res.error, true)
    })
  }

  async function stop() {
    onOpenChange(false)
    const yes = await confirm({
      eyebrow: 'BEVESTIGEN',
      title: 'Bewaking stoppen?',
      body: 'De cursus blijft gewoon in het plan staan. Alleen de pagina wordt niet meer gelezen, dus je hoort het niet als de prijs of de datum verandert.',
      confirmLabel: 'Stoppen',
    })
    if (!yes) return
    const res = await deleteMonitor(monitor.id)
    if (res.ok) onDone('Bewaking gestopt', monitor.courseTitle, false)
    else onDone('Dat lukte niet', res.error, true)
  }

  return (
    <div ref={root} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Acties voor ${monitor.courseTitle}`}
        onClick={() => onOpenChange(!open)}
        className="cursor-pointer px-[8px] py-[4px] font-mono text-[14px] leading-none text-mute-3 transition-colors duration-[160ms] hover:text-ink focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-amber"
      >
        &#8943;
      </button>

      {open ? (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-[248px] border border-edge-3 bg-panel p-[8px] shadow-[0_30px_60px_rgba(0,0,0,0.6)]"
        >
          <MenuItem
            disabled={pending}
            onClick={() => run(() => checkMonitorNow(monitor.id), 'Staat vooraan in de rij')}
          >
            Nu controleren
          </MenuItem>

          <MenuItem
            disabled={pending}
            onClick={() =>
              run(
                () => setMonitorEnabled(monitor.id, !monitor.enabled),
                monitor.enabled ? 'Bewaking gepauzeerd' : 'Bewaking hervat',
              )
            }
          >
            {monitor.enabled ? 'Bewaking pauzeren' : 'Bewaking hervatten'}
          </MenuItem>

          <div className="mt-[8px] border-t border-edge px-[10px] pb-[6px] pt-[10px]">
            <div className="mb-[8px] font-mono text-[10px] uppercase leading-none tracking-[0.12em] text-mute-3">
              Hoe vaak
            </div>
            <Select
              options={INTERVAL_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
              value={String(monitor.intervalMinutes)}
              aria-label="Hoe vaak de pagina gelezen wordt"
              className="py-[8px] text-[13px]"
              onValueChange={(value) =>
                run(() => setMonitorInterval(monitor.id, Number(value)), 'Interval opgeslagen')
              }
            />
          </div>

          <div className="mt-[8px] border-t border-edge pt-[6px]">
            <MenuItem disabled={pending} tone="bad" onClick={stop}>
              Bewaking stoppen
            </MenuItem>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function MenuItem({
  children,
  onClick,
  disabled,
  tone = 'normal',
}: {
  children: React.ReactNode
  onClick: () => void
  disabled?: boolean
  tone?: 'normal' | 'bad'
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={`block w-full cursor-pointer px-[10px] py-[9px] text-left text-[12.5px] leading-none transition-colors duration-[140ms] disabled:cursor-not-allowed disabled:opacity-45 ${
        tone === 'bad'
          ? 'text-rust hover:bg-[rgba(212,97,74,0.12)] hover:text-rust-soft'
          : 'text-ink-dim hover:bg-chip hover:text-ink'
      }`}
    >
      {children}
    </button>
  )
}

/* -------------------------------------------------------- nog niet bewaakt -- */

function UnwatchedRow({
  course,
  onNeedsLink,
}: {
  course: PlanCourse
  onNeedsLink: () => void
}) {
  const toast = useToast()
  const [pending, startTransition] = useTransition()

  function watch() {
    startTransition(async () => {
      const res = await startMonitor({ courseId: course.id, intervalMinutes: 360 })
      if (res.ok) toast({ title: 'De pagina wordt nu gelezen', description: course.title })
      else toast({ title: 'Dat lukte niet', description: res.error, tone: 'bad' })
    })
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-[16px] border border-edge bg-lane px-[22px] py-[14px]">
      <div className="min-w-0">
        <div className="truncate text-[13.5px] font-semibold leading-[1.35] text-ink-dim">
          {course.title}
        </div>
        <div className="truncate-url mt-[4px] font-mono text-[11px] leading-none text-mute-3">
          {course.url ? prettyLink(course.url) : 'geen link bekend'}
        </div>
      </div>

      {course.url ? (
        <Button variant="secondary" size="sm" loading={pending} onClick={watch}>
          Bewaken
        </Button>
      ) : (
        <Button variant="ghost" size="sm" onClick={onNeedsLink}>
          Link toevoegen
        </Button>
      )}
    </div>
  )
}

const prettyLink = prettyUrl

export default MonitorTable
