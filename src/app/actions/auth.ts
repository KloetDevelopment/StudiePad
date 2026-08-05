'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { and, eq, isNull } from 'drizzle-orm'

import { db } from '@/db'
import { households, invites, people, users } from '@/db/schema'
import {
  endSession,
  findUserByEmail,
  getViewer,
  hashPassword,
  hashToken,
  newToken,
  startSession,
  verifyPassword,
} from '@/lib/auth'
import { PERSON_COLORS } from '@/lib/design'
import { appUrl, mailIsConfigured, sendInviteMail } from '@/lib/mail'
import {
  acceptInviteSchema,
  fieldErrorsOf,
  formString,
  inviteSchema,
  loginSchema,
  registerSchema,
  safeNextPath,
  type FormState,
  type InviteState,
} from '@/lib/validation/auth'

/* ---------------------------------------------------------------- copy --- */

const GENERIC_LOGIN = 'Dat e-mailadres en wachtwoord horen niet bij elkaar.'
const TOO_MANY = 'Te veel pogingen. Probeer het over een paar minuten opnieuw.'
const CHECK_FIELDS = 'Kijk de velden hieronder even na.'
const SOMETHING_BROKE = 'Er ging iets mis. Probeer het opnieuw.'
const SIGNUP_CLOSED = 'Nieuwe accounts staan uit. Vraag om een uitnodiging.'
const NOT_LOGGED_IN = 'Je bent niet meer ingelogd. Log opnieuw in.'

const INVITE_DAYS = 7

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/* --------------------------------------------------------- rate limiting -- */

/**
 * Deliberately tiny: a Map in process memory. It resets on every deploy and it
 * only sees the requests that land on this one instance. Good enough to slow a
 * password guesser down, not a substitute for a shared store.
 */
const attempts = new Map<string, { count: number; resetAt: number }>()
const LOGIN_LIMIT = 8
const LOGIN_WINDOW_MS = 10 * 60 * 1000

function tooManyAttempts(key: string): boolean {
  const now = Date.now()
  if (attempts.size > 500) {
    for (const [k, v] of attempts) if (v.resetAt <= now) attempts.delete(k)
  }
  const hit = attempts.get(key)
  if (!hit || hit.resetAt <= now) {
    attempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS })
    return false
  }
  hit.count += 1
  return hit.count > LOGIN_LIMIT
}

function clearAttempts(key: string): void {
  attempts.delete(key)
}

/* -------------------------------------------------------------- helpers -- */

/**
 * A real scrypt hash of a password nobody has. Verifying against it costs the
 * same as verifying a real one, so a missing account and a wrong password take
 * the same amount of time.
 */
const DUMMY_HASH =
  'scrypt$32768$8$1$3H442cJap7NhGWELwvUoag==$mjq9vqlS6HO4Q/8wrccJiVIhcZzK9bU7n0yuc4yvk6Q9GAX5GUaUY7Tjf8yY3wy3FlwoCPBKWhe5F7hiFvB2Tg=='

function signupIsOpen(): boolean {
  return (process.env.ALLOW_SIGNUP ?? 'true') !== 'false'
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === '23505'
  )
}

async function requestFingerprint(email: string): Promise<{ key: string; userAgent: string | null }> {
  const h = await headers()
  const ip = (h.get('x-forwarded-for') ?? '').split(',')[0]?.trim() || 'onbekend'
  return { key: `${email}|${ip}`, userAgent: h.get('user-agent') }
}

/** Picks the first colour nobody in this household uses yet. */
function nextColor(taken: string[]): string {
  const used = new Set(taken.map((c) => c.toLowerCase()))
  const free = PERSON_COLORS.find((c) => !used.has(c))
  return free ?? PERSON_COLORS[taken.length % PERSON_COLORS.length]
}

/* --------------------------------------------------------------- login --- */

export async function loginAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse({
    email: formString(formData.get('email')),
    password: formString(formData.get('password')),
  })
  if (!parsed.success) {
    return { ok: false, error: CHECK_FIELDS, fieldErrors: fieldErrorsOf(parsed.error) }
  }

  const { email, password } = parsed.data
  const target = safeNextPath(formString(formData.get('next')))

  try {
    const { key, userAgent } = await requestFingerprint(email)
    if (tooManyAttempts(key)) return { ok: false, error: TOO_MANY }

    const user = await findUserByEmail(email)
    if (!user) {
      // Burn the same amount of time as a real check, then say nothing useful.
      await verifyPassword(password, DUMMY_HASH)
      return { ok: false, error: GENERIC_LOGIN }
    }

    const good = await verifyPassword(password, user.passwordHash)
    if (!good) return { ok: false, error: GENERIC_LOGIN }

    clearAttempts(key)
    await startSession(user.id, userAgent)
  } catch (err) {
    console.error('[auth] inloggen mislukt:', err)
    return { ok: false, error: SOMETHING_BROKE }
  }

  redirect(target)
}

