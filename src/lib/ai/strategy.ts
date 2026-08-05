import type { RequirementStatus } from '@/db/schema'
import { REQUIREMENT_STATUS, shortDate } from '@/lib/design'

import {
  HOUSE_STYLE,
  assertAiConfigured,
  countryCode,
  mainModel,
  runStructured,
  type AiContext,
} from './client'
import {
  cleanText,
  strategySchema,
  type Strategy,
  type StrategyRequirement,
  type StrategyRisk,
} from './schemas'

export type StrategyInput = {
  ctx: AiContext
  goalTitle: string
  goalNote?: string | null
  /** JJJJ-MM-DD. */
  targetDate?: string | null
  existingRequirements?: { title: string; description?: string | null; status: string }[]
  /** Hoeveel mensen dit doel samen doen. Standaard 1. */
  peopleCount?: number
  /** Standaard Nederland. */
  country?: string
}

const DEFAULT_COUNTRY = 'Nederland'
const TIMEOUT_MS = 90_000
const MAX_RISKS = 3
const MAX_SEARCH_TERMS = 5

const INSTRUCTIONS = `${HOUSE_STYLE}

Je bent een nuchtere studieadviseur. Iemand stelt een doel en jij zegt wat daar aan kennis, papieren en cursussen voor nodig is.
Werkwijze:
- Gebruik de webzoekfunctie om te controleren wat dit doel in de praktijk vraagt: welke opleidingen, certificaten of examens gangbaar zijn, en hoe lang die duren.
- Denk in doorlooptijden. Een cursus met twee startmomenten per jaar of een wachttijd van maanden bepaalt de volgorde. Reken terug vanaf de streefdatum als die er is.
- Denk in afhankelijkheden. Zet in order wat eerst moet en wat daarop wacht. order begint bij 1.
- Zet alleen must op iets dat echt niet kan ontbreken. should is sterk aan te raden, nice is meegenomen.
- effort kies je uit klein, gemiddeld of groot.
- selfTaught is true als iemand dit zelf kan oppakken zonder cursus, bijvoorbeeld met oefenen of lezen.
- Overlapt een punt met een eis die al in het plan staat, zet dan alreadyCovered op true en neem de bestaande formulering letterlijk over in title.
- searchTerms zijn Nederlandse zoektermen waarmee de cursuszoeker hierop verder kan. Hoogstens vijf per eis, concreet, geen hele zinnen.
- risks zijn er hoogstens drie: wat er realistisch misgaat, niet wat theoretisch kan.
- sequence is een alinea over de volgorde en waarom die zo is.
- Verzin geen cursusnamen of instituten waar je niet zeker van bent.`

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

function daysUntil(target: string): number | null {
  const parsed = Date.parse(`${target}T12:00:00Z`)
  if (Number.isNaN(parsed)) return null
  return Math.round((parsed - Date.parse(`${today()}T12:00:00Z`)) / 86_400_000)
}

function statusLabel(status: string): string {
  return status in REQUIREMENT_STATUS
    ? REQUIREMENT_STATUS[status as RequirementStatus].label
    : status
}

function buildPrompt(input: StrategyInput): string {
  const country = input.country?.trim() || DEFAULT_COUNTRY
  const lines: string[] = [`Vandaag is ${today()}.`, `Land of regio: ${country}.`]

  lines.push(`Het doel: ${input.goalTitle.trim()}`)

  const note = cleanText(input.goalNote)
  if (note) lines.push(`Toelichting van de gebruiker: ${note}`)

  const target = cleanText(input.targetDate)
  if (target) {
    const days = daysUntil(target)
    const window =
      days == null
        ? ''
        : days >= 0
          ? ` Dat is over ongeveer ${days} dagen.`
          : ` Die datum is al ${Math.abs(days)} dagen geleden.`
    lines.push(`Streefdatum: ${shortDate(target, target)}.${window}`)
  } else {
    lines.push('Er is geen streefdatum. Ga uit van een normale doorlooptijd en zeg welke die is.')
  }

  const people = Math.max(Math.trunc(input.peopleCount ?? 1), 1)
  lines.push(
    people === 1
      ? 'Een persoon werkt aan dit doel.'
      : `${people} mensen werken samen aan dit doel, dus sommige dingen kunnen parallel.`,
  )

  const existing = (input.existingRequirements ?? []).filter((item) => cleanText(item.title) !== null)
  if (existing.length > 0) {
    const rows = existing
      .map((item) => {
        const description = cleanText(item.description)
        const tail = description ? `, toelichting: ${description}` : ''
        return `- ${item.title.trim()} (status: ${statusLabel(item.status)}${tail})`
      })
      .join('\n')
    lines.push(
      `Deze eisen staan al in het plan. Wat daarmee overlapt krijgt alreadyCovered true en de bestaande titel:\n${rows}`,
    )
  } else {
    lines.push('Er staat nog niets in het plan, alles is nieuw.')
  }

  return lines.join('\n')
}

/**
 * Vertaalt een doel naar wat er aan kennis en cursussen voor nodig is, met
 * doorlooptijden, volgorde en risico's. Zoekt mee op het web, zodat de
 * doorlooptijden ergens op slaan.
 */
export async function suggestStrategy(input: StrategyInput): Promise<Strategy> {
  assertAiConfigured()

  const country = input.country?.trim() || DEFAULT_COUNTRY
  const prompt = buildPrompt(input)

  // Titels van bestaande eisen, om alreadyCovered ook zonder de modelvlag te zetten.
  const known = new Set(
    (input.existingRequirements ?? [])
      .map((item) => cleanText(item.title)?.toLowerCase())
      .filter((title): title is string => title !== undefined && title !== null),
  )

  return runStructured({
    ctx: input.ctx,
    kind: 'goal_strategy',
    model: mainModel(),
    instructions: INSTRUCTIONS,
    input: prompt,
    schema: strategySchema,
    schemaName: 'doel_strategie',
    timeoutMs: TIMEOUT_MS,
    webSearch: { countryCode: countryCode(country) },
    refine: (raw): Strategy => {
      const requirements: StrategyRequirement[] = []

      raw.requirements.forEach((item, index) => {
        const title = cleanText(item.title)
        if (!title) return

        const terms: string[] = []
        const seenTerms = new Set<string>()
        for (const term of item.searchTerms) {
          const clean = cleanText(term)
          if (!clean) continue
          const key = clean.toLowerCase()
          if (seenTerms.has(key)) continue
          seenTerms.add(key)
          terms.push(clean)
          if (terms.length >= MAX_SEARCH_TERMS) break
        }

        const order =
          Number.isFinite(item.order) && Number.isInteger(item.order) && item.order > 0
            ? item.order
            : index + 1

        requirements.push({
          title,
          description: cleanText(item.description) ?? '',
          priority: item.priority,
          effort: item.effort,
          order,
          searchTerms: terms,
          selfTaught: item.selfTaught === true,
          alreadyCovered: item.alreadyCovered === true || known.has(title.toLowerCase()),
        })
      })

      requirements.sort((a, b) => a.order - b.order)

      const risks: StrategyRisk[] = []
      for (const risk of raw.risks) {
        const title = cleanText(risk.title)
        if (!title) continue
        risks.push({ title, body: cleanText(risk.body) ?? '' })
        if (risks.length >= MAX_RISKS) break
      }

      return {
        summary: cleanText(raw.summary) ?? '',
        requirements,
        risks,
        sequence: cleanText(raw.sequence) ?? '',
      }
    },
  })
}
