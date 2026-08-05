import type { AlertSeverity, Availability, MonitorState } from '@/db/schema'
import { money, shortDate } from '@/lib/design'

/**
 * Vergelijkt een verse meting met de vorige en bepaalt wat een melding waard
 * is. Ongewijzigde velden leveren nooit een melding op.
 */

export type AlertKind =
  | 'price_changed'
  | 'date_found'
  | 'date_changed'
  | 'sold_out'
  | 'seats_open'
  | 'seats_low'
  | 'page_gone'

export type AlertDraft = {
  kind: AlertKind
  severity: AlertSeverity
  title: string
  body: string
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

const SOLD_OUT: readonly Availability[] = ['full', 'waitlist']
const HAS_ROOM: readonly Availability[] = ['open', 'limited']

/** Onder een euro verschil is ruis: btw-afronding, een cent, een andere weergave. */
const PRICE_FLOOR_CENTS = 100
const LOW_SEATS = 3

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

/**
 * Zonder vorige meting is er niets om mee te vergelijken. De eerste controle
 * van een nieuwe bewaking blijft daarom stil, anders krijgt iemand die tien
 * cursussen toevoegt meteen tien mails.
 */
export function buildAlerts(
  prev: DiffState | null,
  next: DiffState,
  course: DiffCourse,
): AlertDraft[] {
  if (!prev) return []
  const drafts: AlertDraft[] = []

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
    })
  }

  if (prev.startsOn === null && next.startsOn !== null) {
    drafts.push({
      kind: 'date_found',
      severity: 'attention',
      title: `Startdatum bekend: ${course.title}`,
      body: `De cursus staat nu op ${day(next.startsOn)}.`,
    })
  } else if (prev.startsOn !== null && next.startsOn !== null && prev.startsOn !== next.startsOn) {
    drafts.push({
      kind: 'date_changed',
      severity: 'attention',
      title: `Startdatum verschoven: ${course.title}`,
      body: `De startdatum ging van ${day(prev.startsOn)} naar ${day(next.startsOn)}.`,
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
    })
  }

  return drafts
}

/** De melding na drie mislukte controles op rij. */
export function pageGoneAlert(course: DiffCourse, error: string): AlertDraft {
  return {
    kind: 'page_gone',
    severity: 'alert',
    title: `Pagina niet bereikbaar: ${course.title}`,
    body: `Drie controles op rij mislukten: ${error}. Controleer de link bij Bronnen.`,
  }
}

/** Vertaalt de zwaarste melding naar de status die de bewaking krijgt. */
export function statusFor(drafts: readonly AlertDraft[], next: DiffState): MonitorState {
  if (drafts.some((d) => d.severity === 'alert')) return 'alert'
  if (drafts.some((d) => d.severity === 'attention')) return 'attention'
  if (next.startsOn !== null && next.availability !== 'unpublished') return 'ok'
  return 'waiting'
}
