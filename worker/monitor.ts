import { createHash } from 'node:crypto'

import { desc, eq } from 'drizzle-orm'

import { db } from '@/db'
import { alerts, courses, monitorSnapshots, monitors } from '@/db/schema'
import type { Availability, MonitorState } from '@/db/schema'
import type * as AiModule from '@/lib/ai'

import { buildAlerts, pageGoneAlert, statusFor, type AlertDraft, type DiffState } from './diff'
import { fetchPage } from './fetchPage'
import { log, reason } from './log'

/**
 * Een volledige controle van een bewaking: pagina ophalen, gegevens eruit
 * halen, vergelijken met de vorige meting en alleen schrijven als er iets
 * veranderd is.
 */

export type MonitorRow = {
  id: string
  householdId: string
  courseId: string
  url: string
  intervalMinutes: number
  status: MonitorState
  failureCount: number
  contentHash: string | null
}

/** De rij zoals postgres.js hem teruggeeft, met kolomnamen uit de database. */
export type MonitorRaw = {
  id: string
  household_id: string
  course_id: string
  url: string
  interval_minutes: number
  status: MonitorState
  failure_count: number
  content_hash: string | null
}

export function rowToMonitor(raw: MonitorRaw): MonitorRow {
  return {
    id: raw.id,
    householdId: raw.household_id,
    courseId: raw.course_id,
    url: raw.url,
    intervalMinutes: raw.interval_minutes,
    status: raw.status,
    failureCount: raw.failure_count,
    contentHash: raw.content_hash,
  }
}

type Extraction = {
  title: string | null
  priceCents: number | null
  priceNote: string | null
  startsOn: string | null
  dateNote: string | null
  availability: Availability
  seatsLeft: number | null
  changed: string[]
}

const MAX_BACKOFF_MINUTES = 24 * 60
const FAILURES_BEFORE_ALERT = 3
const ERROR_TEXT_LIMIT = 400

function minutesFromNow(minutes: number): Date {
  return new Date(Date.now() + minutes * 60_000)
}

/** Alleen de velden die ertoe doen, zodat een ongewijzigde pagina gratis is. */
function payloadHash(x: Extraction): string {
  const payload = JSON.stringify([
    x.priceCents,
    x.priceNote,
    x.startsOn,
    x.dateNote,
    x.availability,
    x.seatsLeft,
  ])
  return createHash('sha256').update(payload).digest('hex')
}

/* ------------------------------------------------------------- extractie -- */

const MONTHS: Record<string, number> = {
  jan: 1,
  januari: 1,
  feb: 2,
  februari: 2,
  mrt: 3,
  maa: 3,
  maart: 3,
  apr: 4,
  april: 4,
  mei: 5,
  jun: 6,
  juni: 6,
  jul: 7,
  juli: 7,
  aug: 8,
  augustus: 8,
  sep: 9,
  sept: 9,
  september: 9,
  okt: 10,
  oktober: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
}

const ENTITIES: Record<string, string> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&euro;': '€',
  '&#8364;': '€',
}

function toText(html: string): string {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&amp;|&lt;|&gt;|&quot;|&#39;|&euro;|&#8364;/gi, (m) => ENTITIES[m.toLowerCase()] ?? ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function readTitle(html: string): string | null {
  const title = /<title[^>]*>([\s\S]{1,300}?)<\/title>/i.exec(html)
  if (title) {
    const text = toText(title[1])
    if (text) return text
  }
  const h1 = /<h1[^>]*>([\s\S]{1,300}?)<\/h1>/i.exec(html)
  if (h1) {
    const text = toText(h1[1])
    if (text) return text
  }
  return null
}

/** "1.395,00" en "395" worden allebei centen. Een punt met drie cijfers erachter is een duizendtal. */
function parseAmount(raw: string): number | null {
  let text = raw.replace(/\s/g, '')
  if (/,\d{1,2}$/.test(text)) {
    text = text.replace(/\./g, '').replace(',', '.')
  } else if (/\.\d{3}(\.\d{3})*$/.test(text)) {
    text = text.replace(/\./g, '')
  } else {
    text = text.replace(/,/g, '')
  }
  const value = Number(text)
  if (!Number.isFinite(value)) return null
  const cents = Math.round(value * 100)
  if (cents < 500 || cents > 5_000_000) return null
  return cents
}

