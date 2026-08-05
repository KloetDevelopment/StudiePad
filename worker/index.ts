import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'

import { log, reason } from './log'
import type { MonitorRaw } from './monitor'

/**
 * De bewakingsdienst. Draait als tweede service naast de website en doet drie
 * dingen: bewakingen claimen die aan de beurt zijn, ze controleren, en af en
 * toe de openstaande meldingen mailen.
 */

function intFromEnv(name: string, fallback: number, min = 1): number {
  const parsed = Number(process.env[name])
  if (!Number.isFinite(parsed) || parsed < min) return fallback
  return Math.floor(parsed)
}

const TICK_MS = intFromEnv('WORKER_TICK_SECONDS', 60) * 1000
const DIGEST_MS = intFromEnv('DIGEST_TICK_SECONDS', 300) * 1000
const BATCH = intFromEnv('WORKER_BATCH', 5)
const CONCURRENCY = intFromEnv('WORKER_CONCURRENCY', 3)
const PORT = intFromEnv('PORT', 8080)
const SHUTDOWN_MS = 20_000
const DUE_CACHE_MS = 10_000

if (!process.env.DATABASE_URL) {
  log.error(
    'DATABASE_URL ontbreekt. Zet de variabele op de worker-service in Railway of in je lokale .env, anders kan de bewaking niets doen.',
  )
  process.exit(1)
}

// Pas importeren nadat DATABASE_URL bestaat, want src/db gooit bij het laden.
const { sql } = await import('@/db')
const { checkMonitor, rowToMonitor } = await import('./monitor')
const { runDigest } = await import('./digest')

let stopping = false
let inFlight = 0
let checkedTotal = 0
let lastTickAt: Date | null = null
const bootedAt = Date.now()
const timers = new Set<NodeJS.Timeout>()

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/* ----------------------------------------------------------------- claim -- */

/**
 * Eén statement, zodat twee instanties nooit dezelfde rij pakken. De claim zet
 * next_check_at meteen vooruit; checkMonitor schrijft daarna de echte waarde.
 */
async function claimDue(limit: number): Promise<MonitorRaw[]> {
  const rows = await sql<MonitorRaw[]>`
    UPDATE monitors AS m
       SET next_check_at = now() + make_interval(mins => m.interval_minutes)
     WHERE m.id IN (
       SELECT id
         FROM monitors
        WHERE enabled = true
          AND next_check_at <= now()
        ORDER BY next_check_at
        LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
     )
    RETURNING *
  `
  return rows
}

type Standing = { due: number; failing: number }

/**
 * Twee getallen in één telling: hoeveel bewakingen aan de beurt zijn, en
 * hoeveel er op dit moment vastlopen. Dat tweede getal is het antwoord op de
 * vraag of het scrapen het nog doet.
 */
async function countStanding(): Promise<Standing> {
  const rows = await sql<Standing[]>`
    SELECT count(*) FILTER (WHERE next_check_at <= now())::int AS due,
           count(*) FILTER (WHERE failure_count > 0)::int      AS failing
      FROM monitors
     WHERE enabled = true
  `
  return rows[0] ?? { due: 0, failing: 0 }
}

/* ------------------------------------------------------------------ pool -- */

async function runPool<T>(items: T[], limit: number, job: (item: T) => Promise<void>): Promise<void> {
  let index = 0
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const item = items[index]
      index += 1
      await job(item)
    }
  })
  await Promise.all(lanes)
}

async function tick(): Promise<void> {
  if (stopping) return
  lastTickAt = new Date()

  const claimed = await claimDue(BATCH)
  if (claimed.length === 0) return

  log.info('bewakingen geclaimd', { count: claimed.length })

  await runPool(claimed, CONCURRENCY, async (row) => {
    inFlight += 1
    try {
      await checkMonitor(rowToMonitor(row))
      checkedTotal += 1
    } catch (err) {
      log.error('controle liep vast', { monitorId: row.id, url: row.url, error: reason(err) })
    } finally {
      inFlight -= 1
    }
  })
}

