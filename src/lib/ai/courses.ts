import {
  HOUSE_STYLE,
  assertAiConfigured,
  countryCode,
  mainModel,
  runStructured,
  type AiContext,
} from './client'
import {
  clamp01,
  cleanCents,
  cleanCount,
  cleanDate,
  cleanText,
  courseSearchSchema,
  normaliseUrl,
  type FoundCourse,
} from './schemas'

export type SearchInput = {
  ctx: AiContext
  /** Vrije tekst van de gebruiker. */
  query: string
  /** De vaardigheid die de cursus moet dekken. */
  requirementTitle?: string
  requirementDescription?: string
  goalTitle?: string
  /** Standaard Nederland. */
  country?: string
  /** Standaard 6, hoogstens 12. */
  maxResults?: number
  /** Staat al in het plan, komt niet nog een keer terug. */
  existingUrls?: string[]
}

const DEFAULT_COUNTRY = 'Nederland'
const DEFAULT_MAX_RESULTS = 6
const HARD_MAX_RESULTS = 12
/** Extra kandidaten vragen, want het filter hieronder gooit er altijd wat weg. */
const OVERSHOOT = 4
const TIMEOUT_MS = 90_000

const INSTRUCTIONS = `${HOUSE_STYLE}

Je zoekt echte, bestaande cursussen en opleidingen op het open web.
Werkwijze:
- Gebruik de webzoekfunctie voordat je antwoordt. Elk veld komt van een pagina die je echt hebt gezien.
- Geef de directe link naar de cursuspagina zelf. Geen zoekresultaat, geen overzichtspagina, geen homepage.
- Neem alleen aanbieders op die de cursus nu aanbieden.
- priceCents vul je in hele centen in, dus 395 euro wordt 39500. Staat er geen bedrag, zet priceCents op null en schrijf in priceNote wat er wel staat.
- startsOn vul je alleen als er een concrete datum op de pagina staat, als JJJJ-MM-DD. Anders null, en zet wat je wel weet in dateNote, bijvoorbeeld 2027-01 of datum onbekend.
- availability kies je uit unknown, open, limited, full, waitlist of unpublished. Zegt de pagina niets over plekken, kies unknown.
- relevance is een getal tussen 0 en 1 dat zegt hoe goed de cursus de gevraagde vaardigheid dekt.
- summary is hoogstens twee zinnen. why is een zin.
- Verzin geen links en geen prijzen. Twijfel je over een veld, vul null in.`

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

function buildPrompt(input: SearchInput, ask: number, skip: string[]): string {
  const country = input.country?.trim() || DEFAULT_COUNTRY
  const lines: string[] = [
    `Vandaag is ${today()}.`,
    `Zoek in of rond: ${country}.`,
    `Zoekvraag van de gebruiker: ${input.query.trim()}`,
  ]

  const requirement = cleanText(input.requirementTitle)
  if (requirement) lines.push(`De cursus moet deze vaardigheid dekken: ${requirement}`)

  const description = cleanText(input.requirementDescription)
  if (description) lines.push(`Toelichting op die vaardigheid: ${description}`)

  const goal = cleanText(input.goalTitle)
  if (goal) lines.push(`Het achterliggende doel: ${goal}`)

  lines.push(`Geef hoogstens ${ask} kandidaten, de meest relevante eerst.`)

  if (skip.length > 0) {
    lines.push(
      `Deze links staan al in het plan, geef ze niet opnieuw:\n${skip.map((url) => `- ${url}`).join('\n')}`,
    )
  }

  return lines.join('\n')
}

/**
 * Zoekt cursuspagina's met de hosted web search tool en geeft alleen wat de
 * controle hieronder overleeft: echte http links, geen dubbelen, hele centen,
 * bestaande datums.
 */
export async function searchCourses(input: SearchInput): Promise<FoundCourse[]> {
  assertAiConfigured()

  const max = Math.min(Math.max(Math.trunc(input.maxResults ?? DEFAULT_MAX_RESULTS), 1), HARD_MAX_RESULTS)
  const country = input.country?.trim() || DEFAULT_COUNTRY

  // Al bekende links eerst door dezelfde normalisatie, anders vergelijkt het niet.
  const known = new Set<string>()
  const skip: string[] = []
  for (const raw of input.existingUrls ?? []) {
    const url = normaliseUrl(raw)
    if (!url || known.has(url)) continue
    known.add(url)
    skip.push(url)
  }

  const prompt = buildPrompt(input, max + OVERSHOOT, skip)

  return runStructured({
    ctx: input.ctx,
    kind: 'course_search',
    model: mainModel(),
    instructions: INSTRUCTIONS,
    input: prompt,
    schema: courseSearchSchema,
    schemaName: 'cursus_zoekresultaat',
    timeoutMs: TIMEOUT_MS,
    webSearch: { countryCode: countryCode(country) },
    refine: (raw) => {
      const seen = new Set(known)
      const kept: FoundCourse[] = []

      for (const item of raw.results) {
        const url = normaliseUrl(item.url)
        if (!url) continue
        if (seen.has(url)) continue

        const title = cleanText(item.title)
        if (!title) continue

        seen.add(url)
        kept.push({
          title,
          provider: cleanText(item.provider),
          url,
          location: cleanText(item.location),
          priceCents: cleanCents(item.priceCents),
          priceNote: cleanText(item.priceNote),
          startsOn: cleanDate(item.startsOn),
          dateNote: cleanText(item.dateNote),
          durationDays: cleanCount(item.durationDays),
          availability: item.availability,
          summary: cleanText(item.summary) ?? '',
          relevance: clamp01(item.relevance),
          why: cleanText(item.why) ?? '',
        })
      }

      kept.sort((a, b) => b.relevance - a.relevance)
      return kept.slice(0, max)
    },
  })
}
