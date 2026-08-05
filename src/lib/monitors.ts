/**
 * Shared between the client table and the server actions. It cannot live in
 * `app/actions/monitors.ts`, because a `'use server'` module may only export
 * async functions.
 */
export const INTERVALS = [60, 180, 360, 720, 1440] as const

export type IntervalMinutes = (typeof INTERVALS)[number]

export const INTERVAL_LABELS: Record<number, string> = {
  60: 'elk uur',
  180: 'elke 3 uur',
  360: 'elke 6 uur',
  720: 'elke 12 uur',
  1440: 'elke dag',
}

export function intervalLabel(minutes: number): string {
  return INTERVAL_LABELS[minutes] ?? `elke ${minutes} minuten`
}

export function isInterval(value: number): value is IntervalMinutes {
  return (INTERVALS as readonly number[]).includes(value)
}
