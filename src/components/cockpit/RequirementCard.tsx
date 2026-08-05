'use client'

import { AnimatePresence, motion } from 'motion/react'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'

import { setAssigneeStatus } from '@/app/actions/plan'
import { Chip } from '@/components/ui/Chip'
import { Spinner } from '@/components/ui/Spinner'
import { useToast } from '@/components/ui/Toast'
import type { RequirementStatus } from '@/db/schema'
import { ENROLLMENT_STATE, PALETTE, REQUIREMENT_STATUS, coursePrice, courseWhen } from '@/lib/design'
import type { PlanEnrollment, PlanRequirement, RequirementAssignee } from '@/lib/queries'

export type RequirementCardProps = {
  requirement: PlanRequirement
  index: number
  aiEnabled: boolean
  /** The household, used for the order and the colours of the pills. */
  people?: { id: string; name: string; color: string }[]
  onEdit: () => void
  onLink: () => void
  onEditEnrollment: (enrollment: PlanEnrollment) => void
  onSearch: () => void
}

const STATUSES: RequirementStatus[] = ['none', 'risk', 'option', 'planned', 'self', 'covered']

/** Key of the row that stands in while nobody is assigned. */
const NOBODY = '__nobody__'

const NO_PEOPLE: { id: string; name: string; color: string }[] = []

const cx = (...v: Array<string | false | null | undefined>) => v.filter(Boolean).join(' ')

const keyOf = (a: RequirementAssignee) => a.personId ?? NOBODY

const firstName = (name: string) => name.trim().split(/\s+/)[0]

