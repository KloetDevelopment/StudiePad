import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import { drizzle } from 'drizzle-orm/postgres-js'

const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL ontbreekt.')
  process.exit(1)
}

const isInternal =
  url.includes('railway.internal') || url.includes('localhost') || url.includes('127.0.0.1')

const client = postgres(url, { max: 1, ssl: isInternal ? false : 'require', prepare: false })

try {
  await migrate(drizzle(client), { migrationsFolder: './drizzle' })
  console.log('Migraties zijn doorgevoerd.')
} catch (err) {
  console.error('Migreren is mislukt:', err)
  process.exitCode = 1
} finally {
  await client.end()
}
