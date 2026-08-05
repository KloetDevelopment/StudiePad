import { createHash } from 'node:crypto'

import { desc, eq } from 'drizzle-orm'

import { db } from '@/db'
import { alerts, courses, monitorSnapshots, monitors } from '@/db/schema'
import type { AlertEvidence, Availability, MonitorState } from '@/db/schema'
import type * as AiModule from '@/lib/ai'

import {
  FAILURES_BEFORE_ALARM,
  NO_SNIPPETS,
  buildAlerts,
  repeatsPrevious,
  scrapeFailedAlert,
  scrapeRecoveredAlert,
  statusFor,
  type AlertDraft,
  type CheckEvidence,
  type DiffCourse,
  type DiffState,
  type ExtractSnippets,
} from './diff'
import { fetchPage } from './fetchPage'
import { log, reason } from './log'

/**
 * Een volledige controle van een bewaking: pagina ophalen, gegevens eruit
 * halen, vergelijken met de vorige meting en alleen schrijven als er iets
 * veranderd is.
 *
 * Elke melding krijgt bewijs mee. De heuristiek geeft daarom niet alleen de
 * waarde terug maar ook het stukje tekst waar hij hem vandaan haalde.
 */

export type MonitorRow = {
  id: string
  householdId: string
  courseId: string
  url: string
  intervalMinutes: number
  status: MonitorState
  failureCount: number
  lastError: string | null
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
  last_error: string | null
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
    lastError: raw.last_error,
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
  snippets: ExtractSnippets
}

type Method = 'ai' | 'heuristiek'

type ExtractResult =
  | { ok: true; data: Extraction; method: Method }
  | { ok: false; method: Method | null; error: string }

const MAX_BACKOFF_MINUTES = 24 * 60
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

/* ----------------------------------------------------------- fragmenten -- */

/** Wat er gevonden is, plus het stukje pagina waar het stond. */
type Found<T> = { value: T; snippet: string | null }

const NOTHING = { value: null, snippet: null } as const

const SNIPPET_PAD = 60
const SNIPPET_MAX = 240

/**
 * Knipt een leesbaar stukje rond een treffer uit. Dit is het bewijs: de
 * gebruiker moet de waarde kunnen terugvinden op de pagina zelf.
 */
function around(text: string, index: number, length: number): string | null {
  if (index < 0 || index >= text.length) return null
  const start = Math.max(0, index - SNIPPET_PAD)
  const end = Math.min(text.length, index + length + SNIPPET_PAD)
  const body = text.slice(start, end).trim()
  if (!body) return null
  const head = start > 0 ? '... ' : ''
  const tail = end < text.length ? ' ...' : ''
  return `${head}${body}${tail}`.slice(0, SNIPPET_MAX)
}

