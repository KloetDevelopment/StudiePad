'use client'

import { motion } from 'motion/react'

import { GOAL_STATUS, PALETTE, monthYear } from '@/lib/design'
import type { PlanGoal } from '@/lib/queries'

export type GoalRailProps = {
  goals: PlanGoal[]
  selectedId: string | null
  onSelect: (id: string) => void
  onAdd: () => void
}

export function GoalRail({ goals, selectedId, onSelect, onAdd }: GoalRailProps) {
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between px-0.5 pb-1 pt-0.5">
        <span className="font-mono text-[10px] tracking-[0.14em] text-mute-3">DOELEN</span>
        <button
          type="button"
          onClick={onAdd}
          className="font-mono text-[10px] tracking-[0.14em] text-mute-3 transition-colors duration-200 hover:text-amber"
        >
          + NIEUW
        </button>
      </div>

      {goals.length === 0 && (
        <button
          type="button"
          onClick={onAdd}
          className="border border-dashed border-edge-3 p-5 text-left transition-colors duration-200 hover:border-amber"
        >
          <div className="text-sm font-semibold">Nog geen doelen</div>
          <div className="mt-1.5 text-xs text-mute-2">
            Begin met wat je wilt kunnen. De rest hangt daar vanzelf onder.
          </div>
        </button>
      )}

      {goals.map((goal) => {
        const on = goal.id === selectedId
        const accent = accentOf(goal)
        return (
          <motion.button
            key={goal.id}
            type="button"
            onClick={() => onSelect(goal.id)}
            layout
            initial={false}
            animate={{ opacity: on ? 1 : 0.66 }}
            whileHover={{ opacity: 1 }}
            transition={{ type: 'spring', stiffness: 380, damping: 34, mass: 0.7 }}
            className="flex cursor-pointer flex-col gap-2.5 p-[16px_18px] text-left"
            style={{
              background: on ? '#121517' : '#0d0f10',
              border: `1px solid ${on ? accent : 'rgba(255,255,255,0.07)'}`,
              transition: 'border-color 250ms var(--ease-out-quint), background-color 250ms',
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <span className="text-sm font-semibold leading-[1.25] tracking-[-0.015em]">
                {goal.title}
              </span>
              {goal.isPrimary && (
                <span className="mt-0.5 h-2 w-2 flex-none bg-amber" title="Hoofddoel" />
              )}
            </div>

            <div className="font-mono text-[10.5px] text-mute-2">{metaOf(goal)}</div>

            <div className="flex gap-[3px]">
              {goal.requirements.length === 0 ? (
                <span className="h-1 flex-1 bg-[rgba(255,255,255,0.08)]" />
              ) : (
                goal.requirements.map((r) => (
                  <span key={r.id} className="h-1 flex-1" style={{ background: pipColor(r.status) }} />
                ))
              )}
            </div>
          </motion.button>
        )
      })}
    </div>
  )
}

function accentOf(goal: PlanGoal): string {
  if (goal.status === 'idea') return 'rgba(255,255,255,0.3)'
  return goal.isPrimary ? PALETTE.amber : PALETTE.teal
}

function metaOf(goal: PlanGoal): string {
  const when = goal.targetDate ? monthYear(goal.targetDate) : GOAL_STATUS[goal.status].label.toLowerCase()
  if (goal.requirementCount === 0) return `${when} · nog geen eisen`
  return `${when} · ${goal.coveredCount} van ${goal.requirementCount} gedekt`
}

function pipColor(status: PlanGoal['requirements'][number]['status']): string {
  if (status === 'none' || status === 'risk') return PALETTE.rust
  if (status === 'option') return 'rgba(255,255,255,0.22)'
  if (status === 'covered' || status === 'self') return PALETTE.teal
  return PALETTE.amber
}