function findPrice(text: string): number | null {
  const patterns = [
    /(?:€|eur\b|euro)\s*([0-9][0-9.,\s]{0,12}[0-9]|[0-9])/gi,
    /([0-9][0-9.,]{0,12}[0-9]|[0-9])\s*(?:€|euro\b)/gi,
  ]
  for (const pattern of patterns) {
    let match = pattern.exec(text)
    while (match) {
      const cents = parseAmount(match[1])
      if (cents !== null) return cents
      match = pattern.exec(text)
    }
  }
  return null
}

function validDay(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const date = new Date(Date.UTC(year, month - 1, day, 12))
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  const now = Date.now()
  if (date.getTime() < now - 30 * 86_400_000) return null
  if (date.getTime() > now + 5 * 365 * 86_400_000) return null
  return date.toISOString().slice(0, 10)
}

/** Pakt de vroegste datum die nog kan kloppen als startdatum. */
function findDate(text: string): string | null {
  const found: string[] = []

  const named = /\b(\d{1,2})\s*(?:e|de|ste)?\s+([a-z]{3,9})\.?\s+(\d{4})\b/gi
  let match = named.exec(text)
  while (match) {
    const month = MONTHS[match[2].toLowerCase()]
    if (month) {
      const iso = validDay(Number(match[3]), month, Number(match[1]))
      if (iso) found.push(iso)
    }
    match = named.exec(text)
  }

  const numeric = /\b(\d{1,2})[-/](\d{1,2})[-/](\d{4})\b/g
  match = numeric.exec(text)
  while (match) {
    const iso = validDay(Number(match[3]), Number(match[2]), Number(match[1]))
    if (iso) found.push(iso)
    match = numeric.exec(text)
  }

  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/g
  match = iso.exec(text)
  while (match) {
    const value = validDay(Number(match[1]), Number(match[2]), Number(match[3]))
    if (value) found.push(value)
    match = iso.exec(text)
  }

  if (found.length === 0) return null
  found.sort()
  return found[0]
}

function findSeats(text: string): number | null {
  const patterns = [
    /\bnog\s+(\d{1,3})\s+(?:vrije\s+)?(?:plaatsen|plekken|plaats|plek)\b/i,
    /\b(\d{1,3})\s+(?:vrije\s+)?(?:plaatsen|plekken)\s+(?:beschikbaar|vrij|over)\b/i,
    /\bnog\s+(\d{1,3})\s+deelnemers?\b/i,
  ]
  for (const pattern of patterns) {
    const match = pattern.exec(text)
    if (match) {
      const seats = Number(match[1])
      if (Number.isInteger(seats) && seats >= 0 && seats < 500) return seats
    }
  }
  return null
}

function findAvailability(text: string, seats: number | null): Availability {
  const lower = text.toLowerCase()
  const roomWords = /\b(vrije plaatsen|plaatsen beschikbaar|inschrijven mogelijk|direct inschrijven)\b/
  const soldOut =
    /\b(uitverkocht|volgeboekt|volzet|geen plaatsen meer|niet meer beschikbaar)\b/.test(lower) ||
    /\bvol\b/.test(lower)
  const waitlist = /\bwachtlijst\b/.test(lower)

  // Wachtlijst is concreter dan vol: het zegt wat je nog kunt doen.
  if (soldOut) return waitlist ? 'waitlist' : 'full'
  if (waitlist && seats === null && !roomWords.test(lower)) return 'waitlist'
  if (seats !== null) return seats === 0 ? 'full' : seats <= 5 ? 'limited' : 'open'
  if (/\b(bijna vol|laatste plekken|nog enkele plaatsen)\b/.test(lower)) return 'limited'
  if (roomWords.test(lower)) return 'open'
  if (/\b(data volgen|nog geen data|datum volgt|geen geplande data)\b/.test(lower)) return 'unpublished'
  return 'unknown'
}

