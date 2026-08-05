import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'

import * as schema from './schema'

const url = process.env.DATABASE_URL

if (!url) {
  throw new Error('DATABASE_URL is niet gezet. Kopieer .env.example naar .env en vul hem in.')
}

// Railway hands out an internal hostname without a public certificate, so TLS is
// only forced when the connection string points somewhere else.
const isInternal = url.includes('railway.internal') || url.includes('localhost') || url.includes('127.0.0.1')

const globalForDb = globalThis as unknown as { __studiepadSql?: postgres.Sql }

export const sql =
  globalForDb.__studiepadSql ??
  postgres(url, {
    max: Number(process.env.DB_POOL_MAX ?? 10),
    idle_timeout: 20,
    connect_timeout: 15,
    ssl: isInternal ? false : 'require',
    prepare: false,
  })

if (process.env.NODE_ENV !== 'production') {
  globalForDb.__studiepadSql = sql
}

export const db = drizzle(sql, { schema })

export { schema }
export type Db = typeof db
