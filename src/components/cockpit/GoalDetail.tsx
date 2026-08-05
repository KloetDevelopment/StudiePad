'use client'

import { AnimatePresence, motion } from 'motion/react'

import { Chip } from '@/components/ui/Chip'
import { GOAL_STATUS, money, shortDate } from '@/lib/design'
import type { PlanEnrollment, PlanGoal, PlanRequirement } from '@/lib/queries'

import { RequirementCard } from './RequirementCard'

export type GoalDetailProps = {
  goal: PlanGoal
  aiEnabled: boolean
  /** The household, handed to every card for the order and the colours of the pills. */
  people: { id: string; name: string; color: string }[]
  onEditGoal: () => void
  onAddRequirement: () => void
  onEditRequirement: (requirement: PlanRequirement) => void
  onLinkCourse: (requirement: PlanRequirement) => void
  onEditEnrollment: (enrollment: PlanEnrollment, requirement: PlanRequirement) => void
  onSearchCourse: (requirement: PlanRequirement) => void
  onAskStrategy: () => void
}

export function GoalDetail({
  goal,
  aiEnabled,
  people,
  onEditGoal,
  onAddRequirement,
  onEditRequirement,
  onLinkCourse,
  onEditEnrollment,
  onSearchCourse,
  onAskStrategy,
}: GoalDetailProps) {
  const status = GOAL_STATUS[goal.status]

  return (
    <motion.div
      key={goal.id}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ type: 'spring', stiffness: 320, damping: 34, mass: 0.8 }}
      className="bg-panel"
      style={{
        border: '1px solid rgba(255,255,255,0.1)',
        boxShadow: '0 40px 90px rgba(0,0,0,0.6)',
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-8 border-b border-[rgba(255,255,255,0.08)] p-[34px_38px] max-md:p-[24px_20px]">
        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-[10.5px] tracking-[0.14em] text-mute-3">
              DOEL, INGEZOOMD
            </span>
            <Chip color={status.dot} tone="soft">
              {goal.isPrimary ? 'HOOFDDOEL' : status.label.toUpperCase()}
            </Chip>
          </div>

          <button
            type="button"
            onClick={onEditGoal}
            className="text-left font-display text-[34px] font-semibold leading-[1.08] tracking-[-0.035em] transition-colors duration-200 hover:text-amber max-md:text-[26px]"
          >
            {goal.title}
          </button>

          {goal.note && <p className="max-w-[560px] text-mute text-pretty">{goal.note}</p>}

          <div className="mt-1 flex flex-wrap items-center gap-4">
            <ActionLink onClick={onEditGoal}>Doel bewerken</ActionLink>
            <ActionLink onClick={onAddRequirement}>Eis toevoegen</ActionLink>
            {aiEnabled && (
              <button
                type="button"
                onClick={onAskStrategy}
                className="bg-amber px-[13px] py-[7px] text-[11.5px] font-semibold text-[#0a0b0c] transition-opacity duration-200 hover:opacity-90"
              >
                Wat heb ik hiervoor nodig?
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-none flex-wrap gap-11">
          <Metric label="STREEFDATUM" value={goal.targetDate ? shortDate(goal.targetDate) : 'geen'} />
          <Metric label="EISEN GEDEKT" value={`${goal.coveredCount} / ${goal.requirementCount}`} />
          <Metric label="KOSTEN" value={money(goal.costCents, '€ 0')} />
        </div>
      </div>

      <div className="p-[28px_38px_12px] font-mono text-[10.5px] tracking-[0.14em] text-mute-3 max-md:p-[22px_20px_10px]">
        EISEN EN WAT ERVOOR GEPLAND STAAT
      </div>

      <div className="grid grid-cols-1 gap-5 p-[12px_38px_40px] lg:grid-cols-2 max-md:p-[10px_20px_28px]">
        <AnimatePresence mode="popLayout" initial={false}>
          {goal.requirements.map((r, i) => (
            <RequirementCard
              key={r.id}
              requirement={r}
              index={i}
              aiEnabled={aiEnabled}
              people={people}
              onEdit={() => onEditRequirement(r)}
              onLink={() => onLinkCourse(r)}
              onEditEnrollment={(e) => onEditEnrollment(e, r)}
              onSearch={() => onSearchCourse(r)}
            />
          ))}
        </AnimatePresence>

        {goal.requirements.length === 0 && (
          <button
            type="button"
            onClick={onAddRequirement}
            className="border border-dashed border-edge-3 p-[22px_24px] text-left transition-colors duration-200 hover:border-amber lg:col-span-2"
          >
            <div className="text-base font-semibold">Nog geen eisen</div>
            <div className="mt-1.5 text-[12.5px] text-mute-2">
              Zet hier neer wat je moet kunnen voordat dit doel klaar is. Daarna zoek je er cursussen bij.
            </div>
          </button>
        )}
      </div>
    </motion.div>
  )
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="mb-1.5 font-mono text-[10px] tracking-[0.1em] text-mute-3">{label}</div>
      <div className="tabular font-mono text-[17px]">{value}</div>
    </div>
  )
}

function ActionLink({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="border border-edge-3 px-[13px] py-[7px] text-[11.5px] font-medium text-mute transition-colors duration-200 hover:border-edge-4 hover:text-ink"
    >
      {children}
    </button>
  )
}
