'use client'

import { AnimatePresence, motion } from 'motion/react'

export type ClashStripProps = {
  clashes: { goalId: string; goalTitle: string; reason: string }[]
  onSelect: (goalId: string) => void
}

export function ClashStrip({ clashes, onSelect }: ClashStripProps) {
  if (clashes.length === 0) return null

  return (
    <div className="flex flex-col gap-2">
      <span className="font-mono text-[10px] tracking-[0.14em] text-mute-3">WAT ER WRINGT</span>
      <div className="flex flex-wrap gap-2">
        <AnimatePresence initial={false}>
          {clashes.slice(0, 5).map((c, i) => (
            <motion.button
              key={`${c.goalId}-${c.reason}`}
              type="button"
              layout
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 400, damping: 34, delay: i * 0.03 }}
              onClick={() => onSelect(c.goalId)}
              className="flex items-center gap-2.5 border border-[rgba(212,97,74,0.32)] bg-[rgba(212,97,74,0.06)] px-3.5 py-2 text-left transition-colors duration-200 hover:border-[rgba(212,97,74,0.6)]"
            >
              <span className="h-2 w-2 flex-none bg-rust" />
              <span className="text-[12.5px] text-rust-soft">
                <span className="text-ink-dim">{c.goalTitle}:</span> {c.reason}
              </span>
            </motion.button>
          ))}
        </AnimatePresence>
      </div>
    </div>
  )
}
