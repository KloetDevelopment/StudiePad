'use client'

import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useState, useTransition } from 'react'

import { markAlertsRead } from '@/app/actions/plan'
import { Button } from '@/components/ui/Button'
import { useToast } from '@/components/ui/Toast'
import { PALETTE, whenLabel } from '@/lib/design'
import type { AlertRow } from '@/lib/queries'

const MARK: Record<AlertRow['severity'], { background: string; border: string }> = {
  alert: { background: PALETTE.rust, border: PALETTE.rust },
  attention: { background: PALETTE.amber, border: PALETTE.amber },
  info: { background: 'transparent', border: 'rgba(255,255,255,0.3)' },
}

export type AlertFeedProps = {
  alerts: AlertRow[]
}

export function AlertFeed({ alerts }: AlertFeedProps) {
  const toast = useToast()
  const reduce = useReducedMotion()
  const [pending, startTransition] = useTransition()
  /** Lokaal alvast gelezen, zodat het niet wacht op de server. */
  const [read, setRead] = useState<string[]>([])

  const unread = alerts.filter((a) => a.readAt === null && !read.includes(a.id))

  function readAll() {
    if (unread.length === 0) return
    setRead((prev) => [...prev, ...unread.map((a) => a.id)])
    startTransition(async () => {
      const res = await markAlertsRead()
      if (!res.ok) toast({ title: 'Dat lukte niet', description: res.error, tone: 'bad' })
    })
  }

  function readOne(id: string) {
    if (read.includes(id)) return
    setRead((prev) => [...prev, id])
    startTransition(async () => {
      const res = await markAlertsRead([id])
      if (!res.ok) toast({ title: 'Dat lukte niet', description: res.error, tone: 'bad' })
    })
  }

  return (
    <section className="w-full max-w-[820px]">
      <div className="flex items-center justify-between gap-[16px]">
        <div className="font-mono text-[10.5px] uppercase leading-none tracking-[0.14em] text-mute-3">
          MELDINGEN
        </div>

        {unread.length > 0 ? (
          <Button variant="ghost" size="sm" loading={pending} onClick={readAll}>
            Alles gelezen
          </Button>
        ) : null}
      </div>

      {alerts.length === 0 ? (
        <div className="mt-[20px] border border-dashed border-[rgba(255,255,255,0.16)] px-[22px] py-[26px] text-[13.5px] leading-[1.6] text-mute">
          Er is nog niets veranderd. Zodra een prijs, een datum of het aantal plekken op een
          bewaakte pagina anders is, staat het hier.
        </div>
      ) : (
        <div className="mt-[20px] flex flex-col gap-[8px]">
          <AnimatePresence initial={false}>
            {alerts.map((alert) => (
              <AlertItem
                key={alert.id}
                alert={alert}
                unread={alert.readAt === null && !read.includes(alert.id)}
                reduce={Boolean(reduce)}
                onRead={() => readOne(alert.id)}
              />
            ))}
          </AnimatePresence>
        </div>
      )}
    </section>
  )
}

function AlertItem({
  alert,
  unread,
  reduce,
  onRead,
}: {
  alert: AlertRow
  unread: boolean
  reduce: boolean
  onRead: () => void
}) {
  const mark = MARK[alert.severity]
  const [head, tail] = splitTitle(alert.title)

  return (
    <motion.button
      type="button"
      layout
      onClick={onRead}
      aria-label={unread ? 'Markeer als gelezen' : undefined}
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
      animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0 }}
      exit={
        reduce
          ? { opacity: 0, transition: { duration: 0.16 } }
          : { opacity: 0, x: 16, transition: { duration: 0.18, ease: [0.4, 0, 1, 1] } }
      }
      transition={
        reduce ? { duration: 0.18 } : { type: 'spring', stiffness: 420, damping: 34, mass: 0.7 }
      }
      className="flex w-full cursor-pointer gap-[14px] border border-edge text-left"
      style={{
        background: unread ? '#131617' : '#101314',
        padding: '18px 22px',
        borderLeft: unread ? '1px solid #e0a458' : undefined,
      }}
    >
      <span
        aria-hidden="true"
        className="mt-[5px] block size-[8px] shrink-0"
        style={{ background: mark.background, border: `1px solid ${mark.border}` }}
      />

      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] leading-[1.45] text-ink">
          <strong className="font-semibold">{head}</strong>
          {tail}
        </span>

        {alert.body ? (
          <span className="mt-[6px] block text-[13px] leading-[1.55] text-ink-dim">
            {alert.body}
          </span>
        ) : null}

        <span
          suppressHydrationWarning
          className="mt-[10px] block font-mono text-[11px] uppercase leading-none tracking-[0.08em] text-mute-3"
        >
          {whenLabel(alert.createdAt)}
          {alert.courseTitle ? ` · ${alert.courseTitle}` : ''}
        </span>
      </span>
    </motion.button>
  )
}

/**
 * "Prijs gedaald: 495 naar 425" leest beter als het stuk voor de dubbele punt
 * vet staat. Zit er geen scheiding in, dan gaat de hele titel vet.
 */
function splitTitle(title: string): [string, string] {
  const match = /^(.{2,}?[:,])(\s+)(.+)$/.exec(title)
  if (!match) return [title, '']
  return [match[1], `${match[2]}${match[3]}`]
}

export default AlertFeed
