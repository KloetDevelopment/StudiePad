import type { Options } from 'postgres'

/**
 * Whether to negotiate TLS. In order of precedence: an explicit DATABASE_SSL,
 * then an sslmode in the connection string, then a guess based on the host.
 *
 * The guess matters because Railway hands out an internal hostname on a private
 * network with no certificate, while a public proxy URL does need TLS.
 */
export function sslFor(url: string): Options<Record<string, never>>['ssl'] {
  const explicit = process.env.DATABASE_SSL?.trim().toLowerCase()
  if (explicit === 'false' || explicit === 'disable' || explicit === 'off') return false
  if (explicit === 'require' || explicit === 'true' || explicit === 'on') return 'require'
  if (explicit === 'prefer') return 'prefer'
  if (explicit === 'no-verify' || explicit === 'allow') return { rejectUnauthorized: false }

  let host = ''
  let mode = ''
  try {
    const parsed = new URL(url)
    host = parsed.hostname.toLowerCase()
    mode = (parsed.searchParams.get('sslmode') ?? '').toLowerCase()
  } catch {
    // A connection string we cannot parse gets the safe default below.
  }

  if (mode === 'disable') return false
  if (mode === 'require' || mode === 'verify-ca' || mode === 'verify-full') return 'require'
  if (mode === 'prefer' || mode === 'allow') return 'prefer'

  if (isLocalHost(host)) return false

  // Anything reachable from the open internet gets TLS.
  return 'require'
}

function isLocalHost(host: string): boolean {
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === 'postgres' ||
    host === 'db' ||
    // Docker and Railway both use a .internal suffix for private networking.
    host.endsWith('.internal') ||
    host.endsWith('.local')
  )
}

export function requireDatabaseUrl(): string {
  const url = process.env.DATABASE_URL
  if (!url) {
    throw new Error(
      'DATABASE_URL is niet gezet. Kopieer .env.example naar .env en vul hem in.',
    )
  }
  return url
}