/* ------------------------------------------------------------ registreren -- */

export async function registerAction(_prev: FormState, formData: FormData): Promise<FormState> {
  if (!signupIsOpen()) return { ok: false, error: SIGNUP_CLOSED }

  const parsed = registerSchema.safeParse({
    name: formString(formData.get('name')),
    email: formString(formData.get('email')),
    password: formString(formData.get('password')),
    householdName: formString(formData.get('householdName')),
  })
  if (!parsed.success) {
    return { ok: false, error: CHECK_FIELDS, fieldErrors: fieldErrorsOf(parsed.error) }
  }

  const { name, email, password, householdName } = parsed.data
  let userId: string

  try {
    const taken = await findUserByEmail(email)
    if (taken) {
      return {
        ok: false,
        error: 'Er bestaat al een account met dit adres.',
        fieldErrors: { email: 'Er bestaat al een account met dit adres.' },
      }
    }

    const passwordHash = await hashPassword(password)

    userId = await db.transaction(async (tx) => {
      const [household] = await tx.insert(households).values({ name: householdName }).returning()
      if (!household) throw new Error('household niet aangemaakt')

      const [user] = await tx
        .insert(users)
        .values({
          householdId: household.id,
          email,
          passwordHash,
          name,
          isOwner: true,
        })
        .returning()
      if (!user) throw new Error('user niet aangemaakt')

      await tx.insert(people).values({
        householdId: household.id,
        userId: user.id,
        name,
        color: '#e0a458',
        sort: 0,
      })

      return user.id
    })

    const { userAgent } = await requestFingerprint(email)
    await startSession(userId, userAgent)
  } catch (err) {
    if (isUniqueViolation(err)) {
      return {
        ok: false,
        error: 'Er bestaat al een account met dit adres.',
        fieldErrors: { email: 'Er bestaat al een account met dit adres.' },
      }
    }
    console.error('[auth] registreren mislukt:', err)
    return { ok: false, error: SOMETHING_BROKE }
  }

  redirect('/')
}

/* ------------------------------------------------------- uitnodiging aan -- */

export async function acceptInviteAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = acceptInviteSchema.safeParse({
    name: formString(formData.get('name')),
    password: formString(formData.get('password')),
    token: formString(formData.get('token')),
  })
  if (!parsed.success) {
    return { ok: false, error: CHECK_FIELDS, fieldErrors: fieldErrorsOf(parsed.error) }
  }

  const { name, password, token } = parsed.data
  let userId: string

  try {
    const [invite] = await db
      .select()
      .from(invites)
      .where(eq(invites.tokenHash, hashToken(token)))
      .limit(1)

    if (!invite) return { ok: false, error: 'Deze uitnodiging kennen we niet. Vraag om een nieuwe.' }
    if (invite.acceptedAt) return { ok: false, error: 'Deze uitnodiging is al gebruikt.' }
    if (invite.expiresAt.getTime() < Date.now()) {
      return { ok: false, error: 'Deze uitnodiging is verlopen. Vraag om een nieuwe.' }
    }

    const taken = await findUserByEmail(invite.email)
    if (taken) {
      return {
        ok: false,
        error: 'Er bestaat al een account met dit adres. Log daarmee in.',
      }
    }

    const passwordHash = await hashPassword(password)

    userId = await db.transaction(async (tx) => {
      // Claiming the invite first, in the same transaction, keeps two people
      // clicking the same link from both getting an account.
      const claimed = await tx
        .update(invites)
        .set({ acceptedAt: new Date() })
        .where(and(eq(invites.id, invite.id), isNull(invites.acceptedAt)))
        .returning({ id: invites.id })
      if (claimed.length === 0) throw new Error('INVITE_ALREADY_USED')

      const [user] = await tx
        .insert(users)
        .values({
          householdId: invite.householdId,
          email: invite.email,
          passwordHash,
          name,
          isOwner: false,
        })
        .returning()
      if (!user) throw new Error('user niet aangemaakt')

      const linked = invite.personId
        ? await tx
            .update(people)
            .set({ userId: user.id })
            .where(
              and(
                eq(people.id, invite.personId),
                eq(people.householdId, invite.householdId),
                isNull(people.userId),
              ),
            )
            .returning({ id: people.id })
        : []

      if (linked.length === 0) {
        const rows = await tx
          .select({ color: people.color })
          .from(people)
          .where(eq(people.householdId, invite.householdId))

        await tx.insert(people).values({
          householdId: invite.householdId,
          userId: user.id,
          name,
          color: nextColor(rows.map((r) => r.color)),
          sort: rows.length,
        })
      }

      return user.id
    })

    const { userAgent } = await requestFingerprint(invite.email)
    await startSession(userId, userAgent)
  } catch (err) {
    if (err instanceof Error && err.message === 'INVITE_ALREADY_USED') {
      return { ok: false, error: 'Deze uitnodiging is al gebruikt.' }
    }
    if (isUniqueViolation(err)) {
      return { ok: false, error: 'Er bestaat al een account met dit adres. Log daarmee in.' }
    }
    console.error('[auth] uitnodiging aannemen mislukt:', err)
    return { ok: false, error: SOMETHING_BROKE }
  }

  redirect('/')
}

