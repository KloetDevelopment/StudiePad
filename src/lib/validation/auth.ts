import { z } from 'zod'

/* ---------------------------------------------------------------- bricks -- */

/** Trims and lowercases first, so " Ron@Kloet.NL " is accepted and stored as one form. */
const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Vul je e-mailadres in.')
  .max(200, 'Dat adres is te lang.')
  .pipe(z.email('Dit adres klopt niet. Kijk de spelling na.'))

const nameField = z
  .string()
  .trim()
  .min(2, 'Vul minstens twee tekens in.')
  .max(60, 'Houd het onder de zestig tekens.')

const householdField = z
  .string()
  .trim()
  .min(2, 'Vul minstens twee tekens in.')
  .max(60, 'Houd het onder de zestig tekens.')

/** New passwords only. Bestaande wachtwoorden worden niet opnieuw gekeurd. */
const newPasswordField = z
  .string()
  .min(10, 'Kies er een van minstens tien tekens. Een korte zin werkt goed.')
  .max(200, 'Dat wachtwoord is te lang.')

const tokenField = z
  .string()
  .trim()
  .min(1, 'Deze uitnodiging mist een code.')
  .max(200, 'Deze code klopt niet.')

/* --------------------------------------------------------------- schemas -- */

export const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1, 'Vul je wachtwoord in.'),
})

export const registerSchema = z.object({
  name: nameField,
  email: emailField,
  password: newPasswordField,
  householdName: householdField,
})

export const acceptInviteSchema = z.object({
  name: nameField,
  password: newPasswordField,
  token: tokenField,
})

export const inviteSchema = z.object({
  email: emailField,
  personId: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null),
    z.uuid('Die persoon herken ik niet.').nullable(),
  ),
})

export type LoginInput = z.infer<typeof loginSchema>
export type RegisterInput = z.infer<typeof registerSchema>
export type AcceptInviteInput = z.infer<typeof acceptInviteSchema>
export type InviteInput = z.infer<typeof inviteSchema>

/* ------------------------------------------------------------ form state -- */

/**
 * What every auth action hands back to useActionState. Success never returns,
 * the action redirects instead, so the shape only has to carry a failure.
 */
export type FormState = {
  ok: false
  error: string
  fieldErrors?: Record<string, string>
} | null

/** The invite action does return on success, so it gets its own shape. */
export type InviteState =
  | { ok: true; message: string; link: string | null }
  | { ok: false; error: string; fieldErrors?: Record<string, string> }
  | null

/* --------------------------------------------------------------- helpers -- */

/** First message per field, keyed by field name, ready to drop on a Field. */
export function fieldErrorsOf(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = issue.path[0]
    if (typeof key === 'string' && !(key in out)) out[key] = issue.message
  }
  return out
}

/** FormData entries are files or strings or null. Everything that is not a string becomes ''. */
export function formString(value: FormDataEntryValue | null): string {
  return typeof value === 'string' ? value : ''
}

/**
 * Only a path on this same site is allowed as a login target. "//evil.tld" and
 * "/\evil.tld" are read as absolute by browsers, so both fall back to the root.
 */
export function safeNextPath(value: unknown): string {
  if (typeof value !== 'string') return '/'
  if (!value.startsWith('/')) return '/'
  if (value.startsWith('//') || value.startsWith('/\\')) return '/'
  if (value.includes('\n') || value.includes('\r')) return '/'
  return value
}
