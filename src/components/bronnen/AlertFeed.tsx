'use client'

import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useMemo, useState, useTransition } from 'react'

import { markAlertsRead } from '@/app/actions/plan'
import { Button } from '@/components/ui/Button'
import { useToast } from '@/components/ui/Toast'
import type { AlertEvidence } from '@/db/schema'
import { PALETTE, prettyUrl, whenLabel } from '@/lib/design'
import type { AlertRow } from '@/lib/queries'

const MARK: Record<AlertRow['severity'], { background: string; border: string }> = {
  alert: { background: PALETTE.rust, border: PALETTE.rust },
  attention: { background: PALETTE.amber, border: PALETTE.amber },
  info: { background: 'transparent', border: 'rgba(255,255,255,0.3)' },
}

type Filter = 'alles' | 'alarm' | 'wijzigingen'

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'alles', label: 'ALLES' },
  { id: 'alarm', label: 'ALLEEN ALARM' },
  { id: 'wijzigingen', label: 'ALLEEN WIJZIGINGEN' },
]

function matches(filter: Filter, severity: AlertRow['severity']): boolean {
  if (filter === 'alarm') return severity === 'alert'
  if (filter === 'wijzigingen') return severity !== 'alert'
  return true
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
  const [filter, setFilter] = useState<Filter>('alles')

  const unread = alerts.filter((a) => a.readAt === null && !read.includes(a.id))

  const counts = useMemo(() => {
    const alarm = alerts.filter((a) => a.severity === 'alert').length
    return { alles: alerts.length, alarm, wijzigingen: alerts.length - alarm }
  }, [alerts])

  const shown = useMemo(() => alerts.filter((a) => matches(filter, a.severity)), [alerts, filter])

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
        <>
          <div className="mt-[16px] flex flex-wrap items-center gap-[6px]">
            {FILTERS.map((option) => (
              <FilterToggle
                key={option.id}
                label={option.label}
                count={counts[option.id]}
                active={filter === option.id}
                onClick={() => setFilter(option.id)}
              />
            ))}
          </div>

          <div className="mt-[14px] flex flex-col gap-[8px]">
            <AnimatePresence initial={false}>
              {shown.map((alert) => (
                <AlertItem
                  key={alert.id}
                  alert={alert}
                  unread={alert.readAt === null && !read.includes(alert.id)}
                  reduce={Boolean(reduce)}
                  onRead={() => readOne(alert.id)}
                />
              ))}
            </AnimatePresence>

            {shown.length === 0 ? (
              <div className="border border-dashed border-[rgba(255,255,255,0.16)] px-[22px] py-[20px] text-[13px] leading-[1.6] text-mute">
                Geen meldingen in deze selectie.
              </div>
            ) : null}
          </div>
        </>
      )}
    </section>
  )
}

