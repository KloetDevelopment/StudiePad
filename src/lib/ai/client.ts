// No `server-only` guard here on purpose: the background worker runs this same
// module under plain Node, where that package throws on import.
import OpenAI, { APIError } from 'openai'
import { zodTextFormat } from 'openai/helpers/zod'
import type { z } from 'zod'

import { db } from '@/db'
import { aiRunKind, aiRunStatus, aiRuns } from '@/db/schema'

/* ------------------------------------------------------------------ types -- */

export type AiRunKind = (typeof aiRunKind.enumValues)[number]
export type AiRunStatus = (typeof aiRunStatus.enumValues)[number]

/** Who the call belongs to, so a run row can be attributed later. */
export type AiContext = {
  householdId: string
  userId?: string | null
  goalId?: string | null
  requirementId?: string | null
}

/* ----------------------------------------------------------------- config -- */

/** The one error the whole module throws when the key is not set. */
export const AI_DISABLED_MESSAGE = 'OPENAI_API_KEY ontbreekt, AI-functies staan uit.'

export const DEFAULT_MODEL = 'gpt-5'
export const DEFAULT_MODEL_FAST = 'gpt-5-mini'

function envValue(name: string): string | null {
  const raw = process.env[name]
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  return trimmed.length > 0 ? trimmed : null
}

export function aiIsConfigured(): boolean {
  return envValue('OPENAI_API_KEY') !== null
}

/** Throws the single Dutch error when the key is missing. Call this first. */
export function assertAiConfigured(): void {
  if (!aiIsConfigured()) throw new Error(AI_DISABLED_MESSAGE)
}

/** Search and strategy run on this one. Read per call so a swap needs no deploy. */
export function mainModel(): string {
  return envValue('OPENAI_MODEL') ?? DEFAULT_MODEL
}

/** Page extraction runs on this one, it is the cheap model. */
export function fastModel(): string {
  return envValue('OPENAI_MODEL_FAST') ?? DEFAULT_MODEL_FAST
}

const REASONING_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const

/**
 * Optional. Left unset the model picks its own default, which keeps the code
 * working when someone points OPENAI_MODEL at a model without reasoning.
 */
function reasoningEffort(): OpenAI.ReasoningEffort | undefined {
  const raw = envValue('OPENAI_REASONING_EFFORT')?.toLowerCase()
  if (!raw) return undefined
  return (REASONING_EFFORTS as readonly string[]).includes(raw)
    ? (raw as OpenAI.ReasoningEffort)
    : undefined
}

let cachedClient: OpenAI | null = null

/** The configured client. Retries are off here, this module does its own. */
export function openaiClient(): OpenAI {
  const apiKey = envValue('OPENAI_API_KEY')
  if (!apiKey) throw new Error(AI_DISABLED_MESSAGE)
  if (!cachedClient) {
    cachedClient = new OpenAI({ apiKey, maxRetries: 0 })
  }
  return cachedClient
}

/* ------------------------------------------------------------ house style -- */

/**
 * Prepended to every system prompt. The dash rule is written out in words
 * on purpose, the characters themselves are what we are banning.
 */
export const HOUSE_STYLE = `Je schrijft alles in het Nederlands.
Stijlregels die je altijd volgt:
- Gebruik nooit lange streepjes. Geen em dash en geen en dash, in geen enkel veld. Gebruik een komma, een punt of een dubbele punt.
- Geen marketingtaal, geen superlatieven, geen wervende zinnen, geen uitroeptekens.
- Korte, concrete zinnen met feiten erin. Schrijf op wat er is, niet hoe leuk het is.
- Verzin niets. Weet je iets niet, vul dan null in of zeg dat het onbekend is.`

/* ---------------------------------------------------------------- logging -- */

