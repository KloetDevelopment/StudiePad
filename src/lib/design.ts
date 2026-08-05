import type {
  Availability,
  EnrollmentState,
  GoalStatus,
  MonitorState,
  RequirementStatus,
} from '@/db/schema'

/** The palette the whole app draws from. Hex, because three.js needs it too. */
export const PALETTE = {
  amber: '#e0a458',
  amberSoft: '#e8c08a',
  teal: '#6ba3a0',
  tealSoft: '#8fc4c1',
  rust: '#d4614a',
  rustSoft: '#e08b7a',
  ink: '#e8e6e3',
  mute: '#8b8f94',
  muted: '#6f7276',
  ghost: 'rgba(255,255,255,0.14)',
} as const

/** Colours offered when you add a person. */
export const PERSON_COLORS = [
  '#e0a458',
  '#6ba3a0',
  '#c98fb8',
  '#8fa9d8',
  '#c9b26b',
  '#87b06a',
] as const

type Token = { label: string; fg: string; dot: string; bg: string; border: string }

export const GOAL_STATUS: Record<GoalStatus, Token> = {
  idea: {
    label: 'Idee',
    fg: PALETTE.mute,
    dot: 'rgba(255,255,255,0.3)',
    bg: 'rgba(255,255,255,0.05)',
    border: 'rgba(255,255,255,0.2)',
  },
  later: {
    label: 'Later',
    fg: PALETTE.tealSoft,
    dot: PALETTE.teal,
    bg: 'rgba(107,163,160,0.12)',
    border: 'rgba(107,163,160,0.5)',
  },
  active: {
    label: 'Loopt',
    fg: PALETTE.tealSoft,
    dot: PALETTE.teal,
    bg: 'rgba(107,163,160,0.12)',
    border: 'rgba(107,163,160,0.5)',
  },
  done: {
    label: 'Afgerond',
    fg: PALETTE.mute,
    dot: PALETTE.mute,
    bg: 'rgba(255,255,255,0.05)',
    border: 'rgba(255,255,255,0.18)',
  },
}

export const REQUIREMENT_STATUS: Record<RequirementStatus, Token> = {
  none: {
    label: 'Niets gepland',
    fg: PALETTE.rustSoft,
    dot: PALETTE.rust,
    bg: 'rgba(212,97,74,0.05)',
    border: 'rgba(212,97,74,0.35)',
  },
  risk: {
    label: 'Risico',
    fg: PALETTE.rustSoft,
    dot: PALETTE.rust,
    bg: 'rgba(212,97,74,0.05)',
    border: 'rgba(212,97,74,0.35)',
  },
  option: {
    label: 'Optie',
    fg: PALETTE.amberSoft,
    dot: PALETTE.amber,
    bg: '#131617',
    border: 'rgba(255,255,255,0.08)',
  },
  planned: {
    label: 'Gepland',
    fg: PALETTE.amberSoft,
    dot: PALETTE.amber,
    bg: '#131617',
    border: 'rgba(255,255,255,0.08)',
  },
  self: {
    label: 'Zelf doen',
    fg: PALETTE.tealSoft,
    dot: PALETTE.teal,
    bg: '#131617',
    border: 'rgba(255,255,255,0.08)',
  },
  covered: {
    label: 'Gedekt',
    fg: PALETTE.tealSoft,
    dot: PALETTE.teal,
    bg: '#131617',
    border: 'rgba(255,255,255,0.08)',
  },
}

export const ENROLLMENT_STATE: Record<EnrollmentState, { label: string; fg: string }> = {
  option: { label: 'Optie', fg: PALETTE.mute },
  planned: { label: 'Gepland', fg: PALETTE.amberSoft },
  booked: { label: 'Geboekt', fg: PALETTE.tealSoft },
  waitlist: { label: 'Wachtlijst', fg: PALETTE.rustSoft },
  done: { label: 'Afgerond', fg: PALETTE.mute },
}