/* -------------------------------------------------------------- uitloggen -- */

export async function logoutAction(): Promise<void> {
  try {
    await endSession()
  } catch (err) {
    console.error('[auth] uitloggen mislukt:', err)
  }
  redirect('/inloggen')
}

/* ------------------------------------------------------------ uitnodigen -- */

export async function inviteAction(_prev: InviteState, formData: FormData): Promise<InviteState> {
  try {
    const viewer = await getViewer()
    if (!viewer) return { ok: false, error: NOT_LOGGED_IN }

    const parsed = inviteSchema.safeParse({
      email: formString(formData.get('email')),
      personId: formString(formData.get('personId')),
    })
    if (!parsed.success) {
      return { ok: false, error: CHECK_FIELDS, fieldErrors: fieldErrorsOf(parsed.error) }
    }

    const { email, personId } = parsed.data

    if (await findUserByEmail(email)) {
      return {
        ok: false,
        error: 'Dit adres heeft al een account.',
        fieldErrors: { email: 'Dit adres heeft al een account.' },
      }
    }

    if (personId) {
      const [person] = await db
        .select({ id: people.id })
        .from(people)
        .where(and(eq(people.id, personId), eq(people.householdId, viewer.household.id)))
        .limit(1)
      if (!person) return { ok: false, error: 'Die persoon staat niet in dit plan.' }
    }

    const token = newToken()
    await db.insert(invites).values({
      householdId: viewer.household.id,
      email,
      tokenHash: hashToken(token),
      invitedByUserId: viewer.user.id,
      personId,
      expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
    })

    const link = appUrl(`/uitnodiging/${token}`)

    if (!mailIsConfigured()) {
      return {
        ok: true,
        message: 'Er staat geen mail ingesteld. Stuur deze link zelf door.',
        link,
      }
    }

    const sent = await sendInviteMail({
      to: email,
      inviterName: viewer.user.name,
      householdName: viewer.household.name,
      token,
    })

    if (!sent) {
      return { ok: true, message: 'Versturen lukte niet. Stuur deze link zelf door.', link }
    }
    return { ok: true, message: `De uitnodiging staat onderweg naar ${email}.`, link: null }
  } catch (err) {
    console.error('[auth] uitnodigen mislukt:', err)
    return { ok: false, error: SOMETHING_BROKE }
  }
}

export async function revokeInviteAction(inviteId: string): Promise<InviteState> {
  try {
    const viewer = await getViewer()
    if (!viewer) return { ok: false, error: NOT_LOGGED_IN }

    // Postgres throws on a malformed uuid, so junk is stopped before the query.
    if (typeof inviteId !== 'string' || !UUID.test(inviteId)) {
      return { ok: false, error: 'Deze uitnodiging bestaat niet.' }
    }

    const gone = await db
      .delete(invites)
      .where(and(eq(invites.id, inviteId), eq(invites.householdId, viewer.household.id)))
      .returning({ id: invites.id })

    if (gone.length === 0) return { ok: false, error: 'Deze uitnodiging bestaat niet.' }
    return { ok: true, message: 'De uitnodiging is ingetrokken. De link werkt niet meer.', link: null }
  } catch (err) {
    console.error('[auth] uitnodiging intrekken mislukt:', err)
    return { ok: false, error: SOMETHING_BROKE }
  }
}