function truncate(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 3)}...`
}

export type LogRunInput = {
  ctx: AiContext
  kind: AiRunKind
  status: AiRunStatus
  model: string
  prompt: string
  result?: unknown
  error?: string | null
  usage?: { input_tokens?: number; output_tokens?: number } | null
  durationMs: number
}

/** Writes one ai_runs row. Never throws, a broken log must not break a feature. */
export async function logRun(input: LogRunInput): Promise<void> {
  try {
    await db.insert(aiRuns).values({
      householdId: input.ctx.householdId,
      userId: input.ctx.userId ?? null,
      goalId: input.ctx.goalId ?? null,
      requirementId: input.ctx.requirementId ?? null,
      kind: input.kind,
      status: input.status,
      model: input.model,
      prompt: truncate(input.prompt, 4000),
      result: input.result ?? null,
      error: input.error ? truncate(input.error, 2000) : null,
      inputTokens: input.usage?.input_tokens ?? null,
      outputTokens: input.usage?.output_tokens ?? null,
      durationMs: input.durationMs,
    })
  } catch (err) {
    console.error('logRun kon geen ai_runs rij wegschrijven', err)
  }
}

/* ------------------------------------------------------------- the caller -- */

export function errorText(err: unknown): string {
  if (err instanceof APIError) {
    const status = typeof err.status === 'number' ? err.status : 'geen status'
    return `${status}: ${err.message}`
  }
  if (err instanceof Error) return err.message
  return String(err)
}

/** Only rate limits and server side hiccups are worth a second try. */
function isRetryable(err: unknown): boolean {
  if (!(err instanceof APIError)) return false
  if (typeof err.status !== 'number') return false
  return err.status === 429 || err.status >= 500
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

const RETRY_BACKOFF_MS = 2_000

async function withOneRetry<T>(attempt: () => Promise<T>): Promise<T> {
  try {
    return await attempt()
  } catch (err) {
    if (!isRetryable(err)) throw err
    await delay(RETRY_BACKOFF_MS)
    return await attempt()
  }
}

const COUNTRY_CODES: Record<string, string> = {
  nederland: 'NL',
  netherlands: 'NL',
  holland: 'NL',
  nl: 'NL',
  belgie: 'BE',
  'belgië': 'BE',
  belgium: 'BE',
  be: 'BE',
  duitsland: 'DE',
  germany: 'DE',
  de: 'DE',
}

/** Two letter code for the web search location hint, null when we cannot tell. */
export function countryCode(country: string | null | undefined): string | null {
  if (!country) return null
  return COUNTRY_CODES[country.trim().toLowerCase()] ?? null
}

export type RunSpec<TRaw, TOut> = {
  ctx: AiContext
  kind: AiRunKind
  model: string
  /** System prompt. */
  instructions: string
  /** User prompt, also what lands in the ai_runs prompt column. */
  input: string
  schema: z.ZodType<TRaw>
  /** Name of the JSON schema, letters, digits, underscores and dashes only. */
  schemaName: string
  timeoutMs: number
  /** Set to attach the hosted web search tool. */
  webSearch?: { countryCode: string | null } | null
  /** Runs inside the try, so post validation problems are logged as errors too. */
  refine: (raw: TRaw) => TOut
}

/**
 * One structured Responses API call: timeout, one retry, strict JSON output,
 * post validation and an ai_runs row. Throws on anything it cannot fix.
 */
export async function runStructured<TRaw, TOut>(spec: RunSpec<TRaw, TOut>): Promise<TOut> {
  // Before the timer, so a missing key never writes a run row.
  const client = openaiClient()

  const started = Date.now()
  const format = zodTextFormat(spec.schema, spec.schemaName)
  const effort = reasoningEffort()

  const tools: OpenAI.Responses.Tool[] = spec.webSearch
    ? [
        {
          type: 'web_search',
          search_context_size: 'medium',
          user_location: spec.webSearch.countryCode
            ? { type: 'approximate', country: spec.webSearch.countryCode }
            : null,
        },
      ]
    : []

  const attempt = () =>
    client.responses.parse(
      {
        model: spec.model,
        instructions: spec.instructions,
        input: spec.input,
        store: false,
        tools: tools.length > 0 ? tools : undefined,
        reasoning: effort ? { effort } : undefined,
        text: { format },
      },
      {
        // A fresh signal per attempt, a spent one would abort the retry at once.
        signal: AbortSignal.timeout(spec.timeoutMs),
        timeout: spec.timeoutMs,
      },
    )

  try {
    const response = await withOneRetry(attempt)

    if (response.error) {
      throw new Error(`OpenAI gaf een fout terug: ${response.error.message}`)
    }
    if (response.status === 'incomplete') {
      const reason = response.incomplete_details?.reason ?? 'onbekend'
      throw new Error(`OpenAI stopte voortijdig, reden: ${reason}.`)
    }

    const raw = response.output_parsed
    if (raw === null) {
      throw new Error('OpenAI gaf geen bruikbare JSON terug.')
    }

    const result = spec.refine(raw)

    await logRun({
      ctx: spec.ctx,
      kind: spec.kind,
      status: 'ok',
      model: spec.model,
      prompt: spec.input,
      result,
      usage: response.usage,
      durationMs: Date.now() - started,
    })

    return result
  } catch (err) {
    await logRun({
      ctx: spec.ctx,
      kind: spec.kind,
      status: 'error',
      model: spec.model,
      prompt: spec.input,
      error: errorText(err),
      durationMs: Date.now() - started,
    })
    throw err
  }
}