export function RequirementCard({
  requirement,
  index,
  aiEnabled,
  people = NO_PEOPLE,
  onEdit,
  onLink,
  onEditEnrollment,
  onSearch,
}: RequirementCardProps) {
  const router = useRouter()
  const toast = useToast()
  const [pending, startTransition] = useTransition()
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [openKey, setOpenKey] = useState<string | null>(null)

  const token = REQUIREMENT_STATUS[requirement.status]
  const empty = requirement.enrollments.length === 0

  // The pills follow the order of the household, so the same face sits in the
  // same spot on every card. The unassigned row closes the list.
  const assignees = useMemo(() => {
    const order = new Map(people.map((p, i) => [p.id, i]))
    const color = new Map(people.map((p) => [p.id, p.color]))
    return [...requirement.assignees]
      .map((a) => ({
        ...a,
        personColor: a.personColor ?? (a.personId ? (color.get(a.personId) ?? null) : null),
      }))
      .sort((a, b) => {
        if (!a.personId) return 1
        if (!b.personId) return -1
        return (order.get(a.personId) ?? 99) - (order.get(b.personId) ?? 99)
      })
  }, [requirement.assignees, people])

  // The pill stays busy until the refreshed server data lands, otherwise it
  // flips back to the old status for a frame.
  useEffect(() => {
    if (!pending) setBusyKey(null)
  }, [pending])

  function pick(assignee: RequirementAssignee, status: RequirementStatus) {
    setOpenKey(null)
    if (status === assignee.status) return

    setBusyKey(keyOf(assignee))
    startTransition(async () => {
      try {
        const res = await setAssigneeStatus({
          requirementId: requirement.id,
          personId: assignee.personId,
          status,
        })
        if (!res.ok) {
          toast({ title: 'Status niet opgeslagen', description: res.error, tone: 'bad' })
          return
        }
        router.refresh()
      } catch (err) {
        console.error('[RequirementCard]', err)
        toast({
          title: 'Status niet opgeslagen',
          description: 'Probeer het nog een keer.',
          tone: 'bad',
        })
      }
    })
  }

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 360, damping: 32, mass: 0.7, delay: index * 0.035 }}
      className="flex flex-col gap-3.5 p-[22px_24px]"
      style={{
        background: token.bg,
        border: `1px solid ${token.border}`,
        borderLeft: `2px solid ${token.dot}`,
        boxShadow: '0 14px 34px rgba(0,0,0,0.35)',
      }}
    >
      <div className="flex items-start justify-between gap-4">
        <button
          type="button"
          onClick={onEdit}
          className="text-left text-base font-semibold leading-[1.25] tracking-[-0.015em] transition-colors duration-200 hover:text-amber"
        >
          {requirement.title}
        </button>
        <Chip color={token.dot} tone="outline" title={chipTitle(assignees)}>
          {token.label.toUpperCase()}
        </Chip>
      </div>

      {requirement.description && (
        <p className="text-[12.5px] text-mute-2 text-pretty">{requirement.description}</p>
      )}

      {assignees.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <AnimatePresence initial={false} mode="popLayout">
            {assignees.map((a) => (
              <AssigneePill
                key={keyOf(a)}
                assignee={a}
                open={openKey === keyOf(a)}
                busy={busyKey === keyOf(a)}
                onOpenChange={(next) => setOpenKey(next ? keyOf(a) : null)}
                onPick={(status) => pick(a, status)}
              />
            ))}
          </AnimatePresence>
        </div>
      )}

      <div className="flex flex-col gap-2 border-t border-edge pt-1">
        {requirement.enrollments.map((e) => (
          <EnrollmentRow key={e.id} enrollment={e} onClick={() => onEditEnrollment(e)} />
        ))}

        {empty && (
          <div
            className="mt-2 flex flex-wrap items-center justify-between gap-3.5 p-[12px_14px]"
            style={{ border: '1px dashed rgba(212,97,74,0.5)', background: 'rgba(212,97,74,0.07)' }}
          >
            <span className="text-[12.5px] text-rust-soft">{emptyCopy(assignees)}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onLink}
                className="px-3 py-[7px] text-[11.5px] font-medium text-mute transition-colors duration-200 hover:text-ink"
              >
                Kies uit je lijst
              </button>
              {aiEnabled && (
                <button
                  type="button"
                  onClick={onSearch}
                  className="whitespace-nowrap bg-amber px-[13px] py-[7px] text-[11.5px] font-semibold text-[#0a0b0c] transition-opacity duration-200 hover:opacity-90"
                >
                  Zoek cursus
                </button>
              )}
            </div>
          </div>
        )}

        {!empty && (
          <button
            type="button"
            onClick={onLink}
            className="mt-1 self-start font-mono text-[10px] tracking-[0.14em] text-mute-3 transition-colors duration-200 hover:text-amber"
          >
            + CURSUS KOPPELEN
          </button>
        )}
      </div>
    </motion.div>
  )
}

/** Explains that the header chip is the weakest link, not an average. */
function chipTitle(assignees: RequirementAssignee[]): string {
  const names = assignees.map((a) => a.personName).filter((name): name is string => !!name)
  if (names.length === 0) return 'Er staat nog niemand op deze eis. Dit is de stand van de eis zelf.'
  if (names.length === 1) return `De stand van ${names[0]}, de enige die op deze eis staat.`
  return `De zwakste stand van ${names.join(', ')}. Zolang iemand achterloopt, blijft die hier staan.`
}

/** Names the person the hole belongs to, but only when there is exactly one. */
function emptyCopy(assignees: RequirementAssignee[]): string {
  const open = assignees.filter((a) => a.status === 'none')
  if (open.length === 1 && open[0].personName) {
    return `Hier staat nog geen cursus voor ${firstName(open[0].personName)}`
  }
  return 'Hier staat nog geen cursus bij'
}

