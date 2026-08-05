'use client'

import { useCallback, useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import { AnimatePresence, motion } from 'motion/react'

import { StrategyModal } from '@/components/ai/StrategyModal'
import {
  CourseModal,
  EnrollmentModal,
  GoalModal,
  LinkCourseModal,
  RequirementModal,
} from '@/components/modals'
import type { TimelineData } from '@/components/scene/types'
import type { Plan, PlanEnrollment, PlanGoal, PlanRequirement, PlanStats } from '@/lib/queries'

import { ClashStrip } from './ClashStrip'
import { CourseSearchModal } from './CourseSearchModal'
import { GoalDetail } from './GoalDetail'
import { GoalRail } from './GoalRail'
import { Legend } from './Legend'
import { StatStrip } from './StatStrip'

const Timeline = dynamic(() => import('@/components/scene/Timeline').then((m) => m.Timeline), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center bg-scene">
      <span className="font-mono text-[10px] tracking-[0.14em] text-mute-4">SCENE LADEN</span>
    </div>
  ),
})

export type CockpitProps = {
  plan: Plan
  stats: PlanStats
  timeline: TimelineData
  aiEnabled: boolean
  viewerPersonId: string | null
}

/**
 * Dialogs hold ids, never snapshots. An inline status change refreshes the page
 * data underneath an open modal, and a snapshot would write the stale version
 * back on save.
 */
type Dialog =
  | { kind: 'none' }
  | { kind: 'goal'; goalId: string | null }
  | { kind: 'requirement'; requirementId: string | null; goalId: string }
  | { kind: 'course'; requirementId: string | null }
  | { kind: 'link'; requirementId: string }
  | { kind: 'enrollment'; enrollmentId: string }
  | { kind: 'search'; requirementId: string | null }
  | { kind: 'strategy'; goalId: string }

