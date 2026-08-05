import type { AlertEvidence, AlertSeverity, Availability, MonitorState } from '@/db/schema'
import { AVAILABILITY, money, shortDate } from '@/lib/design'

/**
 * Vergelijkt een verse meting met de vorige en bepaalt wat een melding waard
 * is. Ongewijzigde velden leveren nooit een melding op.
 *
 * Elke melding krijgt bewijs mee: de link die gelezen is, hoe die gelezen is,
 * de http-status, wat er per veld veranderde en het stukje pagina waar de
 * waarde vandaan komt. Zo kan de gebruiker de bewering nakijken in plaats van
 * hem te geloven.
 */

export type AlertKind =
  | 'price_changed'
  | 'date_found'
  | 'date_changed'
  | 'sold_out'
  | 'seats_open'
  | 'seats_low'
  | 'page_gone'
  | 'scrape_failed'
  | 'scrape_recovered'

export type AlertDraft = {
  kind: AlertKind
  severity: AlertSeverity
  title: string
  body: string
  evidence: AlertEvidence
}

export type DiffState = {
  priceCents: number | null
  startsOn: string | null
  availability: Availability
  seatsLeft: number | null
}

export type DiffCourse = {
  title: string
}

/**
 * De stukjes pagina waar de uitlezer zijn waarden vandaan haalde. De heuristiek
 * vult ze; leest de AI de pagina, dan blijven ze leeg, want dan is er geen
 * fragment aan te wijzen.
 */
export type ExtractSnippets = {
  price: string | null
  date: string | null
  seats: string | null
  availability: string | null
}

export const NO_SNIPPETS: ExtractSnippets = {
  price: null,
  date: null,
  seats: null,
  availability: null,
}

/** Wat er van de controle zelf bekend is, los van wat er veranderde. */
export type CheckEvidence = {
  /** De pagina die daadwerkelijk gelezen is, dus na omleidingen. */
  url: string | null
  /** 'ai' of 'heuristiek'. Null zolang de pagina niet gelezen is. */
  method: string | null
  httpStatus: number | null
  /** ISO-tijd van deze controle. */
  checkedAt: string
  snippets: ExtractSnippets
}

/** Wat er bekend is over een mislukte controle. */
export type FailureEvidence = {
  url: string | null
  method: string | null
  httpStatus: number | null
  checkedAt: string
  error: string
  /** Hoeveel controles er nu op rij mislukt zijn, deze meegerekend. */
  failureCount: number
}

/** Wat er bekend is als de pagina het na een storing weer doet. */
export type RecoveryEvidence = {
  url: string | null
  method: string | null
  httpStatus: number | null
  checkedAt: string
  /** Hoeveel controles er mislukten voordat deze slaagde. */
  failureCount: number
  /** De fout van de laatste mislukte poging, als die bewaard was. */
  lastError: string | null
}

const SOLD_OUT: readonly Availability[] = ['full', 'waitlist']
const HAS_ROOM: readonly Availability[] = ['open', 'limited']

/** Onder een euro verschil is ruis: btw-afronding, een cent, een andere weergave. */
const PRICE_FLOOR_CENTS = 100
const LOW_SEATS = 3

/** Vanaf hier is een storing geen incident meer maar een kapotte link. */
export const FAILURES_BEFORE_ALARM = 3

/** Veldnamen in het bewijs, in gewoon Nederlands zodat ze leesbaar zijn. */
const FIELD = {
  price: 'prijs',
  date: 'startdatum',
  availability: 'beschikbaarheid',
  seats: 'vrije plaatsen',
} as const

function isSoldOut(state: Availability): boolean {
  return SOLD_OUT.includes(state)
}

function hasRoom(state: Availability): boolean {
  return HAS_ROOM.includes(state)
}

function euro(cents: number): string {
  return money(cents, 'onbekend')
}

function day(value: string): string {
  return shortDate(value, 'onbekend')
}

/* ---------------------------------------------------------------- bewijs -- */

type Change = { field: string; before: string | null; after: string | null }

/** Onbekend blijft null. We verzinnen geen waarde die de pagina niet gaf. */
function priceText(cents: number | null): string | null {
  return cents === null ? null : euro(cents)
}

function dateText(value: string | null): string | null {
  return value === null ? null : day(value)
}

function seatsText(value: number | null): string | null {
  return value === null ? null : String(value)
}