function snippetOf(text: string, match: RegExpExecArray): string | null {
  return around(text, match.index, match[0].length)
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

function findPrice(text: string): Found<number | null> {
  const patterns = [
    /(?:€|eur\b|euro)\s*([0-9][0-9.,\s]{0,12}[0-9]|[0-9])/gi,
    /([0-9][0-9.,]{0,12}[0-9]|[0-9])\s*(?:€|euro\b)/gi,
  ]
  for (const pattern of patterns) {
    let match = pattern.exec(text)
    while (match) {
      const cents = parseAmount(match[1])
      if (cents !== null) return { value: cents, snippet: snippetOf(text, match) }
      match = pattern.exec(text)
    }
  }
  return NOTHING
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
function findDate(text: string): Found<string | null> {
  const found: { iso: string; snippet: string | null }[] = []

  const named = /\b(\d{1,2})\s*(?:e|de|ste)?\s+([a-z]{3,9})\.?\s+(\d{4})\b/gi
  let match = named.exec(text)
  while (match) {
    const month = MONTHS[match[2].toLowerCase()]
    if (month) {
      const iso = validDay(Number(match[3]), month, Number(match[1]))
      if (iso) found.push({ iso, snippet: snippetOf(text, match) })
    }
    match = named.exec(text)
  }

  const numeric = /\b(\d{1,2})[-/](\d{1,2})[-/](\d{4})\b/g
  match = numeric.exec(text)
  while (match) {
    const iso = validDay(Number(match[3]), Number(match[2]), Number(match[1]))
    if (iso) found.push({ iso, snippet: snippetOf(text, match) })
    match = numeric.exec(text)
  }

  const isoPattern = /\b(\d{4})-(\d{2})-(\d{2})\b/g
  match = isoPattern.exec(text)
  while (match) {
    const iso = validDay(Number(match[1]), Number(match[2]), Number(match[3]))
    if (iso) found.push({ iso, snippet: snippetOf(text, match) })
    match = isoPattern.exec(text)
  }

  if (found.length === 0) return NOTHING
  found.sort((a, b) => a.iso.localeCompare(b.iso))
  return { value: found[0].iso, snippet: found[0].snippet }
}

function findSeats(text: string): Found<number | null> {
  const patterns = [
    /\bnog\s+(\d{1,3})\s+(?:vrije\s+)?(?:plaatsen|plekken|plaats|plek)\b/i,
    /\b(\d{1,3})\s+(?:vrije\s+)?(?:plaatsen|plekken)\s+(?:beschikbaar|vrij|over)\b/i,
    /\bnog\s+(\d{1,3})\s+deelnemers?\b/i,
  ]
  for (const pattern of patterns) {
    const match = pattern.exec(text)
    if (match) {
      const seats = Number(match[1])
      if (Number.isInteger(seats) && seats >= 0 && seats < 500) {
        return { value: seats, snippet: snippetOf(text, match) }
      }
    }
  }
  return NOTHING
}

/**
 * De beschikbaarheid komt uit losse signaalwoorden. We houden bij welk woord
 * de doorslag gaf, anders staat er straks een conclusie in de melding zonder
 * dat iemand kan zien waarop hij rust.
 */
function findAvailability(
  text: string,
  lower: string,
  seats: Found<number | null>,
): Found<Availability> {
  // De index komt uit de kleine letters, dus het fragment moet daaruit komen
  // zodra de lengtes verschillen. Anders wijst de index naar het verkeerde teken.
  const source = lower.length === text.length ? text : lower
  const snip = (match: RegExpExecArray): string | null => around(source, match.index, match[0].length)

  const soldOutWords = /\b(uitverkocht|volgeboekt|volzet|geen plaatsen meer|niet meer beschikbaar)\b/
  const volWord = /\bvol\b/
  const roomWords = /\b(vrije plaatsen|plaatsen beschikbaar|inschrijven mogelijk|direct inschrijven)\b/
  const waitlistWord = /\bwachtlijst\b/

  const soldOut = soldOutWords.exec(lower) ?? volWord.exec(lower)
  const waitlist = waitlistWord.exec(lower)
  const room = roomWords.exec(lower)

  // Wachtlijst is concreter dan vol: het zegt wat je nog kunt doen.
  if (soldOut) {
    return waitlist
      ? { value: 'waitlist', snippet: snip(waitlist) }
      : { value: 'full', snippet: snip(soldOut) }
  }
  if (waitlist && seats.value === null && !room) {
    return { value: 'waitlist', snippet: snip(waitlist) }
  }
  if (seats.value !== null) {
    const value: Availability = seats.value === 0 ? 'full' : seats.value <= 5 ? 'limited' : 'open'
    return { value, snippet: seats.snippet }
  }

  const almostFull = /\b(bijna vol|laatste plekken|nog enkele plaatsen)\b/.exec(lower)
  if (almostFull) return { value: 'limited', snippet: snip(almostFull) }
  if (room) return { value: 'open', snippet: snip(room) }

  const later = /\b(data volgen|nog geen data|datum volgt|geen geplande data)\b/.exec(lower)
  if (later) return { value: 'unpublished', snippet: snip(later) }

  return { value: 'unknown', snippet: null }
}

/**
 * De goedkope terugval als er geen AI-sleutel is. Leest tekst, geen DOM, en
 * geeft per waarde het fragment terug waar hij hem vandaan haalde.
 */
export function heuristicExtract(html: string): Extraction {
  const text = toText(html)
  const lower = text.toLowerCase()
  const price = findPrice(text)
  const seats = findSeats(text)
  const date = findDate(text)
  const availability = findAvailability(text, lower, seats)

  const onRequest = /\b(prijs op aanvraag|op aanvraag|op offertebasis)\b/i.exec(text)
  const dateOpen = /\b(data volgen|datum volgt|in overleg|nog niet bekend|op aanvraag)\b/i.exec(text)

  const priceNote = price.value === null && onRequest ? 'op aanvraag' : null
  const dateNote = date.value === null && dateOpen ? 'datum nog niet bekend' : null

  return {
    title: readTitle(html),
    priceCents: price.value,
    priceNote,
    startsOn: date.value,
    dateNote,
    availability: availability.value,
    seatsLeft: seats.value,
    changed: [],
    snippets: {
      price: price.snippet ?? (onRequest ? snippetOf(text, onRequest) : null),
      date: date.snippet ?? (dateOpen ? snippetOf(text, dateOpen) : null),
      seats: seats.snippet,
      availability: availability.snippet,
    },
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

/**
 * Leest de pagina uit en gooit niet. Een mislukte uitlezing is een mislukte
 * controle, en de melding daarover moet kunnen vertellen welke lezer het was.
 */
async function extract(
  monitor: MonitorRow,
  html: string,
  finalUrl: string,
  previous: DiffState | null,
): Promise<ExtractResult> {
  const helper = await loadAi()

  if (!helper || !helper.aiIsConfigured()) {
    try {
      return { ok: true, data: heuristicExtract(html), method: 'heuristiek' }
    } catch (err) {
      return { ok: false, method: 'heuristiek', error: reason(err) }
    }
  }

  try {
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
      ok: true,
      method: 'ai',
      data: {
        title: result.title,
        priceCents: result.priceCents,
        priceNote: result.priceNote,
        startsOn: result.startsOn,
        dateNote: result.dateNote,
        availability: result.availability,
        seatsLeft: result.seatsLeft,
        changed: result.changed,
        // Het model wijst geen fragment aan, dus laten we het leeg in plaats
        // van er een te verzinnen.
        snippets: NO_SNIPPETS,
      },
    }
  } catch (err) {
    return { ok: false, method: 'ai', error: reason(err) }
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

async function loadCourse(courseId: string): Promise<DiffCourse> {
  const rows = await db
    .select({ title: courses.title })
    .from(courses)
    .where(eq(courses.id, courseId))
    .limit(1)
  return { title: rows[0]?.title ?? 'cursus' }
}

/** De laatste melding van deze bewaking, om herhaling te herkennen. */
async function loadLastAlert(
  monitorId: string,
): Promise<{ kind: string; evidence: AlertEvidence | null } | null> {
  const rows = await db
    .select({ kind: alerts.kind, evidence: alerts.evidence })
    .from(alerts)
    .where(eq(alerts.monitorId, monitorId))
    .orderBy(desc(alerts.createdAt))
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
      evidence: draft.evidence,
    })),
  )
}

/** Niets veranderd: alleen de klok bijwerken, geen meting en geen melding. */
async function markUnchanged(monitor: MonitorRow): Promise<void> {
  // Een eerdere storing is voorbij zodra de pagina weer leesbaar is. Een alarm
  // over de cursus zelf blijft staan, dat ging niet over het ophalen.
  const healed =
    (monitor.failureCount > 0 || monitor.status === 'error') && monitor.status !== 'alert'

  await db
    .update(monitors)
    .set({
      lastCheckedAt: new Date(),
      nextCheckAt: minutesFromNow(monitor.intervalMinutes),
      failureCount: 0,
      lastError: null,
      ...(healed ? { status: 'ok' as MonitorState } : {}),
    })
    .where(eq(monitors.id, monitor.id))
}

/* --------------------------------------------------------------- storing -- */

type FailureContext = {
  error: string
  httpStatus: number | null
  method: Method | null
  checkedAt: Date
}

/**
 * Drie keer op rij mis is een kapotte bewaking, daaronder is het een storing.
 * Onder die grens blijft een alarm dat al over de cursus zelf ging staan, want
 * dat is niet opgelost doordat het ophalen misging. Vanaf de derde mislukking
 * wint de storing wel, want dan is niet meer te zeggen of het alarm nog klopt.
 */
function failureStatus(previous: MonitorState, failures: number): MonitorState {
  if (failures >= FAILURES_BEFORE_ALARM) return 'error'
  return previous === 'alert' ? 'alert' : 'attention'
}

/**
 * Een mislukte controle levert meteen een melding op, met de fout en de status
 * in het bewijs. Dezelfde soort met dezelfde fout meldt niet nog een keer,
 * anders mailt een dode link elke tick.
 */
async function handleFailure(monitor: MonitorRow, ctx: FailureContext): Promise<void> {
  const failures = monitor.failureCount + 1
  const backoff = Math.min(
    monitor.intervalMinutes * 2 ** Math.min(failures, 4),
    MAX_BACKOFF_MINUTES,
  )
  const status = failureStatus(monitor.status, failures)
  const error = ctx.error.slice(0, ERROR_TEXT_LIMIT)

  await db
    .update(monitors)
    .set({
      lastCheckedAt: ctx.checkedAt,
      nextCheckAt: minutesFromNow(backoff),
      failureCount: failures,
      lastError: error,
      status,
    })
    .where(eq(monitors.id, monitor.id))

  const draft = scrapeFailedAlert(await loadCourse(monitor.courseId), {
    url: monitor.url,
    method: ctx.method,
    httpStatus: ctx.httpStatus,
    checkedAt: ctx.checkedAt.toISOString(),
    error,
    failureCount: failures,
  })

  const repeated = repeatsPrevious(await loadLastAlert(monitor.id), draft)
  if (!repeated) await saveAlerts(monitor, [draft])

  log.warn('controle mislukt', {
    monitorId: monitor.id,
    url: monitor.url,
    failures,
    backoffMinutes: backoff,
    httpStatus: ctx.httpStatus,
    method: ctx.method,
    alert: repeated ? null : draft.kind,
    error,
  })
}

/* ------------------------------------------------------------------ check -- */

export async function checkMonitor(monitor: MonitorRow): Promise<void> {
  const started = Date.now()

  const page = await fetchPage(monitor.url)
  // Pas nu de klok lezen: het ophalen wacht op de beleefdheidspauze, dus een
  // tijd van vóór de fetch zou het bewijs een verkeerd moment geven.
  const checkedAt = new Date()

  if (!page.ok) {
    await handleFailure(monitor, {
      error: page.error,
      httpStatus: page.status,
      method: null,
      checkedAt,
    })
    return
  }

  const previous = await loadPrevious(monitor.id)
  const extraction = await extract(monitor, page.html, page.finalUrl, previous)
  if (!extraction.ok) {
    await handleFailure(monitor, {
      error: `de pagina kon niet gelezen worden: ${extraction.error}`,
      httpStatus: page.status,
      method: extraction.method,
      checkedAt,
    })
    return
  }

  const data = extraction.data
  const hash = payloadHash(data)

  // De titel komt uit de database en is voor elke melding van deze controle
  // dezelfde, dus we halen hem hooguit een keer op.
  let course: DiffCourse | null = null
  const courseOf = async (): Promise<DiffCourse> => {
    course ??= await loadCourse(monitor.courseId)
    return course
  }

  const evidence: CheckEvidence = {
    url: page.finalUrl,
    method: extraction.method,
    httpStatus: page.status,
    checkedAt: checkedAt.toISOString(),
    snippets: data.snippets,
  }

  // Herstel is nieuws, ook als er verder niets veranderde. Daarom vóór de
  // korte weg van de hash.
  if (monitor.failureCount > 0) {
    await saveAlerts(monitor, [
      scrapeRecoveredAlert(await courseOf(), {
        url: page.finalUrl,
        method: extraction.method,
        httpStatus: page.status,
        checkedAt: checkedAt.toISOString(),
        failureCount: monitor.failureCount,
        lastError: monitor.lastError,
      }),
    ])
    log.info('bewaking hersteld', {
      monitorId: monitor.id,
      url: page.finalUrl,
      failures: monitor.failureCount,
    })
  }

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
    checkedAt,
    httpStatus: page.status,
    method: extraction.method,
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
      source: extraction.method,
      changed: data.changed,
      // De fragmenten blijven ook bewaard als er geen melding uit kwam, zodat
      // een oude meting later nog na te lopen is.
      snippets: data.snippets,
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

  const drafts = buildAlerts(previous, next, await courseOf(), evidence)
  await saveAlerts(monitor, drafts)

  await db
    .update(monitors)
    .set({
      contentHash: hash,
      status: statusFor(drafts, next),
      lastCheckedAt: checkedAt,
      nextCheckAt: minutesFromNow(monitor.intervalMinutes),
      failureCount: 0,
      lastError: null,
    })
    .where(eq(monitors.id, monitor.id))

  log.info('wijziging gevonden', {
    monitorId: monitor.id,
    url: monitor.url,
    method: extraction.method,
    httpStatus: page.status,
    alerts: drafts.length,
    kinds: drafts.map((d) => d.kind),
    ms: Date.now() - started,
  })
}
