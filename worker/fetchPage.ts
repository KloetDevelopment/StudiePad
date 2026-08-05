import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

import { appUrl } from '@/lib/mail'

import { reason } from './log'

/**
 * Het ophalen van een cursuspagina. Gebruikers plakken willekeurige links, dus
 * elke hop wordt eerst gecontroleerd op interne adressen.
 */

export type FetchOk = { ok: true; html: string; status: number; finalUrl: string }
export type FetchFail = { ok: false; status: number | null; error: string }
export type FetchResult = FetchOk | FetchFail

const TIMEOUT_MS = 20_000
const MAX_BYTES = 2 * 1024 * 1024
const MAX_REDIRECTS = 5
const HOST_DELAY_MS = numberFromEnv('WORKER_HOST_DELAY_MS', 3000)
const USER_AGENT = `Mozilla/5.0 (compatible; StudiePadBot/1.0; +${appUrl('/')})`

function numberFromEnv(name: string, fallback: number): number {
  const parsed = Number(process.env[name])
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/* ------------------------------------------------------------ ssrf guard -- */

function ipv4IsPrivate(ip: string): boolean {
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true
  const a = parts[0]
  const b = parts[1]
  if (a === 0 || a === 10 || a === 127) return true // dit netwerk, privé, loopback
  if (a === 169 && b === 254) return true // link-local
  if (a === 172 && b >= 16 && b <= 31) return true // privé
  if (a === 192 && (b === 168 || b === 0)) return true // privé en protocoltoewijzingen
  if (a === 100 && b >= 64 && b <= 127) return true // carrier grade nat
  if (a === 198 && (b === 18 || b === 19)) return true // benchmarknetwerk
  if (a >= 224) return true // multicast en gereserveerd
  return false
}

function ipv6IsPrivate(raw: string): boolean {
  const ip = raw.toLowerCase().split('%')[0]
  if (ip === '::' || ip === '::1') return true
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice('::ffff:'.length)
    return isIP(mapped) === 4 ? ipv4IsPrivate(mapped) : true
  }
  if (ip.startsWith('::')) return true // ingebedde en verouderde adressen, niet vertrouwen
  const head = Number.parseInt(ip.split(':')[0], 16)
  if (!Number.isFinite(head)) return true
  if (head >= 0xfe80 && head <= 0xfebf) return true // link-local
  if (head >= 0xfc00 && head <= 0xfdff) return true // unique local
  if (head >= 0xff00) return true // multicast
  return false
}

function addressIsPrivate(ip: string): boolean {
  const kind = isIP(ip)
  if (kind === 4) return ipv4IsPrivate(ip)
  if (kind === 6) return ipv6IsPrivate(ip)
  return true
}

/** Geeft een foutzin terug als de hostnaam niet openbaar is, anders null. */
async function guardHost(hostname: string): Promise<string | null> {
  const host = hostname.replace(/^\[/, '').replace(/\]$/, '')
  if (!host) return 'de link heeft geen hostnaam'
  if (isIP(host)) {
    return addressIsPrivate(host) ? `${host} is geen openbaar adres` : null
  }
  let found: { address: string }[]
  try {
    found = await lookup(host, { all: true })
  } catch {
    return `de hostnaam ${host} kan niet worden opgezocht`
  }
  if (found.length === 0) return `de hostnaam ${host} levert geen adres op`
  for (const entry of found) {
    if (addressIsPrivate(entry.address)) return `de hostnaam ${host} wijst naar een intern adres`
  }
  return null
}

/* --------------------------------------------------------- host politesse -- */

type HostSlot = { chain: Promise<void>; last: number }

const hostSlots = new Map<string, HostSlot>()

function pruneHostSlots(): void {
  if (hostSlots.size < 200) return
  const cutoff = Date.now() - 10 * 60_000
  for (const [host, slot] of hostSlots) {
    if (slot.last < cutoff) hostSlots.delete(host)
  }
}

/**
 * Zet aanvragen naar dezelfde host achter elkaar, met minstens HOST_DELAY_MS
 * ertussen. Omleidingen binnen een aanvraag pakken geen tweede plek, dat zou
 * de keten op zichzelf laten wachten.
 */