export function Cockpit({ plan, stats, timeline, aiEnabled, viewerPersonId }: CockpitProps) {
  const initial = useMemo(() => {
    const primary = plan.goals.find((g) => g.isPrimary)
    return primary?.id ?? plan.goals[0]?.id ?? null
  }, [plan.goals])

  const [selectedId, setSelectedId] = useState<string | null>(initial)
  const [dialog, setDialog] = useState<Dialog>({ kind: 'none' })

  const selected = plan.goals.find((g) => g.id === selectedId) ?? null
  const close = useCallback(() => setDialog({ kind: 'none' }), [])

  const goalOptions = useMemo(
    () => plan.goals.map((g) => ({ id: g.id, title: g.title })),
    [plan.goals],
  )

  // Flat lookups, rebuilt whenever the server hands over fresh data.
  const index = useMemo(() => {
    const requirements = new Map<string, { requirement: PlanRequirement; goal: PlanGoal }>()
    const enrollments = new Map<
      string,
      { enrollment: PlanEnrollment; requirement: PlanRequirement }
    >()
    for (const goal of plan.goals) {
      for (const requirement of goal.requirements) {
        requirements.set(requirement.id, { requirement, goal })
        for (const enrollment of requirement.enrollments) {
          enrollments.set(enrollment.id, { enrollment, requirement })
        }
      }
    }
    return { requirements, enrollments }
  }, [plan.goals])

  const requirementOf = (id: string | null) =>
    id ? (index.requirements.get(id)?.requirement ?? null) : null

  const handleTimelineItem = useCallback(
    (itemId: string) => {
      // A hole in the plan is encoded as "gap:<requirementId>:<personId>".
      if (itemId.startsWith('gap:')) {
        const [, requirementId] = itemId.split(':')
        const hit = index.requirements.get(requirementId)
        if (!hit) return
        setSelectedId(hit.goal.id)
        setDialog(aiEnabled ? { kind: 'search', requirementId } : { kind: 'link', requirementId })
        return
      }

      const hit = index.enrollments.get(itemId)
      if (!hit) return
      const goal = plan.goals.find((g) => g.id === hit.requirement.goalId)
      if (goal) setSelectedId(goal.id)
      setDialog({ kind: 'enrollment', enrollmentId: itemId })
    },
    [index, plan.goals, aiEnabled],
  )

  const editing = dialog.kind === 'enrollment' ? index.enrollments.get(dialog.enrollmentId) : null
  const strategyGoal =
    dialog.kind === 'strategy' ? (plan.goals.find((g) => g.id === dialog.goalId) ?? null) : null
  const linkRequirement = dialog.kind === 'link' ? requirementOf(dialog.requirementId) : null

  return (
    <>
      <div className="mx-auto max-w-[1420px] px-6 pb-10 pt-16 md:px-11">
        <div className="flex flex-wrap items-end justify-between gap-x-16 gap-y-8">
          <div className="flex max-w-[640px] flex-col gap-[18px]">
            <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-amber">
              Cockpit
            </span>
            <h1 className="m-0 font-display text-[52px] font-semibold leading-[1.02] tracking-[-0.04em] text-pretty max-md:text-[36px]">
              {headline(plan.goals.length)}
            </h1>
            <p className="m-0 max-w-[520px] text-[15px] text-mute text-pretty">
              Elke bol op de tijdlijn is een cursus, elke lichtbundel een streefdatum. Sleep door de
              tijd en klik een doel aan om te zien wat er nog open staat.
            </p>
          </div>
          <StatStrip stats={stats} />
        </div>
      </div>

      <div className="mx-auto flex max-w-[1420px] flex-col gap-5 px-6 pb-5 md:px-11">
        <Legend range={rangeLabel(timeline)} people={plan.people} />
        <ClashStrip clashes={stats.clashes} onSelect={setSelectedId} />
      </div>

      <div className="mx-auto grid max-w-[1420px] grid-cols-1 items-stretch gap-5 px-6 pb-11 md:px-11 lg:grid-cols-[1fr_300px]">
        <div
          className="relative h-[620px] bg-scene max-lg:h-[420px]"
          style={{
            border: '1px solid rgba(255,255,255,0.09)',
            boxShadow: 'inset 0 0 120px rgba(0,0,0,0.6)',
          }}
        >
          <Timeline
            data={timeline}
            selectedGoalId={selectedId}
            onSelectGoal={setSelectedId}
            onSelectItem={handleTimelineItem}
            className="absolute inset-0"
          />
        </div>

        <GoalRail
          goals={plan.goals}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onAdd={() => setDialog({ kind: 'goal', goalId: null })}
        />
      </div>

      <div className="mx-auto max-w-[1420px] px-6 pb-32 md:px-11">
        <AnimatePresence mode="wait">
          {selected && (
            <GoalDetail
              key={selected.id}
              goal={selected}
              aiEnabled={aiEnabled}
              people={plan.people}
              onEditGoal={() => setDialog({ kind: 'goal', goalId: selected.id })}
              onAddRequirement={() =>
                setDialog({ kind: 'requirement', requirementId: null, goalId: selected.id })
              }
              onEditRequirement={(r) =>
                setDialog({ kind: 'requirement', requirementId: r.id, goalId: selected.id })
              }
              onLinkCourse={(r) => setDialog({ kind: 'link', requirementId: r.id })}
              onEditEnrollment={(e) => setDialog({ kind: 'enrollment', enrollmentId: e.id })}
              onSearchCourse={(r) => setDialog({ kind: 'search', requirementId: r.id })}
              onAskStrategy={() => setDialog({ kind: 'strategy', goalId: selected.id })}
            />
          )}
        </AnimatePresence>

        {!selected && plan.goals.length > 0 && (
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="border border-dashed border-edge-2 px-6 py-10 text-center text-sm text-mute-2"
          >
            Kies links een doel om te zien wat eronder hangt.
          </motion.p>
        )}
      </div>

      {/* ------------------------------------------------------------ modals */}

      <GoalModal
        open={dialog.kind === 'goal'}
        onOpenChange={(o) => !o && close()}
        goal={
          dialog.kind === 'goal' && dialog.goalId
            ? (plan.goals.find((g) => g.id === dialog.goalId) ?? null)
            : null
        }
        onSaved={(id) => setSelectedId(id)}
      />

      {dialog.kind === 'requirement' && (
        <RequirementModal
          open
          onOpenChange={(o) => !o && close()}
          requirement={requirementOf(dialog.requirementId)}
          goalId={dialog.goalId}
          goals={goalOptions}
          people={plan.people}
        />
      )}

      {dialog.kind === 'course' && (
        <CourseModal
          open
          onOpenChange={(o) => !o && close()}
          course={null}
          link={
            dialog.requirementId
              ? { requirementId: dialog.requirementId, personId: viewerPersonId, state: 'planned' }
              : null
          }
          people={plan.people}
        />
      )}

      {dialog.kind === 'link' && linkRequirement && (
        <LinkCourseModal
          open
          onOpenChange={(o) => !o && close()}
          requirement={linkRequirement}
          courses={plan.courses}
          people={plan.people}
          onCreateNew={() => setDialog({ kind: 'course', requirementId: linkRequirement.id })}
        />
      )}

      {dialog.kind === 'enrollment' && editing && (
        <EnrollmentModal
          open
          onOpenChange={(o) => !o && close()}
          enrollment={editing.enrollment}
          requirementTitle={editing.requirement.title}
          people={plan.people}
        />
      )}

      <CourseSearchModal
        open={dialog.kind === 'search'}
        onOpenChange={(o) => !o && close()}
        requirement={dialog.kind === 'search' ? requirementOf(dialog.requirementId) : null}
        goalTitle={selected?.title ?? ''}
        people={plan.people}
        defaultPersonId={viewerPersonId}
      />

      {dialog.kind === 'strategy' && strategyGoal && (
        <StrategyModal open onOpenChange={(o) => !o && close()} goal={strategyGoal} />
      )}
    </>
  )
}

const WORDS = [
  'Geen',
  'Eén',
  'Twee',
  'Drie',
  'Vier',
  'Vijf',
  'Zes',
  'Zeven',
  'Acht',
  'Negen',
  'Tien',
  'Elf',
  'Twaalf',
]

function headline(count: number): string {
  if (count === 0) return 'Begin met wat je wilt kunnen'
  if (count === 1) return 'Eén doel, één tijdlijn'
  const word = WORDS[count] ?? String(count)
  return `${word} doelen, één tijdlijn`
}

function rangeLabel(timeline: TimelineData): string {
  if (timeline.ticks.length === 0) return ''
  const first = timeline.ticks[0].label.slice(-2)
  const last = timeline.ticks[timeline.ticks.length - 1].label.slice(-2)
  return first === last ? `20${first}` : `20${first} tot 20${last}`
}
