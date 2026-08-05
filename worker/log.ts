/**
 * Eenregelige JSON logging. Railway toont elke regel los, dus alles moet op
 * een regel passen en grepbaar blijven.
 */

export type LogFields = Record<string, unknown>

type Level = 'info' | 'warn' | 'error'

function plain(value: unknown): unknown {
  if (value instanceof Error) return `${value.name}: ${value.message}`
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'undefined') return null
  return value
}

function line(level: Level, msg: string, fields?: LogFields): string {
  const record: Record<string, unknown> = { t: new Date().toISOString(), level, msg }
  if (fields) {
    for (const [key, value] of Object.entries(fields)) {
      if (key === 't' || key === 'level' || key === 'msg') continue
      record[key] = plain(value)
    }
  }
  try {
    return JSON.stringify(record)
  } catch {
    return JSON.stringify({ t: record.t, level, msg, note: 'velden konden niet worden geserialiseerd' })
  }
}

function emit(level: Level, msg: string, fields?: LogFields): void {
  const text = line(level, msg, fields)
  if (level === 'error') console.error(text)
  else if (level === 'warn') console.warn(text)
  else console.log(text)
}

export const log = {
  info(msg: string, fields?: LogFields): void {
    emit('info', msg, fields)
  },
  warn(msg: string, fields?: LogFields): void {
    emit('warn', msg, fields)
  },
  error(msg: string, fields?: LogFields): void {
    emit('error', msg, fields)
  },
}

/** Haalt een leesbare tekst uit iets dat gegooid is. */
export function reason(err: unknown): string {
  if (err instanceof Error) return err.message || err.name
  if (typeof err === 'string') return err
  return 'onbekende fout'
}
