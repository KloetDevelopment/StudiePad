'use server'

import { revalidatePath } from 'next/cache'
import { and, eq, sql as raw } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '@/db'
import {
  alerts,
  courses,
  enrollments,
  goals,
  monitors,
  people,
  requirements,
} from '@/db/schema'
import { requireViewer } from '@/lib/auth'

export type ActionResult<T = undefined> =
  | ({ ok: true } & (T extends undefined ? { id?: string } : { data: T }))
  | { ok: false; error: string }

const fail = (error: string) => ({ ok: false as const, error })

/** Turns a thrown error into something safe to show, and logs the real one. */
function boom(err: unknown, fallback: string) {
  if (err instanceof Error && err.message === 'UNAUTHORIZED') {
    return fail('Je sessie is verlopen. Log opnieuw in.')
  }
  console.error('[action]', err)
  return fail(fallback)
}

/* --------------------------------------------------------------- shapes -- */

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Gebruik het formaat jjjj-mm-dd.')
  .refine((v) => !Number.isNaN(Date.parse(v)), 'Dat is geen bestaande datum.')

const optionalDate = z.union([isoDate, z.literal('')]).nullish()
const trimmed = (min: number, max: number) => z.string().trim().min(min).max(max)
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null))

const goalInput = z.object({
  title: trimmed(2, 120),
  note: optionalText(1000),
  targetDate: optionalDate,
  status: z.enum(['idea', 'later', 'active', 'done']),
  isPrimary: z.boolean().default(false),
})

const requirementInput = z.object({
  goalId: z.string().uuid(),
  title: trimmed(2, 160),
  description: optionalText(1000),
  status: z.enum(['none', 'risk', 'option', 'planned', 'self', 'covered']),
})

const courseInput = z.object({
  title: trimmed(2, 200),
  provider: optionalText(120),
  url: z
    .string()
    .trim()
    .url('Dat is geen geldige link.')
    .refine((v) => /^https?:/i.test(v), 'De link moet met http of https beginnen.')
    .nullish()
    .or(z.literal('').transform(() => null)),
  location: optionalText(120),
  priceCents: z.number().int().min(0).max(100_000_00).nullable(),
  priceNote: optionalText(80),
  startsOn: optionalDate,
  dateNote: optionalText(80),
  durationDays: z.number().int().min(0).max(365).nullable(),
  availability: z.enum(['unknown', 'open', 'limited', 'full', 'waitlist', 'unpublished']),
  summary: optionalText(600),
})

const personInput = z.object({
  name: trimmed(1, 60),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Kies een kleur.'),
})

const enrollmentInput = z.object({
  requirementId: z.string().uuid(),
  courseId: z.string().uuid(),
  personId: z.string().uuid().nullable(),
  state: z.enum(['option', 'planned', 'booked', 'waitlist', 'done']),
  note: optionalText(300),
})

/* ------------------------------------------------------------ ownership -- */

async function ownGoal(goalId: string, householdId: string) {
  const [row] = await db
    .select({ id: goals.id })
    .from(goals)
    .where(and(eq(goals.id, goalId), eq(goals.householdId, householdId)))
    .limit(1)
  return !!row
}

async function ownRequirement(requirementId: string, householdId: string) {
  const [row] = await db
    .select({ id: requirements.id })
    .from(requirements)
    .innerJoin(goals, eq(goals.id, requirements.goalId))
    .where(and(eq(requirements.id, requirementId), eq(goals.householdId, householdId)))
    .limit(1)
  return !!row
}

async function ownCourse(courseId: string, householdId: string) {
  const [row] = await db
    .select({ id: courses.id })
    .from(courses)
    .where(and(eq(courses.id, courseId), eq(courses.householdId, householdId)))
    .limit(1)
  return !!row
}

function touched() {
  revalidatePath('/', 'layout')
}

/* ---------------------------------------------------------------- goals -- */

