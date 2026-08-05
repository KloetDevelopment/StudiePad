import type { Availability } from '@/db/schema'
import { AVAILABILITY, money, shortDate } from '@/lib/design'

import {
  HOUSE_STYLE,
  assertAiConfigured,
  fastModel,
  runStructured,
  type AiContext,
} from './client'
import {
  cleanCents,
  cleanCount,
  cleanDate,
  cleanText,
  extractedPageSchema,
  type CoursePageExtract,
} from './schemas'

export type ExtractInput = {
  ctx: AiContext
  url: string
  html: string
  previous?: { priceCents: number | null; startsOn: string | null; availability: string } | null
}

const TIMEOUT_MS = 45_000
/** Ruim genoeg voor een cursuspagina, klein genoeg om de rekening laag te houden. */
export const HTML_CHAR_LIMIT = 24_000

const INSTRUCTIONS = `${HOUSE_STYLE}

Je krijgt de tekst van een cursuspagina en haalt daar de harde feiten uit. Je zoekt niet op het web, alles staat in de tekst.
Werkwijze:
- priceCents vul je in hele centen in, dus 395 euro wordt 39500. Staat er geen bedrag, zet priceCents op null en schrijf in priceNote wat er wel staat, bijvoorbeeld op aanvraag.
- Staan er meerdere prijzen, neem de prijs voor een losse deelnemer zonder korting. Is er een prijs met en zonder btw, neem het bedrag inclusief btw.
- startsOn vul je alleen bij een concrete datum, als JJJJ-MM-DD. Staan er meerdere startdatums, neem de eerstvolgende. Anders null, en zet wat er wel staat in dateNote.
- availability kies je uit unknown, open, limited, full, waitlist of unpublished. Zegt de pagina niets over plekken, kies unknown. Kies unpublished als er geen data of prijzen gepubliceerd zijn.
- seatsLeft vul je alleen als de pagina een getal noemt.
- Vul niets in wat er niet staat. Bij twijfel null.`

const BLOCK_ELEMENTS = /<\/(p|div|li|tr|section|article|h1|h2|h3|h4|h5|h6|table|ul|ol|dd|dt)\s*>/gi
const DROPPED_ELEMENTS = /<(script|style|svg|nav|footer|noscript|iframe|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi
const DROPPED_SELF_CLOSING = /<(script|style|svg|nav|footer|noscript|iframe|template)\b[^>]*\/?>/gi

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  euro: '€',
  hellip: '...',
}

/**
 * Kaalt de pagina uit tot leesbare tekst. Scheelt tokens en haalt de ruis weg
 * waar het model toch niets aan heeft.
 */
export function stripHtml(html: string, limit = HTML_CHAR_LIMIT): string {
  const text = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(DROPPED_ELEMENTS, ' ')
    .replace(DROPPED_SELF_CLOSING, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(BLOCK_ELEMENTS, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&([a-z]+);/gi, (match, name: string) => ENTITIES[name.toLowerCase()] ?? match)
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  return text.length > limit ? text.slice(0, limit) : text
}

function availabilityLabel(value: string): string {
  return value in AVAILABILITY ? AVAILABILITY[value as Availability].label : value
}

/** Wat er sinds de vorige meting is veranderd, in gewoon Nederlands. */
function diff(
  next: { priceCents: number | null; startsOn: string | null; availability: string },
  previous: ExtractInput['previous'],
): string[] {
  if (!previous) return []
  const changed: string[] = []

  const oldPrice = cleanCents(previous.priceCents)
  if (oldPrice !== next.priceCents) {
    if (oldPrice != null && next.priceCents != null) {
      changed.push(`prijs van ${money(oldPrice)} naar ${money(next.priceCents)}`)
    } else if (next.priceCents != null) {
      changed.push(`prijs nu bekend: ${money(next.priceCents)}`)
    } else {
      changed.push('prijs staat niet meer op de pagina')
    }
  }

  const oldDate = cleanDate(previous.startsOn)
  if (oldDate !== next.startsOn) {
    if (oldDate != null && next.startsOn != null) {
      changed.push(`startdatum van ${shortDate(oldDate)} naar ${shortDate(next.startsOn)}`)
    } else if (next.startsOn != null) {
      changed.push(`startdatum nu bekend: ${shortDate(next.startsOn)}`)
    } else {
      changed.push('startdatum staat niet meer op de pagina')
    }
  }

  if (previous.availability !== next.availability) {
    changed.push(
      `beschikbaarheid van ${availabilityLabel(previous.availability)} naar ${availabilityLabel(next.availability)}`,
    )
  }

  return changed
}

/**
 * Leest een opgehaalde cursuspagina uit met het snelle model. Geen webzoekactie,
 * de html komt van de monitor mee.
 */
export async function extractCoursePage(input: ExtractInput): Promise<CoursePageExtract> {
  assertAiConfigured()

  const body = stripHtml(input.html)
  if (body.length === 0) {
    throw new Error('De pagina bevat geen leesbare tekst om uit te lezen.')
  }

  const prompt = [
    `Vandaag is ${new Date().toISOString().slice(0, 10)}.`,
    `Link van de pagina: ${input.url}`,
    'Tekst van de pagina:',
    body,
  ].join('\n')

  return runStructured({
    ctx: input.ctx,
    kind: 'page_extract',
    model: fastModel(),
    instructions: INSTRUCTIONS,
    input: prompt,
    schema: extractedPageSchema,
    schemaName: 'cursuspagina',
    timeoutMs: TIMEOUT_MS,
    webSearch: null,
    refine: (raw): CoursePageExtract => {
      const page = {
        title: cleanText(raw.title),
        priceCents: cleanCents(raw.priceCents),
        priceNote: cleanText(raw.priceNote),
        startsOn: cleanDate(raw.startsOn),
        dateNote: cleanText(raw.dateNote),
        availability: raw.availability,
        seatsLeft: cleanCount(raw.seatsLeft),
      }
      // Het verschil rekenen we zelf uit, dat is exacter dan het model het schrijft.
      return { ...page, changed: diff(page, input.previous ?? null) }
    },
  })
}
