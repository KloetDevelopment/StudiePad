import { z } from 'zod'

import { availability } from '@/db/schema'

/*
 * Everything here is sent to the model as a strict JSON schema, so keep it to
 * plain types. No min, max, regex or int on the zod side: strict Structured
 * Outputs does not support those keywords. The real checks live in the clean
 * helpers at the bottom and run on whatever the model hands back.
 */

/** Mirrors the availability enum in the database, so nothing can drift. */
export const availabilitySchema = z.enum(availability.enumValues)
export type AvailabilityValue = z.infer<typeof availabilitySchema>

/* ---------------------------------------------------------- course search -- */

export const foundCourseSchema = z.object({
  title: z.string().describe('De naam van de cursus zoals die op de pagina staat.'),
  provider: z.string().nullable().describe('De aanbieder of het opleidingsinstituut.'),
  url: z.string().describe('De volledige link naar de cursuspagina zelf, beginnend met http of https.'),
  location: z.string().nullable().describe('Plaats of locatie, of online.'),
  priceCents: z
    .number()
    .nullable()
    .describe('Prijs in hele centen, dus 395 euro wordt 39500. null als de pagina geen bedrag noemt.'),
  priceNote: z
    .string()
    .nullable()
    .describe('Korte tekst als er geen bedrag staat, bijvoorbeeld op aanvraag.'),
  startsOn: z
    .string()
    .nullable()
    .describe('Startdatum als JJJJ-MM-DD, alleen bij een concrete gepubliceerde datum. Anders null.'),
  dateNote: z
    .string()
    .nullable()
    .describe('Wat je wel over de datum weet, bijvoorbeeld 2027-01 of datum onbekend.'),
  durationDays: z.number().nullable().describe('Aantal lesdagen, null als het er niet staat.'),
  availability: availabilitySchema.describe('Kies unknown als de pagina niets over plekken zegt.'),
  summary: z.string().describe('Maximaal twee zinnen, Nederlands, feitelijk.'),
  relevance: z.number().describe('Getal tussen 0 en 1, hoe goed de cursus de gevraagde vaardigheid dekt.'),
  why: z.string().describe('Een zin, waarom deze cursus bij de vaardigheid past.'),
})
export type FoundCourse = z.infer<typeof foundCourseSchema>

export const courseSearchSchema = z.object({
  results: z.array(foundCourseSchema).describe('De gevonden cursussen, meest relevante eerst.'),
})
export type CourseSearchResult = z.infer<typeof courseSearchSchema>

/* -------------------------------------------------------------- strategy -- */

export const strategyPrioritySchema = z.enum(['must', 'should', 'nice'])
export type StrategyPriority = z.infer<typeof strategyPrioritySchema>

export const strategyEffortSchema = z.enum(['klein', 'gemiddeld', 'groot'])
export type StrategyEffort = z.infer<typeof strategyEffortSchema>

export const strategyRequirementSchema = z.object({
  title: z.string().describe('De vaardigheid of het op te leveren resultaat, concreet.'),
  description: z.string().describe('Een of twee zinnen die beschrijven wanneer dit klaar is.'),
  priority: strategyPrioritySchema,
  effort: strategyEffortSchema,
  order: z.number().describe('Ruwe plek in de aanloop, 1 is als eerste oppakken.'),
  searchTerms: z.array(z.string()).describe('Zoektermen waarmee de cursuszoeker hiervoor moet zoeken.'),
  selfTaught: z.boolean().describe('true als je dit gewoon zelf doet en er geen cursus voor nodig is.'),
  alreadyCovered: z.boolean().describe('true als dit overlapt met een eis die al in het plan staat.'),
})
export type StrategyRequirement = z.infer<typeof strategyRequirementSchema>

export const strategyRiskSchema = z.object({
  title: z.string().describe('Korte naam van het risico.'),
  body: z.string().describe('Een of twee zinnen, wat er misgaat en wanneer.'),
})
export type StrategyRisk = z.infer<typeof strategyRiskSchema>

export const strategySchema = z.object({
  summary: z.string().describe('Twee tot drie zinnen: wat dit doel echt vraagt.'),
  requirements: z.array(strategyRequirementSchema),
  risks: z.array(strategyRiskSchema).describe('Hoogstens drie, wat er realistisch misgaat.'),
  sequence: z.string().describe('Een alinea: in welke volgorde je dit aanpakt en waarom.'),
})
export type Strategy = z.infer<typeof strategySchema>

/* ---------------------------------------------------------- page extract -- */

export const extractedPageSchema = z.object({
  title: z.string().nullable().describe('De naam van de cursus op deze pagina.'),
  priceCents: z.number().nullable().describe('Prijs in hele centen, null als er geen bedrag staat.'),
  priceNote: z.string().nullable().describe('Tekst als er geen bedrag staat, bijvoorbeeld op aanvraag.'),
  startsOn: z.string().nullable().describe('Startdatum als JJJJ-MM-DD, alleen bij een concrete datum.'),
  dateNote: z.string().nullable().describe('Wat er wel over de datum staat, anders null.'),
  availability: availabilitySchema,
  seatsLeft: z.number().nullable().describe('Aantal vrije plekken als de pagina een getal noemt.'),
})
export type ExtractedPage = z.infer<typeof extractedPageSchema>

/** What extractCoursePage hands back: the page fields plus what moved. */
export type CoursePageExtract = ExtractedPage & {
  /** Verschillen met de vorige meting, in gewoon Nederlands. */
  changed: string[]
}

/* --------------------------------------------------------------- cleaners -- */

const UTM_PARAM = /^(utm_|mc_|pk_)/i
const TRACKING_PARAMS = new Set(['gclid', 'fbclid', 'msclkid', 'igshid', 'ref', 'ref_src'])

/**
 * Canonical form of a course link, or null when it is not a usable http link.
 * Lowercases the host, drops the fragment, drops tracking params and drops a
 * trailing slash, so the same page cannot land in the plan twice.
 */
export function normaliseUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (!url.hostname) return null

  url.hostname = url.hostname.toLowerCase()
  url.hash = ''
  for (const key of [...url.searchParams.keys()]) {
    if (UTM_PARAM.test(key) || TRACKING_PARAMS.has(key.toLowerCase())) {
      url.searchParams.delete(key)
    }
  }
  if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
    url.pathname = url.pathname.replace(/\/+$/, '')
  }
  return url.toString()
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** Keeps a real calendar date in JJJJ-MM-DD, turns anything else into null. */
export function cleanDate(value: string | null | undefined): string | null {
  if (!value) return null
  const text = value.trim()
  if (!ISO_DATE.test(text)) return null
  const [year, month, day] = text.split('-').map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, day))
  const real =
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  return real ? text : null
}

/** Cents must be a whole number and cannot be negative. */
export function cleanCents(value: number | null | undefined): number | null {
  if (value == null) return null
  if (!Number.isFinite(value)) return null
  if (!Number.isInteger(value) || value < 0) return null
  return value
}

/** Same rule as cents, used for day counts and seat counts. */
export function cleanCount(value: number | null | undefined): number | null {
  return cleanCents(value)
}

export function clamp01(value: number | null | undefined): number {
  if (value == null || !Number.isFinite(value)) return 0
  if (value < 0) return 0
  if (value > 1) return 1
  return value
}

/** Trims, and turns an empty string into null. */
export function cleanText(value: string | null | undefined): string | null {
  if (value == null) return null
  const text = value.trim()
  return text.length > 0 ? text : null
}