export async function createGoal(input: unknown): Promise<ActionResult> {
  try {
    const { household } = await requireViewer()
    const data = goalInput.parse(input)

    const [{ next }] = await db
      .select({ next: raw<number>`coalesce(max(${goals.sort}), -1) + 1` })
      .from(goals)
      .where(eq(goals.householdId, household.id))

    const [row] = await db
      .insert(goals)
      .values({
        householdId: household.id,
        title: data.title,
        note: data.note ?? null,
        targetDate: data.targetDate || null,
        status: data.status,
        isPrimary: data.isPrimary,
        sort: next,
      })
      .returning({ id: goals.id })

    if (data.isPrimary) await clearOtherPrimaries(household.id, row.id)
    touched()
    return { ok: true, id: row.id }
  } catch (err) {
    return boom(err, 'Het doel kon niet worden opgeslagen.')
  }
}

export async function updateGoal(id: string, input: unknown): Promise<ActionResult> {
  try {
    const { household } = await requireViewer()
    if (!(await ownGoal(id, household.id))) return fail('Dat doel bestaat niet.')
    const data = goalInput.parse(input)

    await db
      .update(goals)
      .set({
        title: data.title,
        note: data.note ?? null,
        targetDate: data.targetDate || null,
        status: data.status,
        isPrimary: data.isPrimary,
        updatedAt: new Date(),
      })
      .where(eq(goals.id, id))

    if (data.isPrimary) await clearOtherPrimaries(household.id, id)
    touched()
    return { ok: true, id }
  } catch (err) {
    return boom(err, 'Het doel kon niet worden bijgewerkt.')
  }
}

async function clearOtherPrimaries(householdId: string, keepId: string) {
  await db
    .update(goals)
    .set({ isPrimary: false })
    .where(and(eq(goals.householdId, householdId), raw`${goals.id} <> ${keepId}`))
}

export async function deleteGoal(id: string): Promise<ActionResult> {
  try {
    const { household } = await requireViewer()
    if (!(await ownGoal(id, household.id))) return fail('Dat doel bestaat niet.')
    await db.delete(goals).where(eq(goals.id, id))
    touched()
    return { ok: true }
  } catch (err) {
    return boom(err, 'Het doel kon niet worden verwijderd.')
  }
}

export async function reorderGoals(ids: string[]): Promise<ActionResult> {
  try {
    const { household } = await requireViewer()
    const parsed = z.array(z.string().uuid()).max(200).parse(ids)
    await db.transaction(async (tx) => {
      for (const [index, id] of parsed.entries()) {
        await tx
          .update(goals)
          .set({ sort: index })
          .where(and(eq(goals.id, id), eq(goals.householdId, household.id)))
      }
    })
    touched()
    return { ok: true }
  } catch (err) {
    return boom(err, 'De volgorde kon niet worden opgeslagen.')
  }
}

/* ----------------------------------------------------------- eisen ------ */

export async function createRequirement(input: unknown): Promise<ActionResult> {
  try {
    const { household } = await requireViewer()
    const data = requirementInput.parse(input)
    if (!(await ownGoal(data.goalId, household.id))) return fail('Dat doel bestaat niet.')

    const [{ next }] = await db
      .select({ next: raw<number>`coalesce(max(${requirements.sort}), -1) + 1` })
      .from(requirements)
      .where(eq(requirements.goalId, data.goalId))

    const [row] = await db
      .insert(requirements)
      .values({
        goalId: data.goalId,
        title: data.title,
        description: data.description ?? null,
        status: data.status,
        sort: next,
      })
      .returning({ id: requirements.id })

    touched()
    return { ok: true, id: row.id }
  } catch (err) {
    return boom(err, 'De eis kon niet worden opgeslagen.')
  }
}