async function digest(): Promise<void> {
  if (stopping) return
  const result = await runDigest()
  if (result.alerts > 0) {
    log.info('meldingen verwerkt', result)
  }
}

function every(name: string, ms: number, job: () => Promise<void>): void {
  const run = async (): Promise<void> => {
    if (stopping) return
    try {
      await job()
    } catch (err) {
      log.error(`${name} mislukte`, { error: reason(err) })
    }
    if (stopping) return
    const timer = setTimeout(() => {
      timers.delete(timer)
      void run()
    }, ms)
    timers.add(timer)
  }
  void run()
}

/* ---------------------------------------------------------------- health -- */

let standingCache: { at: number; value: Standing | null } = { at: 0, value: null }

async function standingNow(): Promise<Standing | null> {
  if (Date.now() - standingCache.at < DUE_CACHE_MS) return standingCache.value
  try {
    const value = await countStanding()
    standingCache = { at: Date.now(), value }
    return value
  } catch (err) {
    log.warn('tellen van openstaande bewakingen mislukte', { error: reason(err) })
    standingCache = { at: Date.now(), value: null }
    return null
  }
}

function tickIsFresh(): boolean {
  if (stopping) return false
  if (!lastTickAt) return Date.now() - bootedAt < TICK_MS * 2
  return Date.now() - lastTickAt.getTime() < TICK_MS * 3 + 30_000
}

/**
 * Railway prikt hier op. We geven altijd 200 terug zolang het proces leeft; of
 * het werk echt loopt lees je aan het veld ok, zodat een korte databasehapering
 * niet meteen een herstart oplevert.
 */
async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const path = (req.url ?? '/').split('?')[0]
  if (req.method === 'GET' && path === '/health') {
    const standing = await standingNow()
    const body = {
      ok: tickIsFresh() && standing !== null,
      lastTickAt: lastTickAt ? lastTickAt.toISOString() : null,
      checkedTotal,
      dueNow: standing ? standing.due : null,
      // Bewakingen die nu op een storing staan. Boven nul betekent dat het
      // ophalen ergens misgaat, en daar staat een melding bij.
      failing: standing ? standing.failing : null,
    }
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify(body))
    return
  }
  res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify({ error: 'niet gevonden' }))
}

const server = createServer((req, res) => {
  handle(req, res).catch((err: unknown) => {
    log.error('health verzoek mislukte', { error: reason(err) })
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ error: 'interne fout' }))
  })
})

/* -------------------------------------------------------------- afsluiten -- */

async function shutdown(signal: string, code: number): Promise<void> {
  if (stopping) return
  stopping = true
  log.info('afsluiten gestart', { signal, inFlight })

  for (const timer of timers) clearTimeout(timer)
  timers.clear()
  server.close()

  const deadline = Date.now() + SHUTDOWN_MS
  while (inFlight > 0 && Date.now() < deadline) await sleep(250)
  if (inFlight > 0) log.warn('controles waren nog bezig, we stoppen toch', { inFlight })

  try {
    await sql.end({ timeout: 5 })
  } catch (err) {
    log.warn('databaseverbinding sluiten mislukte', { error: reason(err) })
  }

  log.info('afgesloten', { checkedTotal })
  process.exit(code)
}

process.on('SIGTERM', () => void shutdown('SIGTERM', 0))
process.on('SIGINT', () => void shutdown('SIGINT', 0))

process.on('unhandledRejection', (err: unknown) => {
  log.error('onafgevangen afwijzing', { error: reason(err) })
})

process.on('uncaughtException', (err: unknown) => {
  log.error('onafgevangen fout, we sluiten netjes af', { error: reason(err) })
  void shutdown('uncaughtException', 1)
})

/* ------------------------------------------------------------------ start -- */

server.listen(PORT, () => {
  log.info('worker gestart', {
    port: PORT,
    tickSeconds: TICK_MS / 1000,
    digestSeconds: DIGEST_MS / 1000,
    batch: BATCH,
    concurrency: CONCURRENCY,
  })
})

every('tick', TICK_MS, tick)
every('digest', DIGEST_MS, digest)