/** De goedkope terugval als er geen AI-sleutel is. Leest tekst, geen DOM. */
export function heuristicExtract(html: string): Extraction {
  const text = toText(html)
  const priceCents = findPrice(text)
  const seatsLeft = findSeats(text)
  const startsOn = findDate(text)
  const onRequest = /\b(prijs op aanvraag|op aanvraag|op offertebasis)\b/i.test(text)
  const dateOpen = /\b(data volgen|datum volgt|in overleg|nog niet bekend|op aanvraag)\b/i.test(text)

  return {
    title: readTitle(html),
    priceCents,
    priceNote: priceCents === null && onRequest ? 'op aanvraag' : null,
    startsOn,
    dateNote: startsOn === null && dateOpen ? 'datum nog niet bekend' : null,
    availability: findAvailability(text, seatsLeft),
    seatsLeft,
    changed: [],
  }
}

/**
 * De AI-hulp wordt pas geladen als we hem nodig hebben. Hij deelt code met de
 * website en die code kan een browser- of Next-only import meedragen; dan
 * draait de worker gewoon door op de eigen uitlezer.
 */
type Ai = typeof AiModule
let ai: Ai | null | undefined

async function loadAi(): Promise<Ai | null> {
  if (ai !== undefined) return ai
  try {
    ai = await import('@/lib/ai')
  } catch (err) {
    ai = null
    log.warn('AI-module niet bruikbaar in de worker, pagina wordt zelf uitgelezen', {
      error: reason(err),
    })
  }
  return ai
}

async function extract(
  monitor: MonitorRow,
  html: string,
  finalUrl: string,
  previous: DiffState | null,
): Promise<{ data: Extraction; source: 'ai' | 'heuristiek' }> {
  const helper = await loadAi()
  if (!helper || !helper.aiIsConfigured()) {
    return { data: heuristicExtract(html), source: 'heuristiek' }
  }
  const result = await helper.extractCoursePage({
    url: finalUrl,
    html,
    previous: previous
      ? {
          priceCents: previous.priceCents,
          startsOn: previous.startsOn,
          availability: previous.availability,
        }
      : null,
    ctx: { householdId: monitor.householdId },
  })
  return {
    data: {
      title: result.title,
      priceCents: result.priceCents,
      priceNote: result.priceNote,
      startsOn: result.startsOn,
      dateNote: result.dateNote,
      availability: result.availability,
      seatsLeft: result.seatsLeft,
      changed: result.changed,
    },
    source: 'ai',
  }
}

/* ---------------------------------------------------------------- queries -- */

async function loadPrevious(monitorId: string): Promise<DiffState | null> {
  const rows = await db
    .select({
      priceCents: monitorSnapshots.priceCents,
      startsOn: monitorSnapshots.startsOn,
      availability: monitorSnapshots.availability,
      seatsLeft: monitorSnapshots.seatsLeft,
    })
    .from(monitorSnapshots)
    .where(eq(monitorSnapshots.monitorId, monitorId))
    .orderBy(desc(monitorSnapshots.checkedAt))
    .limit(1)
  return rows[0] ?? null
}

async function loadCourse(courseId: string): Promise<{ title: string } | null> {
  const rows = await db
    .select({ title: courses.title })
    .from(courses)
    .where(eq(courses.id, courseId))
    .limit(1)
  return rows[0] ?? null
}

async function saveAlerts(monitor: MonitorRow, drafts: readonly AlertDraft[]): Promise<void> {
  if (drafts.length === 0) return
  await db.insert(alerts).values(
    drafts.map((draft) => ({
      householdId: monitor.householdId,
      courseId: monitor.courseId,
      monitorId: monitor.id,
      severity: draft.severity,
      kind: draft.kind,
      title: draft.title,
      body: draft.body,
    })),
  )
}

/** Niets veranderd: alleen de klok bijwerken, geen meting en geen melding. */
async function markUnchanged(monitor: MonitorRow): Promise<void> {
  await db
    .update(monitors)
    .set({
      lastCheckedAt: new Date(),
      nextCheckAt: minutesFromNow(monitor.intervalMinutes),
      failureCount: 0,
      lastError: null,
      // Een eerdere storing is voorbij zodra de pagina weer leesbaar is.
      ...(monitor.status === 'error' ? { status: 'ok' as MonitorState } : {}),
    })
    .where(eq(monitors.id, monitor.id))
}