/** Adds several requirements at once. Used by the AI strategy panel. */
export async function createRequirements(
  goalId: string,
  items: { title: string; description?: string | null; status?: string }[],
): Promise<ActionResult<{ created: number }>> {
  try {
    const { household } = await requireViewer()
    if (!(await ownGoal(goalId, household.id))) return fail('Dat doel bestaat niet.')

    const parsed = z
      .array(
        z.object({
          title: trimmed(2, 160),
          description: optionalText(1000),
          status: z.enum(['none', 'risk', 'option', 'planned', 'self', 'covered']).default('none'),
        }),
      )
      .min(1)
      .max(30)
      .parse(items)

    const [{ next }] = await db
      .select({ next: raw<number>`coalesce(max(${requirements.sort}), -1) + 1` })
      .from(requirements)
      .where(eq(requirements.goalId, goalId))

    await db.insert(requirements).values(
      parsed.map((item, i) => ({
        goalId,
        title: item.title,
        description: item.description ?? null,
        status: item.status,
        sort: next + i,
      })),
    )

    touched()
    return { ok: true, data: { created: parsed.length } }
  } catch (err) {
    return boom(err, 'De eisen konden niet worden toegevoegd.')
  }
}

export async function updateRequirement(id: string, input: unknown): Promise<ActionResult> {
  try {
    const { household } = await requireViewer()
    if (!(await ownRequirement(id, household.id))) return fail('Die eis bestaat niet.')
    const data = requirementInput.parse(input)
    if (!(await ownGoal(data.goalId, household.id))) return fail('Dat doel bestaat niet.')

    await db
      .update(requirements)
      .set({
        goalId: data.goalId,
        title: data.title,
        description: data.description ?? null,
        status: data.status,
        updatedAt: new Date(),
      })
      .where(eq(requirements.id, id))

    touched()
    return { ok: true, id }
  } catch (err) {
    return boom(err, 'De eis kon niet worden bijgewerkt.')
  }
}

export async function deleteRequirement(id: string): Promise<ActionResult> {
  try {
    const { household } = await requireViewer()
    if (!(await ownRequirement(id, household.id))) return fail('Die eis bestaat niet.')
    await db.delete(requirements).where(eq(requirements.id, id))
    touched()
    return { ok: true }
  } catch (err) {
    return boom(err, 'De eis kon niet worden verwijderd.')
  }
}

/* ------------------------------------------------------------- cursussen -- */

export async function createCourse(
  input: unknown,
  link?: { requirementId: string; personId: string | null; state: string },
): Promise<ActionResult<{ courseId: string }>> {
  try {
    const { household } = await requireViewer()
    const data = courseInput.parse(input)

    const courseId = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(courses)
        .values({
          householdId: household.id,
          title: data.title,
          provider: data.provider ?? null,
          url: data.url ?? null,
          location: data.location ?? null,
          priceCents: data.priceCents,
          priceNote: data.priceNote ?? null,
          startsOn: data.startsOn || null,
          dateNote: data.dateNote ?? null,
          durationDays: data.durationDays,
          availability: data.availability,
          summary: data.summary ?? null,
          source: 'manual',
        })
        .returning({ id: courses.id })

      if (link) {
        const parsed = enrollmentInput.parse({ ...link, courseId: row.id })
        await tx.insert(enrollments).values({
          requirementId: parsed.requirementId,
          courseId: row.id,
          personId: parsed.personId,
          state: parsed.state,
          note: parsed.note ?? null,
        })
        await tx
          .update(requirements)
          .set({ status: parsed.state === 'option' ? 'option' : 'planned', updatedAt: new Date() })
          .where(and(eq(requirements.id, parsed.requirementId), raw`${requirements.status} = 'none'`))
      }

      return row.id
    })

    touched()
    return { ok: true, data: { courseId } }
  } catch (err) {
    return boom(err, 'De cursus kon niet worden opgeslagen.')
  }
}