function schedule<T>(host: string, work: () => Promise<T>): Promise<T> {
  pruneHostSlots()
  const slot = hostSlots.get(host) ?? { chain: Promise.resolve(), last: 0 }
  hostSlots.set(host, slot)
  const started = slot.chain.then(async () => {
    const wait = slot.last + HOST_DELAY_MS - Date.now()
    if (wait > 0) await sleep(wait)
    try {
      return await work()
    } finally {
      slot.last = Date.now()
    }
  })
  slot.chain = started.then(
    () => undefined,
    () => undefined,
  )
  return started
}

/* ------------------------------------------------------------------ body -- */

function charsetOf(contentType: string): string {
  const match = /charset\s*=\s*"?([\w-]+)"?/i.exec(contentType)
  return match ? match[1].toLowerCase() : 'utf-8'
}

function decode(buffer: Buffer, charset: string): string {
  try {
    return new TextDecoder(charset).decode(buffer)
  } catch {
    return buffer.toString('utf8')
  }
}

async function readCapped(
  response: Response,
): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const body = response.body
  if (!body) return { ok: true, text: '' }
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > MAX_BYTES) {
        await reader.cancel().catch(() => undefined)
        return { ok: false, error: 'de pagina is groter dan 2 MB' }
      }
      chunks.push(value)
    }
  } catch (err) {
    return { ok: false, error: reason(err) }
  }
  const charset = charsetOf(response.headers.get('content-type') ?? '')
  return { ok: true, text: decode(Buffer.concat(chunks, total), charset) }
}

function typeIsReadable(contentType: string): boolean {
  const type = contentType.split(';')[0].trim().toLowerCase()
  if (!type) return true // geen header, we vertrouwen op de limiet van 2 MB
  return type === 'text/html' || type === 'application/xhtml+xml' || type.startsWith('text/')
}

function discard(response: Response): void {
  void response.body?.cancel().catch(() => undefined)
}

/* ----------------------------------------------------------------- fetch -- */

const REDIRECTS = new Set([301, 302, 303, 307, 308])

async function run(start: URL): Promise<FetchResult> {
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  let url = start

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const blocked = await guardHost(url.hostname)
    if (blocked) return { ok: false, status: null, error: blocked }

    let response: Response
    try {
      response = await fetch(url, {
        method: 'GET',
        redirect: 'manual',
        signal,
        headers: {
          'user-agent': USER_AGENT,
          accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'accept-language': 'nl-NL,nl;q=0.9',
        },
      })
    } catch (err) {
      const text = reason(err)
      return {
        ok: false,
        status: null,
        error: signal.aborted ? 'de pagina reageerde niet binnen 20 seconden' : text,
      }
    }

    if (REDIRECTS.has(response.status)) {
      const location = response.headers.get('location')
      discard(response)
      if (!location) return { ok: false, status: response.status, error: 'omleiding zonder doel' }
      let next: URL
      try {
        next = new URL(location, url)
      } catch {
        return { ok: false, status: response.status, error: 'omleiding naar een ongeldige link' }
      }
      if (next.protocol !== 'http:' && next.protocol !== 'https:') {
        return { ok: false, status: response.status, error: 'omleiding naar een ander protocol' }
      }
      url = next
      continue
    }

    if (!response.ok) {
      discard(response)
      return { ok: false, status: response.status, error: `de pagina gaf status ${response.status}` }
    }

    const contentType = response.headers.get('content-type') ?? ''
    if (!typeIsReadable(contentType)) {
      discard(response)
      return {
        ok: false,
        status: response.status,
        error: `de pagina is geen tekst maar ${contentType.split(';')[0].trim()}`,
      }
    }

    const body = await readCapped(response)
    if (!body.ok) return { ok: false, status: response.status, error: body.error }

    return {
      ok: true,
      html: body.text,
      status: response.status,
      finalUrl: response.url || url.toString(),
    }
  }

  return { ok: false, status: null, error: 'te veel omleidingen' }
}

export async function fetchPage(rawUrl: string): Promise<FetchResult> {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return { ok: false, status: null, error: 'de link is geen geldige URL' }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, status: null, error: 'alleen http en https worden opgehaald' }
  }
  return schedule(url.hostname, () => run(url))
}