export const AVAILABILITY: Record<Availability, { label: string; fg: string; dot: string }> = {
  unknown: { label: 'Onbekend', fg: PALETTE.mute, dot: 'transparent' },
  open: { label: 'Plek bevestigd', fg: PALETTE.tealSoft, dot: PALETTE.teal },
  limited: { label: 'Bijna vol', fg: PALETTE.amberSoft, dot: PALETTE.amber },
  full: { label: 'Vol', fg: PALETTE.rustSoft, dot: PALETTE.rust },
  waitlist: { label: 'Wachtlijst', fg: PALETTE.rustSoft, dot: PALETTE.rust },
  unpublished: { label: 'Niets gepubliceerd', fg: PALETTE.mute, dot: 'transparent' },
}

export const MONITOR_STATUS: Record<MonitorState, { label: string; fg: string; border: string }> = {
  ok: { label: 'OK', fg: PALETTE.tealSoft, border: 'rgba(107,163,160,0.5)' },
  attention: { label: 'LET OP', fg: PALETTE.amberSoft, border: 'rgba(224,164,88,0.55)' },
  alert: { label: 'ALARM', fg: PALETTE.rustSoft, border: 'rgba(212,97,74,0.6)' },
  waiting: { label: 'WACHT', fg: PALETTE.mute, border: 'rgba(255,255,255,0.18)' },
  error: { label: 'FOUT', fg: PALETTE.rustSoft, border: 'rgba(212,97,74,0.6)' },
}

/** Left border colour of a monitored row. */
export function monitorAccent(status: MonitorState): string {
  if (status === 'ok') return PALETTE.teal
  if (status === 'attention') return PALETTE.amber
  if (status === 'alert' || status === 'error') return PALETTE.rust
  return 'rgba(255,255,255,0.14)'
}

/* --------------------------------------------------------------- format -- */

const EUR = new Intl.NumberFormat('nl-NL', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
})

export function money(cents: number | null | undefined, fallback = '—'): string {
  if (cents == null) return fallback
  return EUR.format(cents / 100).replace(/ /g, ' ')
}

const MONTHS = [
  'jan',
  'feb',
  'mrt',
  'apr',
  'mei',
  'jun',
  'jul',
  'aug',
  'sep',
  'okt',
  'nov',
  'dec',
]

/** "2027-06-14" reads as "14 jun 2027". Accepts a Date or an ISO date string. */
export function shortDate(value: string | Date | null | undefined, fallback = '—'): string {
  if (!value) return fallback
  const d = typeof value === 'string' ? new Date(value + (value.length === 10 ? 'T12:00:00Z' : '')) : value
  if (Number.isNaN(d.getTime())) return fallback
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

export function monthYear(value: string | Date | null | undefined, fallback = '—'): string {
  if (!value) return fallback
  const d = typeof value === 'string' ? new Date(value + (value.length === 10 ? 'T12:00:00Z' : '')) : value
  if (Number.isNaN(d.getTime())) return fallback
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

export function isoDate(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const d = typeof value === 'string' ? new Date(value) : value
  if (Number.isNaN(d.getTime())) return null
  return d.toISOString().slice(0, 10)
}

/** "vandaag 06:12", "gisteren 18:07" or "28 jul 07:55". */
export function whenLabel(value: Date | string | null | undefined, now = new Date()): string {
  if (!value) return '—'
  const d = typeof value === 'string' ? new Date(value) : value
  if (Number.isNaN(d.getTime())) return '—'
  const time = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
  const days = Math.floor((startOfDay(now) - startOfDay(d)) / 86_400_000)
  if (days === 0) return `vandaag ${time}`
  if (days === 1) return `gisteren ${time}`
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${time}`
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** Reads a course date the way the UI wants it: real date wins, note is the fallback. */
export function courseWhen(
  startsOn: string | null | undefined,
  dateNote: string | null | undefined,
): { text: string; exact: boolean } {
  if (startsOn) return { text: shortDate(startsOn), exact: true }
  if (dateNote) return { text: dateNote, exact: false }
  return { text: 'geen datum', exact: false }
}

/** "zelfbouwcursussen.nl/cursus-metselen" out of a full URL. */
export function prettyUrl(url: string): string {
  try {
    const u = new URL(url)
    return `${u.host.replace(/^www\./, '')}${u.pathname.replace(/\/$/, '')}`
  } catch {
    return url
  }
}

export function coursePrice(
  priceCents: number | null | undefined,
  priceNote: string | null | undefined,
): string {
  if (priceCents != null) return money(priceCents)
  if (priceNote) return priceNote
  return 'onbekend'
}