export async function updateCourse(id: string, input: unknown): Promise<ActionResult> {
  try {
    const { household } = await requireViewer()
    if (!(await ownCourse(id, household.id))) return fail('Die cursus bestaat niet.')
    const data = courseInput.parse(input)

    await db
      .update(courses)
      .set({
        title: data.title,
        provider: data.provider ?? null,
        url: data.url ?? null,
        location: data.location ?? null,
        priceCents: data.priceCents,
        priceNote: data.priceNote ?? null,
        startsOn: data.startsOn || null,
        dateNote: data.dateNote ?? null,
        durationDays: data.durationDays,
        availability: data.availability,
        summary: data.summary ?? null,
        updatedAt: new Date(),
      })
      .where(eq(courses.id, id))

    // Keep the monitor pointed at the current URL.
    if (data.url) {
      await db.update(monitors).set({ url: data.url }).where(eq(monitors.courseId, id))
    }

    touched()
    return { ok: true, id }
  } catch (err) {
    return boom(err, 'De cursus kon niet worden bijgewerkt.')
  }
}

export async function deleteCourse(id: string): Promise<ActionResult> {
  try {
    const { household } = await requireViewer()
    if (!(await ownCourse(id, household.id))) return fail('Die cursus bestaat niet.')
    await db.delete(courses).where(eq(courses.id, id))
    touched()
    return { ok: true }
  } catch (err) {
    return boom(err, 'De cursus kon niet worden verwijderd.')
  }
}

/* ---------------------------------------------------------- koppelingen -- */

export async function linkCourse(input: unknown): Promise<ActionResult> {
  try {
    const { household } = await requireViewer()
    const data = enrollmentInput.parse(input)
    if (!(await ownRequirement(data.requirementId, household.id))) return fail('Die eis bestaat niet.')
    if (!(await ownCourse(data.courseId, household.id))) return fail('Die cursus bestaat niet.')

    const [existing] = await db
      .select({ id: enrollments.id })
      .from(enrollments)
      .where(
        and(
          eq(enrollments.requirementId, data.requirementId),
          eq(enrollments.courseId, data.courseId),
          data.personId ? eq(enrollments.personId, data.personId) : raw`${enrollments.personId} is null`,
        ),
      )
      .limit(1)

    if (existing) return fail('Die cursus staat al bij deze eis, voor dezelfde persoon.')

    const [row] = await db
      .insert(enrollments)
      .values({
        requirementId: data.requirementId,
        courseId: data.courseId,
        personId: data.personId,
        state: data.state,
        note: data.note ?? null,
      })
      .returning({ id: enrollments.id })

    await db
      .update(requirements)
      .set({ status: data.state === 'option' ? 'option' : 'planned', updatedAt: new Date() })
      .where(and(eq(requirements.id, data.requirementId), raw`${requirements.status} = 'none'`))

    touched()
    return { ok: true, id: row.id }
  } catch (err) {
    return boom(err, 'De koppeling kon niet worden gemaakt.')
  }
}

export async function updateEnrollment(id: string, input: unknown): Promise<ActionResult> {
  try {
    const { household } = await requireViewer()
    const data = z
      .object({
        personId: z.string().uuid().nullable(),
        state: z.enum(['option', 'planned', 'booked', 'waitlist', 'done']),
        note: optionalText(300),
      })
      .parse(input)

    const [owned] = await db
      .select({ id: enrollments.id })
      .from(enrollments)
      .innerJoin(requirements, eq(requirements.id, enrollments.requirementId))
      .innerJoin(goals, eq(goals.id, requirements.goalId))
      .where(and(eq(enrollments.id, id), eq(goals.householdId, household.id)))
      .limit(1)
    if (!owned) return fail('Die koppeling bestaat niet.')

    await db
      .update(enrollments)
      .set({ personId: data.personId, state: data.state, note: data.note ?? null })
      .where(eq(enrollments.id, id))

    touched()
    return { ok: true, id }
  } catch (err) {
    return boom(err, 'De koppeling kon niet worden bijgewerkt.')
  }
}