function AssigneePill({
  assignee,
  open,
  busy,
  onOpenChange,
  onPick,
}: {
  assignee: RequirementAssignee
  open: boolean
  busy: boolean
  onOpenChange: (open: boolean) => void
  onPick: (status: RequirementStatus) => void
}) {
  const wrap = useRef<HTMLDivElement | null>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)

  const token = REQUIREMENT_STATUS[assignee.status]
  const named = !!assignee.personName
  const label = assignee.personName ? firstName(assignee.personName) : 'nog niemand'
  const swatch = assignee.personColor ?? PALETTE.ghost

  // Closing on an outside click and on Escape, without pulling in a popover
  // library for six buttons.
  useEffect(() => {
    if (!open) return

    function onDown(event: MouseEvent) {
      if (!wrap.current?.contains(event.target as Node)) onOpenChange(false)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      onOpenChange(false)
      trigger.current?.focus()
    }

    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, onOpenChange])

  return (
    <motion.div
      ref={wrap}
      layout
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ type: 'spring', stiffness: 380, damping: 32 }}
      className="relative"
    >
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={busy}
        onClick={() => onOpenChange(!open)}
        title={
          named
            ? `Stand van ${assignee.personName} aanpassen`
            : 'Stand van deze eis aanpassen, er staat nog niemand op'
        }
        className={cx(
          'flex items-center gap-[7px] border px-[9px] py-[5px]',
          'transition-[border-color,background-color] duration-200',
          open ? 'border-edge-4 bg-chip' : 'border-edge-2 hover:border-edge-3 hover:bg-chip',
          busy && 'opacity-60',
        )}
      >
        <span aria-hidden="true" className="block size-[7px] shrink-0" style={{ background: swatch }} />
        <span className={cx('text-[12px] leading-none', named ? 'text-ink-dim' : 'text-mute-3')}>
          {label}
        </span>
        {busy ? (
          <Spinner size={3} color={token.dot} label="Bezig met opslaan" />
        ) : (
          <span
            className="font-mono text-[10px] uppercase leading-none tracking-[0.12em]"
            style={{ color: token.fg }}
          >
            {token.label}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            aria-label={`Status van ${named ? assignee.personName : 'deze eis'}`}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            className="absolute left-0 top-[calc(100%+6px)] z-30 min-w-[172px] border border-edge-3 bg-field py-[4px] shadow-[0_24px_48px_rgba(0,0,0,0.6)]"
          >
            {STATUSES.map((status) => {
              const item = REQUIREMENT_STATUS[status]
              const current = status === assignee.status
              return (
                <button
                  key={status}
                  type="button"
                  role="menuitem"
                  onClick={() => onPick(status)}
                  className={cx(
                    'flex w-full items-center gap-[10px] px-[12px] py-[8px] text-left',
                    'text-[12.5px] leading-none transition-colors duration-[120ms]',
                    current ? 'bg-chip text-ink' : 'text-ink-dim hover:bg-chip hover:text-ink',
                  )}
                  style={current ? { boxShadow: 'inset 2px 0 0 0 #e0a458' } : undefined}
                >
                  <span
                    aria-hidden="true"
                    className="block size-[7px] shrink-0"
                    style={{ background: item.dot }}
                  />
                  {item.label}
                </button>
              )
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}

function EnrollmentRow({
  enrollment,
  onClick,
}: {
  enrollment: PlanEnrollment
  onClick: () => void
}) {
  const { course } = enrollment
  const when = courseWhen(course.startsOn, course.dateNote)
  const dim = enrollment.state === 'option' || enrollment.state === 'done'
  const dot = enrollment.personColor ?? PALETTE.ghost

  const meta = [course.location, when.text, enrollment.personName, ENROLLMENT_STATE[enrollment.state].label]
    .filter(Boolean)
    .join(' · ')

  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex w-full items-center gap-3 pt-2 text-left"
    >
      <span className="h-2 w-2 flex-none" style={{ background: dot }} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium leading-[1.3] transition-colors duration-200 group-hover:text-amber">
          {course.title}
        </span>
        <span className="mt-0.5 block truncate font-mono text-[10.5px] text-mute-2">{meta}</span>
      </span>
      <span
        className="tabular flex-none font-mono text-[11.5px]"
        style={{ color: dim ? '#9a9ea3' : '#e8e6e3' }}
      >
        {coursePrice(course.priceCents, course.priceNote)}
      </span>
    </button>
  )
}
