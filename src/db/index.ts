import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'

import { requireDatabaseUrl, sslFor } from './connection'
import * as schema from './schema'

const url = requireDatabaseUrl()

const globalForDb = globalThis as unknown as { __studiepadSql?: postgres.Sql }

export const sql =
  globalForDb.__studiepadSql ??
  postgres(url, {
    max: Number(process.env.DB_POOL_MAX ?? 10),
    idle_timeout: 20,
    connect_timeout: 15,
    ssl: sslFor(url),
    prepare: false,
    onnotice: () => {},
  })

if (process.env.NODE_ENV !== 'production') {
  globalForDb.__studiepadSql = sql
}

export const db = drizzle(sql, { schema })

export { schema }
export type Db = typeof db
