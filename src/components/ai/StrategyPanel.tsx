'use client'

import { motion, useReducedMotion } from 'motion/react'

import type { Strategy } from '@/app/actions/ai'
import { Chip } from '@/components/ui/Chip'
import { PALETTE } from '@/lib/design'

type StrategyRequirement = Strategy['requirements'][number]
type Priority = StrategyRequirement['priority']
type Effort = StrategyRequirement['effort']

export type StrategyPanelProps = {
  strategy: Strategy
  /** Indexes into `strategy.requirements` that are ticked. */
  selected: ReadonlySet<number>
  onToggle: (index: number) => void
}

const SPRING = { type: 'spring', stiffness: 380, damping: 32 } as const
const LABEL = 'font-mono text-[10px] uppercase tracking-[0.12em] leading-none text-mute-3'

const PRIORITY: Record<Priority, { label: string; accent: string; chip: string }> = {
  must: { label: 'MOET', accent: PALETTE.amber, chip: PALETTE.amber },
  should: { label: 'ZOU MOETEN', accent: PALETTE.teal, chip: PALETTE.teal },
  nice: { label: 'MAG', accent: 'rgba(255,255,255,0.2)', chip: PALETTE.mute },
}

const EFFORT: Record<Effort, string> = {
  klein: 'KLEIN',
  gemiddeld: 'GEMIDDELD',
  groot: 'GROOT',
}

const CHECKBOX = [
  'mt-[3px] size-[16px] shrink-0 appearance-none rounded-none',
  'border border-[rgba(255,255,255,0.28)] bg-transparent',
  'transition-colors duration-[160ms] ease-[var(--ease-out-quint)]',
  'checked:border-amber checked:bg-amber',
  'disabled:cursor-not-allowed',
].join(' ')

/**
 * The presentational half of the strategy. State lives in the modal, this only
 * draws what came back and reports a tick.
 */
export function StrategyPanel({ strategy, selected, onToggle }: StrategyPanelProps) {
  const reduce = useReducedMotion()

  const ordered = strategy.requirements
    .map((item, index) => ({ item, index }))
    .sort((a, b) => a.item.order - b.item.order || a.index - b.index)

  return (
    <div className="flex flex-col" style={{ gap: 34 }}>
      {strategy.summary ? (
        <p className="m-0 text-[15px] leading-[1.6] text-ink-dim" style={{ maxWidth: 640 }}>
          {strategy.summary}
        </p>
      ) : null}

      {ordered.length > 0 ? (
        <section>
          <h3 className={`m-0 ${LABEL}`}>Wat je ervoor nodig hebt</h3>

          <div className="mt-[14px] flex flex-col gap-[10px]">
            {ordered.map(({ item, index }, position) => {
              const priority = PRIORITY[item.priority]
              const locked = item.alreadyCovered

              return (
                <motion.label
                  key={`${index}-${item.title}`}
                  initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
                  animate={{ opacity: locked ? 0.55 : 1, y: 0 }}
                  transition={{ ...SPRING, delay: position * 0.025 }}
                  className={`flex gap-[14px] px-[16px] py-[14px] ${locked ? 'cursor-default' : 'cursor-pointer'}`}
                  style={{
                    background: '#131617',
                    border: '1px solid rgba(255,255,255,0.08)',
                    borderLeft: `2px solid ${priority.accent}`,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={locked ? false : selected.has(index)}
                    disabled={locked}
                    onChange={() => onToggle(index)}
                    className={`${CHECKBOX} ${locked ? '' : 'cursor-pointer'}`}
                  />

                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold leading-[1.3] tracking-[-0.01em] text-ink">
                      {item.title}
                    </span>

                    {item.description ? (
                      <span className="mt-[6px] block text-[12.5px] leading-[1.55] text-mute-2">
                        {item.description}
                      </span>
                    ) : null}

                    <span className="mt-[10px] flex flex-wrap items-center gap-[6px]">
                      <Chip color={priority.chip} tone="soft">
                        {priority.label}
                      </Chip>
                      <Chip color={PALETTE.muted} tone="outline">
                        {EFFORT[item.effort]}
                      </Chip>
                      {item.selfTaught ? (
                        <Chip color={PALETTE.teal} tone="outline">
                          ZELF DOEN
                        </Chip>
                      ) : null}
                      {locked ? (
                        <Chip color={PALETTE.mute} tone="outline">
                          STAAT ER AL
                        </Chip>
                      ) : null}
                    </span>
                  </span>
                </motion.label>
              )
            })}
          </div>
        </section>
      ) : null}

      {strategy.risks.length > 0 ? (
        <section>
          <h3 className={`m-0 ${LABEL}`}>Wat er mis kan gaan</h3>

          <ul className="m-0 mt-[14px] flex list-none flex-col gap-[12px] p-0">
            {strategy.risks.map((risk, index) => (
              <motion.li
                key={`${index}-${risk.title}`}
                initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ ...SPRING, delay: index * 0.025 }}
                className="flex gap-[12px]"
              >
                <span
                  aria-hidden="true"
                  className="mt-[6px] block shrink-0"
                  style={{ width: 8, height: 8, background: PALETTE.rust }}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-semibold leading-[1.35] text-ink">
                    {risk.title}
                  </span>
                  {risk.body ? (
                    <span className="mt-[4px] block text-[12.5px] leading-[1.55] text-mute-2">
                      {risk.body}
                    </span>
                  ) : null}
                </span>
              </motion.li>
            ))}
          </ul>
        </section>
      ) : null}

      {strategy.sequence ? (
        <section>
          <h3 className={`m-0 ${LABEL}`}>Volgorde</h3>

          <div className="mt-[14px] border border-edge-2 bg-lane px-[16px] py-[14px]">
            <p className="m-0 text-[13.5px] leading-[1.65] text-ink-dim">{strategy.sequence}</p>
          </div>
        </section>
      ) : null}
    </div>
  )
}

export default StrategyPanel