function availabilityText(value: Availability): string {
  return AVAILABILITY[value].label
}

/** Alles wat er tussen twee metingen veranderde, veld voor veld. */
function changesBetween(prev: DiffState, next: DiffState): Change[] {
  const changes: Change[] = []

  if (prev.priceCents !== next.priceCents) {
    changes.push({
      field: FIELD.price,
      before: priceText(prev.priceCents),
      after: priceText(next.priceCents),
    })
  }
  if (prev.startsOn !== next.startsOn) {
    changes.push({
      field: FIELD.date,
      before: dateText(prev.startsOn),
      after: dateText(next.startsOn),
    })
  }
  if (prev.availability !== next.availability) {
    changes.push({
      field: FIELD.availability,
      before: availabilityText(prev.availability),
      after: availabilityText(next.availability),
    })
  }
  if (prev.seatsLeft !== next.seatsLeft) {
    changes.push({
      field: FIELD.seats,
      before: seatsText(prev.seatsLeft),
      after: seatsText(next.seatsLeft),
    })
  }

  return changes
}

/**
 * Elke melding uit dezelfde controle draagt de volledige lijst wijzigingen, en
 * daarnaast het fragment van het veld waar die melding over gaat.
 */
function evidenceFor(
  check: CheckEvidence,
  changes: Change[],
  snippet: string | null,
): AlertEvidence {
  return {
    url: check.url,
    method: check.method,
    httpStatus: check.httpStatus,
    checkedAt: check.checkedAt,
    changes,
    snippet,
    error: null,
    failureCount: null,
  }
}

/* -------------------------------------------------------------- meldingen -- */

/**
 * Zonder vorige meting is er niets om mee te vergelijken. De eerste controle
 * van een nieuwe bewaking blijft daarom stil, anders krijgt iemand die tien
 * cursussen toevoegt meteen tien mails.
 */
export function buildAlerts(
  prev: DiffState | null,
  next: DiffState,
  course: DiffCourse,
  check: CheckEvidence,
): AlertDraft[] {
  if (!prev) return []
  const drafts: AlertDraft[] = []
  const changes = changesBetween(prev, next)
  const snip = check.snippets

  if (
    prev.priceCents !== null &&
    next.priceCents !== null &&
    Math.abs(next.priceCents - prev.priceCents) >= PRICE_FLOOR_CENTS
  ) {
    drafts.push({
      kind: 'price_changed',
      severity: 'attention',
      title: `Prijs veranderd: ${course.title}`,
      body: `De prijs ging van ${euro(prev.priceCents)} naar ${euro(next.priceCents)}.`,
      evidence: evidenceFor(check, changes, snip.price),
    })
  }

  if (prev.startsOn === null && next.startsOn !== null) {
    drafts.push({
      kind: 'date_found',
      severity: 'attention',
      title: `Startdatum bekend: ${course.title}`,
      body: `De cursus staat nu op ${day(next.startsOn)}.`,
      evidence: evidenceFor(check, changes, snip.date),
    })
  } else if (prev.startsOn !== null && next.startsOn !== null && prev.startsOn !== next.startsOn) {
    drafts.push({
      kind: 'date_changed',
      severity: 'attention',
      title: `Startdatum verschoven: ${course.title}`,
      body: `De startdatum ging van ${day(prev.startsOn)} naar ${day(next.startsOn)}.`,
      evidence: evidenceFor(check, changes, snip.date),
    })
  }

  if (isSoldOut(next.availability) && !isSoldOut(prev.availability)) {
    drafts.push({
      kind: 'sold_out',
      severity: 'alert',
      title:
        next.availability === 'waitlist'
          ? `Alleen nog wachtlijst: ${course.title}`
          : `Vol: ${course.title}`,
      body:
        next.availability === 'waitlist'
          ? 'Aanmelden kan volgens de pagina alleen nog via de wachtlijst.'
          : 'De pagina meldt dat er geen plek meer is.',
      evidence: evidenceFor(check, changes, snip.availability),
    })
  }

  if (isSoldOut(prev.availability) && hasRoom(next.availability)) {
    const extra =
      next.seatsLeft !== null && next.seatsLeft > 0
        ? ` Er staan nu ${next.seatsLeft} plekken open.`
        : ''
    drafts.push({
      kind: 'seats_open',
      severity: 'attention',
      title: `Weer plek: ${course.title}`,
      body: `De cursus stond op vol en is nu weer open.${extra}`,
      evidence: evidenceFor(check, changes, snip.availability),
    })
  }

  if (
    next.seatsLeft !== null &&
    next.seatsLeft > 0 &&
    next.seatsLeft <= LOW_SEATS &&
    (prev.seatsLeft === null || prev.seatsLeft > next.seatsLeft)
  ) {
    const plural = next.seatsLeft === 1 ? 'plek' : 'plekken'
    drafts.push({
      kind: 'seats_low',
      severity: 'attention',
      title: `Nog ${next.seatsLeft} ${plural}: ${course.title}`,
      body: `De pagina meldt nog ${next.seatsLeft} vrije ${plural}. Wachten kost je de plaats.`,
      evidence: evidenceFor(check, changes, snip.seats ?? snip.availability),
    })
  }

  return drafts
}

