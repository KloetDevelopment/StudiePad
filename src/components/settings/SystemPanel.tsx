'use client'

import { motion, useReducedMotion } from 'motion/react'

import { Button } from '@/components/ui/Button'
import { Chip } from '@/components/ui/Chip'
import { useToast } from '@/components/ui/Toast'
import { PALETTE } from '@/lib/design'

export type SystemPanelProps = {
  /** OPENAI_API_KEY is present, from aiEnabled(). */
  ai: boolean
  /** RESEND_API_KEY is present. */
  mail: boolean
  /** The background worker is configured, or has run at least once. */
  worker: boolean
  /** Already formatted on the server, so the client does not format dates. */
  lastRunLabel: string | null
}

type Part = {
  key: string
  label: string
  ok: boolean
  note: string
  detail?: string
}

const SPRING = { type: 'spring', stiffness: 380, damping: 32 } as const

/**
 * What is switched on. Only presence is shown, never a value, so this page can
 * explain a dead AI button without leaking a key.
 */
export function SystemPanel({ ai, mail, worker, lastRunLabel }: SystemPanelProps) {
  const toast = useToast()
  const reduce = useReducedMotion()

  const parts: Part[] = [
    {
      key: 'openai',
      label: 'OpenAI',
      ok: ai,
      note: 'Zonder deze sleutel doen de knoppen voor advies en cursussen zoeken niets.',
    },
    {
      key: 'resend',
      label: 'Resend',
      ok: mail,
      note: 'Zonder deze sleutel gaat er geen uitnodiging de deur uit. Je krijgt dan een link die je zelf doorstuurt.',
    },
    {
      key: 'worker',
      label: 'Achtergronddienst',
      ok: worker,
      note: 'Zonder deze dienst wordt geen enkele cursuspagina gecontroleerd en hoor je niets als een prijs of een datum verandert.',
      detail: lastRunLabel
        ? `Laatste controle: ${lastRunLabel}.`
        : 'Er heeft nog geen controle gedraaid.',
    },
  ]

  async function copyStatus() {
    const text = parts
      .map((part) => `${part.label}: ${part.ok ? 'ingesteld' : 'ontbreekt'}`)
      .join('\n')
    try {
      await navigator.clipboard.writeText(text)
      toast({ title: 'Status gekopieerd', tone: 'ok' })
    } catch {
      toast({ title: 'Kopiëren lukte niet', tone: 'bad' })
    }
  }

  return (
    <div>
      <ul className="m-0 list-none border border-edge bg-panel p-0">
        {parts.map((part, index) => (
          <motion.li
            key={part.key}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...SPRING, delay: index * 0.025 }}
            className="flex gap-[14px] border-b border-edge px-[18px] py-[15px] last:border-b-0"
          >
            <span
              aria-hidden="true"
              className="mt-[6px] block shrink-0"
              style={{ width: 8, height: 8, background: part.ok ? PALETTE.teal : PALETTE.rust }}
            />

            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-[10px]">
                <span className="text-[13.5px] font-semibold leading-[1.3] text-ink">
                  {part.label}
                </span>
                <Chip color={part.ok ? PALETTE.teal : PALETTE.rust} tone="soft">
                  {part.ok ? 'INGESTELD' : 'ONTBREEKT'}
                </Chip>
              </span>

              <span className="mt-[6px] block text-[12.5px] leading-[1.55] text-mute-2">
                {part.note}
              </span>

              {part.detail ? (
                <span className="mt-[5px] block font-mono text-[11px] leading-[1.5] text-mute-3">
                  {part.detail}
                </span>
              ) : null}
            </span>
          </motion.li>
        ))}
      </ul>

      <div className="mt-[16px]">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            void copyStatus()
          }}
        >
          Kopieer status
        </Button>
      </div>
    </div>
  )
}

export default SystemPanel