function FilterToggle({
  label,
  count,
  active,
  onClick,
}: {
  label: string
  count: number
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className="cursor-pointer border font-mono text-[10px] uppercase leading-none tracking-[0.12em] transition-colors duration-[160ms]"
      style={{
        padding: '7px 11px',
        color: active ? PALETTE.amber : PALETTE.muted,
        borderColor: active ? 'rgba(224,164,88,0.55)' : 'rgba(255,255,255,0.1)',
        background: active ? 'rgba(224,164,88,0.1)' : 'transparent',
      }}
    >
      {label}
      <span className="tabular ml-[8px] opacity-60">{count}</span>
    </button>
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

  const evidence = alert.evidence
  const failed = Boolean(evidence?.error)
  const hasEvidence = Boolean(
    evidence &&
      (evidence.url ||
        evidence.checkedAt ||
        evidence.method ||
        evidence.httpStatus != null ||
        evidence.snippet ||
        evidence.error ||
        (evidence.changes && evidence.changes.length > 0)),
  )

  // Een mislukte controle staat meteen open, daar wil je de reden van zien.
  const [open, setOpen] = useState(failed)

  return (
    <motion.div
      // Alleen de positie animeert. De hoogte komt uit het uitklapblok zelf,
      // zodat de kaart niet twee keer tegelijk van formaat verandert.
      layout="position"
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
      className="w-full border border-edge"
      style={{
        background: unread ? '#131617' : '#101314',
        borderLeft: unread ? '1px solid #e0a458' : undefined,
      }}
    >
      <button
        type="button"
        onClick={onRead}
        aria-label={unread ? 'Markeer als gelezen' : undefined}
        className="flex w-full cursor-pointer gap-[14px] text-left"
        style={{ padding: '18px 22px' }}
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
      </button>

      {hasEvidence && evidence ? (
        <div className="border-t border-edge">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={`bewijs-${alert.id}`}
            onClick={() => setOpen((v) => !v)}
            className="w-full cursor-pointer px-[22px] py-[11px] text-left font-mono text-[10px] uppercase leading-none tracking-[0.12em] transition-colors duration-[160ms]"
            style={{ color: failed ? PALETTE.rustSoft : PALETTE.muted }}
          >
            <span aria-hidden="true" className="mr-[8px] inline-block w-[7px]">
              {open ? '-' : '+'}
            </span>
            HOE WEET JE DAT?
          </button>

          {/* De id hangt aan deze vaste laag, zodat aria-controls ook dichtgeklapt klopt. */}
          <div id={`bewijs-${alert.id}`}>
            <AnimatePresence initial={false}>
              {open ? (
                <motion.div
                  key="bewijs"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  style={{ overflow: 'hidden' }}
                  transition={
                    reduce
                      ? { duration: 0.01 }
                      : {
                          height: { type: 'spring', stiffness: 380, damping: 36, mass: 0.8 },
                          opacity: { duration: 0.18 },
                        }
                  }
                >
                  <Evidence evidence={evidence} />
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        </div>
      ) : null}
    </motion.div>
  )
}

/* ----------------------------------------------------------------- bewijs -- */

function Evidence({ evidence }: { evidence: AlertEvidence }) {
  const reader = readerLabel(evidence.method)
  const changes = evidence.changes ?? []
  const status = evidence.httpStatus

  return (
    <div className="flex flex-col gap-[12px] border-t border-edge px-[22px] py-[16px]">
      {evidence.error ? (
        <div
          className="flex flex-wrap items-baseline gap-x-[10px] gap-y-[4px] border px-[12px] py-[10px]"
          style={{ borderColor: 'rgba(212,97,74,0.4)', background: 'rgba(212,97,74,0.08)' }}
        >
          <span className="text-[12.5px] leading-[1.5] text-rust-soft">{evidence.error}</span>
          {evidence.failureCount != null ? (
            <span className="tabular font-mono text-[10px] uppercase leading-none tracking-[0.12em] text-rust">
              {evidence.failureCount === 1
                ? '1 keer mislukt'
                : `${evidence.failureCount} keer mislukt`}
            </span>
          ) : null}
        </div>
      ) : null}

      {evidence.url ? (
        <Line label="PAGINA">
          <a
            href={evidence.url}
            target="_blank"
            rel="noreferrer noopener"
            className="truncate-url block hover:text-amber"
          >
            {prettyUrl(evidence.url)}
          </a>
        </Line>
      ) : null}

      {evidence.checkedAt ? (
        <Line label="GELEZEN">
          <span suppressHydrationWarning>{whenLabel(evidence.checkedAt)}</span>
        </Line>
      ) : null}

      {reader ? <Line label="DOOR">{reader}</Line> : null}

      {status != null ? (
        <Line label="HTTP">
          <span className="tabular font-mono text-[12px]" style={{ color: statusColor(status) }}>
            {status}
          </span>
        </Line>
      ) : null}

      {changes.length > 0 ? (
        <div className="border border-edge">
          <div
            className="grid gap-[12px] border-b border-edge px-[12px] py-[8px]"
            style={{ gridTemplateColumns: '1.1fr 1fr 1fr' }}
          >
            <Head>VELD</Head>
            <Head>WAS</Head>
            <Head>NU</Head>
          </div>

          {changes.map((change, i) => (
            <div
              key={`${change.field}-${i}`}
              className="grid gap-[12px] px-[12px] py-[9px]"
              style={{
                gridTemplateColumns: '1.1fr 1fr 1fr',
                borderTop: i === 0 ? undefined : '1px solid rgba(255,255,255,0.05)',
              }}
            >
              <span className="min-w-0 break-words text-[12.5px] leading-[1.45] text-mute">
                {fieldLabel(change.field)}
              </span>
              <span className="min-w-0 break-words font-mono text-[11.5px] leading-[1.45] text-mute-3">
                {change.before ?? 'leeg'}
              </span>
              <span className="min-w-0 break-words font-mono text-[11.5px] leading-[1.45] text-ink-dim">
                {change.after ?? 'leeg'}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {evidence.snippet ? (
        <div>
          <div className="mb-[6px] font-mono text-[10px] uppercase leading-none tracking-[0.12em] text-mute-3">
            STUK VAN DE PAGINA
          </div>
          <pre
            className="max-h-[180px] overflow-auto whitespace-pre-wrap break-words border border-edge px-[12px] py-[10px] font-mono text-[11px] leading-[1.6] text-mute"
            style={{ background: 'rgba(255,255,255,0.03)' }}
          >
            {evidence.snippet}
          </pre>
        </div>
      ) : null}
    </div>
  )
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-[12px]" style={{ gridTemplateColumns: '104px minmax(0,1fr)' }}>
      <div className="pt-[2px] font-mono text-[10px] uppercase leading-none tracking-[0.12em] text-mute-3">
        {label}
      </div>
      <div className="min-w-0 text-[12.5px] leading-[1.45] text-ink-dim">{children}</div>
    </div>
  )
}

function Head({ children }: { children: React.ReactNode }) {
  return (
    <div className="font-mono text-[10px] uppercase leading-none tracking-[0.12em] text-mute-3">
      {children}
    </div>
  )
}

function statusColor(status: number): string {
  if (status >= 400) return PALETTE.rustSoft
  if (status >= 300) return PALETTE.amberSoft
  return PALETTE.tealSoft
}

/** Wie de pagina gelezen heeft. Onbekende waarden blijven staan zoals ze zijn. */
function readerLabel(method: string | null | undefined): string | null {
  if (!method) return null
  if (method === 'ai') return 'AI-lezer'
  if (method === 'heuristiek') return 'tekstlezer'
  return method
}

const FIELD_LABELS: Record<string, string> = {
  price_cents: 'prijs',
  priceCents: 'prijs',
  price_note: 'prijsnotitie',
  priceNote: 'prijsnotitie',
  starts_on: 'startdatum',
  startsOn: 'startdatum',
  date_note: 'datumnotitie',
  dateNote: 'datumnotitie',
  availability: 'beschikbaarheid',
  seats_left: 'plekken over',
  seatsLeft: 'plekken over',
  title: 'titel',
  url: 'url',
}

function fieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? field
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