/**
 * Een mislukte controle is nieuws, meteen de eerste keer. Pas bij de derde keer
 * op rij wordt het een alarm en heet het page_gone, want dan is de link zelf
 * verdacht en niet de dag.
 */
export function scrapeFailedAlert(course: DiffCourse, info: FailureEvidence): AlertDraft {
  const alarm = info.failureCount >= FAILURES_BEFORE_ALARM
  const count =
    info.failureCount === 1
      ? 'De controle mislukte'
      : `${info.failureCount} controles op rij mislukten`
  // De fouttekst noemt de status vaak al. Twee keer hetzelfde getal leest niet.
  const known = info.httpStatus !== null && info.error.includes(String(info.httpStatus))
  const status = info.httpStatus === null || known ? '' : ` De server gaf status ${info.httpStatus}.`

  return {
    kind: alarm ? 'page_gone' : 'scrape_failed',
    severity: alarm ? 'alert' : 'attention',
    title: alarm ? `Pagina niet bereikbaar: ${course.title}` : `Controle mislukt: ${course.title}`,
    body: alarm
      ? `${count}: ${info.error}.${status} Controleer de link bij Bronnen, de pagina is waarschijnlijk verplaatst of weg.`
      : `${count}: ${info.error}.${status} De volgende poging staat gepland. Blijft het misgaan, dan krijg je bij de derde keer een alarm.`,
    evidence: {
      url: info.url,
      method: info.method,
      httpStatus: info.httpStatus,
      checkedAt: info.checkedAt,
      changes: [],
      snippet: null,
      error: info.error,
      failureCount: info.failureCount,
    },
  }
}

/** Eenmalig bericht dat de pagina het weer doet, zodat een storing een einde krijgt. */
export function scrapeRecoveredAlert(course: DiffCourse, info: RecoveryEvidence): AlertDraft {
  const count =
    info.failureCount === 1 ? '1 mislukte controle' : `${info.failureCount} mislukte controles`
  const last = info.lastError === null ? '' : ` De laatste fout was: ${info.lastError}.`

  return {
    kind: 'scrape_recovered',
    severity: 'info',
    title: `Pagina weer bereikbaar: ${course.title}`,
    body: `De pagina is na ${count} weer gelezen.${last}`,
    evidence: {
      url: info.url,
      method: info.method,
      httpStatus: info.httpStatus,
      checkedAt: info.checkedAt,
      changes: [],
      snippet: null,
      error: info.lastError,
      failureCount: info.failureCount,
    },
  }
}

/**
 * Twee keer achter elkaar hetzelfde melden is spam. Alleen als de soort of de
 * fouttekst verandert is er iets nieuws te zeggen.
 */
export function repeatsPrevious(
  previous: { kind: string; evidence: AlertEvidence | null } | null,
  draft: AlertDraft,
): boolean {
  if (!previous) return false
  if (previous.kind !== draft.kind) return false
  return (previous.evidence?.error ?? null) === (draft.evidence.error ?? null)
}

/** Vertaalt de zwaarste melding naar de status die de bewaking krijgt. */
export function statusFor(drafts: readonly AlertDraft[], next: DiffState): MonitorState {
  if (drafts.some((d) => d.severity === 'alert')) return 'alert'
  if (drafts.some((d) => d.severity === 'attention')) return 'attention'
  if (next.startsOn !== null && next.availability !== 'unpublished') return 'ok'
  return 'waiting'
}
