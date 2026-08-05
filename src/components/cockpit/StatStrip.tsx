'use client'

import { motion } from 'motion/react'

import { money, shortDate } from '@/lib/design'
import type { PlanStats } from '@/lib/queries'

export type StatStripProps = { stats: PlanStats }

export function StatStrip({ stats }: StatStripProps) {
  const pct = stats.requirementCount === 0 ? 0 : stats.coveredCount / stats.requirementCount

  return (
    <div className="flex flex-wrap items-end gap-x-14 gap-y-7 pb-2">
      <Stat
        value={`${stats.coveredCount} / ${stats.requirementCount}`}
        label="eisen gedekt"
        bar={pct}
      />
      <Stat
        value={String(stats.openCount)}
        label="zonder cursus"
        tone={stats.openCount > 0 ? '#e08b7a' : undefined}
      />
      <Stat
        value={money(stats.costCents, '€ 0')}
        label={stats.optionCostCents > 0 ? `vast, ${money(stats.optionCostCents)} optie` : 'kosten vast'}
      />
      {stats.nextCourse && (
        <Stat
          value={shortDate(stats.nextCourse.startsOn)}
          label={truncate(stats.nextCourse.title, 26)}
          small
        />
      )}
    </div>
  )
}

function Stat({
  value,
  label,
  tone,
  bar,
  small,
}: {
  value: string
  label: string
  tone?: string
  bar?: number
  small?: boolean
}) {
  return (
    <div className="flex flex-col gap-1">
      <span
        className={`tabular font-mono font-medium tracking-[-0.03em] ${small ? 'text-[22px]' : 'text-[32px]'}`}
        style={{ color: tone }}
      >
        {value}
      </span>
      {bar !== undefined && (
        <span className="mb-1 block h-[3px] w-full min-w-[120px] bg-[rgba(255,255,255,0.08)]">
          <motion.span
            className="block h-full bg-amber"
            initial={{ scaleX: 0 }}
            animate={{ scaleX: bar }}
            style={{ transformOrigin: 'left' }}
            transition={{ type: 'spring', stiffness: 120, damping: 22, delay: 0.15 }}
          />
        </span>
      )}
      <span className="text-xs text-mute-3">{label}</span>
    </div>
  )
}

function truncate(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}
