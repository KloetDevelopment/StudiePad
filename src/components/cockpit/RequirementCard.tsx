'use client'

import { motion } from 'motion/react'

import { Chip } from '@/components/ui/Chip'
import { ENROLLMENT_STATE, PALETTE, REQUIREMENT_STATUS, coursePrice, courseWhen } from '@/lib/design'
import type { PlanEnrollment, PlanRequirement } from '@/lib/queries'

export type RequirementCardProps = {
  requirement: PlanRequirement
  index: number
  aiEnabled: boolean
  onEdit: () => void
  onLink: () => void
  onEditEnrollment: (enrollment: PlanEnrollment) => void
  onSearch: () => void
}

export function RequirementCard({
  requirement,
  index,
  aiEnabled,
  onEdit,
  onLink,
  onEditEnrollment,
  onSearch,
}: RequirementCardProps) {
  const token = REQUIREMENT_STATUS[requirement.status]
  const empty = requirement.enrollments.length === 0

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
        <Chip color={token.dot} tone="outline">
          {token.label.toUpperCase()}
        </Chip>
      </div>

      {requirement.description && (
        <p className="text-[12.5px] text-mute-2 text-pretty">{requirement.description}</p>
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
            <span className="text-[12.5px] text-rust-soft">Hier staat nog geen cursus bij</span>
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
