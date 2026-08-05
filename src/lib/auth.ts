import 'server-only'

import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { cache } from 'react'
import { cookies } from 'next/headers'
import { and, eq, gt, sql as raw } from 'drizzle-orm'

import { db } from '@/db'
import { households, people, sessions, users, type Household, type User } from '@/db/schema'

const scrypt = promisify(scryptCb) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>

export const SESSION_COOKIE = 'sp_session'
const SESSION_DAYS = 30
/** Refresh the expiry when the session is more than a day old, not on every hit. */
const REFRESH_AFTER_MS = 24 * 60 * 60 * 1000

const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

/* ------------------------------------------------------------ passwords -- */

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await scrypt(password.normalize('NFKC'), salt, 64, SCRYPT)
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false
  const [, n, r, p, saltB64, keyB64] = parts
  const salt = Buffer.from(saltB64, 'base64')
  const expected = Buffer.from(keyB64, 'base64')
  let actual: Buffer
  try {
    actual = await scrypt(password.normalize('NFKC'), salt, expected.length, {
      N: Number(n),
      r: Number(r),
      p: Number(p),
      maxmem: 64 * 1024 * 1024,
    })
  } catch {
    return false
  }
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

/* ------------------------------------------------------------- sessions -- */

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function newToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url')
}

/** Writes the session row and drops the cookie. Call it right after a successful login. */
export async function startSession(userId: string, userAgent?: string | null): Promise<void> {
  const token = newToken()
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000)

  await db.insert(sessions).values({
    id: hashToken(token),
    userId,
    expiresAt,
    userAgent: userAgent?.slice(0, 300) ?? null,
  })
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, userId))

  const jar = await cookies()
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires: expiresAt,
  })
}

export async function endSession(): Promise<void> {
  const jar = await cookies()
  const token = jar.get(SESSION_COOKIE)?.value
  if (token) await db.delete(sessions).where(eq(sessions.id, hashToken(token)))
  jar.delete(SESSION_COOKIE)
}

export type Viewer = {
  user: User
  household: Household
  /** The person row this login owns, when one is linked. */
  personId: string | null
}

/**
 * Reads the signed-in user. Memoised per request, so a page and its children
 * can all call it without extra queries.
 */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const jar = await cookies()
  const token = jar.get(SESSION_COOKIE)?.value
  if (!token) return null

  const id = hashToken(token)
  const rows = await db
    .select({ session: sessions, user: users, household: households })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(households, eq(households.id, users.householdId))
    .where(and(eq(sessions.id, id), gt(sessions.expiresAt, new Date())))
    .limit(1)

  const row = rows[0]
  if (!row) return null

  // Slide the window so an active user is not logged out on day 30.
  const age = Date.now() - row.session.createdAt.getTime()
  if (age > REFRESH_AFTER_MS) {
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000)
    await db
      .update(sessions)
      .set({ expiresAt, createdAt: new Date() })
      .where(eq(sessions.id, id))
  }

  const [person] = await db
    .select({ id: people.id })
    .from(people)
    .where(eq(people.userId, row.user.id))
    .limit(1)

  return { user: row.user, household: row.household, personId: person?.id ?? null }
})

/** Use in server actions and route handlers where an anonymous caller is a bug. */
export async function requireViewer(): Promise<Viewer> {
  const viewer = await getViewer()
  if (!viewer) throw new Error('UNAUTHORIZED')
  return viewer
}

/* -------------------------------------------------------------- signup --- */

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase()
}

export async function findUserByEmail(email: string): Promise<User | null> {
  const [row] = await db
    .select()
    .from(users)
    .where(raw`lower(${users.email}) = ${normaliseEmail(email)}`)
    .limit(1)
  return row ?? null
}

export async function purgeExpiredSessions(): Promise<void> {
  await db.delete(sessions).where(raw`${sessions.expiresAt} < now()`)
}

export { hashToken }