async function handleFailure(monitor: MonitorRow, error: string): Promise<void> {
  const failures = monitor.failureCount + 1
  const backoff = Math.min(
    monitor.intervalMinutes * 2 ** Math.min(failures, 4),
    MAX_BACKOFF_MINUTES,
  )
  const status: MonitorState = failures >= FAILURES_BEFORE_ALERT ? 'error' : monitor.status

  await db
    .update(monitors)
    .set({
      lastCheckedAt: new Date(),
      nextCheckAt: minutesFromNow(backoff),
      failureCount: failures,
      lastError: error.slice(0, ERROR_TEXT_LIMIT),
      status,
    })
    .where(eq(monitors.id, monitor.id))

  // Precies bij de derde keer een melding, daarna is het bekend.
  if (failures === FAILURES_BEFORE_ALERT) {
    const course = await loadCourse(monitor.courseId)
    await saveAlerts(monitor, [pageGoneAlert({ title: course?.title ?? 'cursus' }, error)])
  }

  log.warn('controle mislukt', {
    monitorId: monitor.id,
    url: monitor.url,
    failures,
    backoffMinutes: backoff,
    error,
  })
}

/* ------------------------------------------------------------------ check -- */

export async function checkMonitor(monitor: MonitorRow): Promise<void> {
  const started = Date.now()
  const page = await fetchPage(monitor.url)
  if (!page.ok) {
    await handleFailure(monitor, page.error)
    return
  }

  const previous = await loadPrevious(monitor.id)

  let extraction: { data: Extraction; source: 'ai' | 'heuristiek' }
  try {
    extraction = await extract(monitor, page.html, page.finalUrl, previous)
  } catch (err) {
    await handleFailure(monitor, `de pagina kon niet gelezen worden: ${reason(err)}`)
    return
  }

  const data = extraction.data
  const hash = payloadHash(data)

  if (hash === monitor.contentHash) {
    await markUnchanged(monitor)
    log.info('geen wijziging', { monitorId: monitor.id, ms: Date.now() - started })
    return
  }

  const next: DiffState = {
    priceCents: data.priceCents,
    startsOn: data.startsOn,
    availability: data.availability,
    seatsLeft: data.seatsLeft,
  }

  await db.insert(monitorSnapshots).values({
    monitorId: monitor.id,
    httpStatus: page.status,
    priceCents: data.priceCents,
    priceNote: data.priceNote,
    startsOn: data.startsOn,
    dateNote: data.dateNote,
    availability: data.availability,
    seatsLeft: data.seatsLeft,
    contentHash: hash,
    raw: {
      finalUrl: page.finalUrl,
      title: data.title,
      source: extraction.source,
      changed: data.changed,
    },
  })

  // Een leeg veld betekent dat de pagina niets prijsgaf, niet dat de waarde weg is.
  const patch: Partial<typeof courses.$inferInsert> = { updatedAt: new Date() }
  if (data.priceCents !== null) patch.priceCents = data.priceCents
  if (data.priceNote !== null) patch.priceNote = data.priceNote
  if (data.startsOn !== null) patch.startsOn = data.startsOn
  if (data.dateNote !== null) patch.dateNote = data.dateNote
  if (data.availability !== 'unknown') patch.availability = data.availability
  await db.update(courses).set(patch).where(eq(courses.id, monitor.courseId))

  const course = await loadCourse(monitor.courseId)
  const drafts = buildAlerts(previous, next, { title: course?.title ?? 'cursus' })
  await saveAlerts(monitor, drafts)

  await db
    .update(monitors)
    .set({
      contentHash: hash,
      status: statusFor(drafts, next),
      lastCheckedAt: new Date(),
      nextCheckAt: minutesFromNow(monitor.intervalMinutes),
      failureCount: 0,
      lastError: null,
    })
    .where(eq(monitors.id, monitor.id))

  log.info('wijziging gevonden', {
    monitorId: monitor.id,
    url: monitor.url,
    source: extraction.source,
    alerts: drafts.length,
    kinds: drafts.map((d) => d.kind),
    ms: Date.now() - started,
  })
}
