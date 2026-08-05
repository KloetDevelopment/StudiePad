import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import { drizzle } from 'drizzle-orm/postgres-js'

import { sslFor } from './connection'

const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL ontbreekt.')
  process.exit(1)
}

const client = postgres(url, {
  max: 1,
  ssl: sslFor(url),
  prepare: false,
  // "already exists, skipping" on a second run is expected, not news.
  onnotice: () => {},
})

try {
  await migrate(drizzle(client), { migrationsFolder: './drizzle' })
  console.log('Migraties zijn doorgevoerd.')
} catch (err) {
  console.error('Migreren is mislukt:', err)
  process.exitCode = 1
} finally {
  await client.end()
}