export async function unlinkCourse(id: string): Promise<ActionResult> {
  try {
    const { household } = await requireViewer()
    const [owned] = await db
      .select({ requirementId: enrollments.requirementId })
      .from(enrollments)
      .innerJoin(requirements, eq(requirements.id, enrollments.requirementId))
      .innerJoin(goals, eq(goals.id, requirements.goalId))
      .where(and(eq(enrollments.id, id), eq(goals.householdId, household.id)))
      .limit(1)
    if (!owned) return fail('Die koppeling bestaat niet.')

    await db.delete(enrollments).where(eq(enrollments.id, id))

    // A requirement with nothing left on it goes back to being an open hole.
    const [{ left }] = await db
      .select({ left: raw<number>`count(*)::int` })
      .from(enrollments)
      .where(eq(enrollments.requirementId, owned.requirementId))

    if (left === 0) {
      await db
        .update(requirements)
        .set({ status: 'none', updatedAt: new Date() })
        .where(
          and(
            eq(requirements.id, owned.requirementId),
            raw`${requirements.status} in ('planned','option','risk')`,
          ),
        )
    }

    touched()
    return { ok: true }
  } catch (err) {
    return boom(err, 'De koppeling kon niet worden losgemaakt.')
  }
}

/* -------------------------------------------------------------- personen -- */

export async function createPerson(input: unknown): Promise<ActionResult> {
  try {
    const { household } = await requireViewer()
    const data = personInput.parse(input)

    const [{ next }] = await db
      .select({ next: raw<number>`coalesce(max(${people.sort}), -1) + 1` })
      .from(people)
      .where(eq(people.householdId, household.id))

    const [row] = await db
      .insert(people)
      .values({ householdId: household.id, name: data.name, color: data.color, sort: next })
      .returning({ id: people.id })

    touched()
    return { ok: true, id: row.id }
  } catch (err) {
    return boom(err, 'De persoon kon niet worden opgeslagen.')
  }
}

export async function updatePerson(id: string, input: unknown): Promise<ActionResult> {
  try {
    const { household } = await requireViewer()
    const data = personInput.parse(input)
    const res = await db
      .update(people)
      .set({ name: data.name, color: data.color })
      .where(and(eq(people.id, id), eq(people.householdId, household.id)))
      .returning({ id: people.id })
    if (res.length === 0) return fail('Die persoon bestaat niet.')
    touched()
    return { ok: true, id }
  } catch (err) {
    return boom(err, 'De persoon kon niet worden bijgewerkt.')
  }
}

export async function deletePerson(id: string): Promise<ActionResult> {
  try {
    const { household } = await requireViewer()
    const [row] = await db
      .select({ userId: people.userId })
      .from(people)
      .where(and(eq(people.id, id), eq(people.householdId, household.id)))
      .limit(1)
    if (!row) return fail('Die persoon bestaat niet.')
    if (row.userId) return fail('Deze persoon heeft een eigen login. Verwijder eerst het account.')

    await db.delete(people).where(eq(people.id, id))
    touched()
    return { ok: true }
  } catch (err) {
    return boom(err, 'De persoon kon niet worden verwijderd.')
  }
}

/* --------------------------------------------------------------- alerts -- */

export async function markAlertsRead(ids?: string[]): Promise<ActionResult> {
  try {
    const { household } = await requireViewer()
    if (ids && ids.length > 0) {
      const parsed = z.array(z.string().uuid()).max(200).parse(ids)
      await db
        .update(alerts)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(alerts.householdId, household.id),
            raw`${alerts.id} = any(${parsed}::uuid[])`,
            raw`${alerts.readAt} is null`,
          ),
        )
    } else {
      await db
        .update(alerts)
        .set({ readAt: new Date() })
        .where(and(eq(alerts.householdId, household.id), raw`${alerts.readAt} is null`))
    }
    touched()
    return { ok: true }
  } catch (err) {
    return boom(err, 'De meldingen konden niet worden bijgewerkt.')
  }
}
