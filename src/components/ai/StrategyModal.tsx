'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'

import { askStrategy, type Strategy } from '@/app/actions/ai'
import { createRequirements } from '@/app/actions/plan'
import { StrategyPanel } from '@/components/ai/StrategyPanel'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { useToast } from '@/components/ui/Toast'
import type { PlanGoal } from '@/lib/queries'

export type StrategyModalProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  goal: PlanGoal
  /** Fired after the picked requirements are saved. */
  onApplied?: () => void
}

const LABEL = 'font-mono text-[10px] uppercase tracking-[0.12em] leading-none text-mute-3'

/**
 * Asks the model what this goal takes, then lets you drop the parts you want
 * into the plan as requirements.
 */
export function StrategyModal({ open, onOpenChange, goal, onApplied }: StrategyModalProps) {
  const router = useRouter()
  const toast = useToast()

  const [loading, setLoading] = useState(false)
  const [strategy, setStrategy] = useState<Strategy | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set())
  const [saving, setSaving] = useState(false)

  // Guards against a slow first answer landing after a second question.
  const runId = useRef(0)
  const askedFor = useRef<string | null>(null)

  const run = useCallback(async () => {
    const id = runId.current + 1
    runId.current = id

    setLoading(true)
    setError(null)
    setStrategy(null)
    setSelected(new Set())

    const result = await askStrategy(goal.id)
    if (runId.current !== id) return

    if (result.ok) {
      setStrategy(result.data)
      const fresh = new Set<number>()
      result.data.requirements.forEach((item, index) => {
        if (!item.alreadyCovered) fresh.add(index)
      })
      setSelected(fresh)
    } else {
      setError(result.error)
    }
    setLoading(false)
  }, [goal.id])

  useEffect(() => {
    if (!open) return
    if (askedFor.current === goal.id) return
    askedFor.current = goal.id
    void run()
  }, [open, goal.id, run])

  function toggle(index: number) {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }

  async function apply() {
    if (!strategy || selected.size === 0 || saving) return

    const items = [...selected]
      .sort((a, b) => a - b)
      .map((index) => strategy.requirements[index])
      .filter((item): item is Strategy['requirements'][number] => Boolean(item))
      .map((item) => ({
        title: item.title,
        description: item.description || null,
        status: item.selfTaught ? 'self' : 'none',
      }))

    setSaving(true)
    const result = await createRequirements(goal.id, items)
    setSaving(false)

    if (!result.ok) {
      toast({ title: 'Toevoegen lukte niet', description: result.error, tone: 'bad' })
      return
    }

    const created = result.data.created
    toast({
      title: created === 1 ? 'Eén eis toegevoegd' : `${created} eisen toegevoegd`,
      description: goal.title,
      tone: 'ok',
    })

    // The advice is stale once the plan changed, so the next open asks again.
    askedFor.current = null
    setStrategy(null)
    setSelected(new Set())

    onApplied?.()
    router.refresh()
    onOpenChange(false)
  }

  const count = selected.size

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      size="xl"
      dismissable={!saving}
      eyebrow={loading ? 'Advies ophalen' : 'Advies'}
      title={goal.title}
      description="Wat dit doel vraagt aan kennis, papieren en cursussen."
      footer={
        strategy ? (
          <>
            <Button
              variant="ghost"
              size="md"
              disabled={loading || saving}
              onClick={() => {
                void run()
              }}
            >
              Opnieuw vragen
            </Button>
            <Button
              variant="primary"
              size="md"
              loading={saving}
              disabled={count === 0 || loading}
              onClick={() => {
                void apply()
              }}
            >
              {count === 1 ? 'Voeg 1 eis toe' : `Voeg ${count} eisen toe`}
            </Button>
          </>
        ) : undefined
      }
    >
      {loading ? <Loading /> : null}

      {!loading && error ? (
        <div
          role="alert"
          className="px-[16px] py-[14px]"
          style={{ border: '1px solid rgba(212,97,74,0.45)', background: 'rgba(212,97,74,0.08)' }}
        >
          <div className={LABEL}>Niet gelukt</div>
          <p className="m-0 mt-[10px] text-[13.5px] leading-[1.55] text-rust-soft">{error}</p>
          <div className="mt-[14px]">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void run()
              }}
            >
              Probeer opnieuw
            </Button>
          </div>
        </div>
      ) : null}

      {!loading && !error && strategy ? (
        <StrategyPanel strategy={strategy} selected={selected} onToggle={toggle} />
      ) : null}
    </Modal>
  )
}

function Loading() {
  return (
    <div>
      <div className="flex flex-col gap-[10px]" aria-hidden="true">
        <div className="skeleton" style={{ height: 76 }} />
        <div className="skeleton" style={{ height: 76 }} />
        <div className="skeleton" style={{ height: 76 }} />
      </div>

      <p className="m-0 mt-[16px] text-[13px] leading-[1.6] text-mute-3" role="status">
        Het model leest zich eerst in en zoekt op wat dit doel in de praktijk vraagt. Dat duurt een
        halve minuut, soms langer.
      </p>
    </div>
  )
}

export default StrategyModal
