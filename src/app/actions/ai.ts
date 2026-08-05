'use server'

import { revalidatePath } from 'next/cache'
import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '@/db'
import {
  courses,
  enrollments,
  goals,
  monitors,
  requirementAssignments,
  requirements,
} from '@/db/schema'
import { requireViewer } from '@/lib/auth'
import { aiIsConfigured, searchCourses, suggestStrategy } from '@/lib/ai'
import { weakestStatus } from '@/lib/queries'
import type { ActionResult } from './plan'

const fail = (error: string) => ({ ok: false as const, error })

function boom(err: unknown, fallback: string) {
  if (err instanceof Error) {
    if (err.message === 'UNAUTHORIZED') return fail('Je sessie is verlopen. Log opnieuw in.')
    if (err.message.includes('OPENAI_API_KEY')) return fail(err.message)
  }
  console.error('[ai-action]', err)
  return fail(fallback)
}

export async function aiEnabled(): Promise<boolean> {
  return aiIsConfigured()
}

/* ------------------------------------------------------- cursussen zoeken -- */

const searchInput = z.object({
  query: z.string().trim().min(3, 'Typ iets meer, dan wordt het zoeken beter.').max(300),
  requirementId: z.string().uuid().nullable(),
  goalId: z.string().uuid().nullable(),
  maxResults: z.number().int().min(1).max(10).default(6),
})

export type FoundCourse = Awaited<ReturnType<typeof searchCourses>>[number]

export async function findCourses(input: unknown): Promise<ActionResult<FoundCourse[]>> {
  try {
    const { household, user } = await requireViewer()
    if (!aiIsConfigured()) return fail('OPENAI_API_KEY ontbreekt, AI-functies staan uit.')
    const data = searchInput.parse(input)

    let requirementTitle: string | undefined
    let requirementDescription: string | undefined
    let goalTitle: string | undefined

    if (data.requirementId) {
      const [row] = await db
        .select({
          title: requirements.title,
          description: requirements.description,
          goalTitle: goals.title,
          goalId: goals.id,
        })
        .from(requirements)
        .innerJoin(goals, eq(goals.id, requirements.goalId))
        .where(and(eq(requirements.id, data.requirementId), eq(goals.householdId, household.id)))
        .limit(1)
      if (!row) return fail('Die eis bestaat niet.')
      requirementTitle = row.title
      requirementDescription = row.description ?? undefined
      goalTitle = row.goalTitle
    } else if (data.goalId) {
      const [row] = await db
        .select({ title: goals.title })
        .from(goals)
        .where(and(eq(goals.id, data.goalId), eq(goals.householdId, household.id)))
        .limit(1)
      if (!row) return fail('Dat doel bestaat niet.')
      goalTitle = row.title
    }

    // Do not hand back links that are already in the plan.
    const known = await db
      .select({ url: courses.url })
      .from(courses)
      .where(eq(courses.householdId, household.id))

    const results = await searchCourses({
      query: data.query,
      requirementTitle,
      requirementDescription,
      goalTitle,
      maxResults: data.maxResults,
      existingUrls: known.map((c) => c.url).filter((u): u is string => !!u),
      ctx: {
        householdId: household.id,
        userId: user.id,
        goalId: data.goalId ?? undefined,
        requirementId: data.requirementId ?? undefined,
      },
    })

    return { ok: true, data: results }
  } catch (err) {
    return boom(err, 'Het zoeken is misgegaan. Probeer het nog eens.')
  }
}

/* ----------------------------------------------------- gevonden overnemen -- */

const adoptInput = z.object({
  requirementId: z.string().uuid().nullable(),
  personId: z.string().uuid().nullable(),
  watch: z.boolean().default(true),
  course: z.object({
    title: z.string().trim().min(2).max(200),
    provider: z.string().trim().max(120).nullable(),
    url: z.string().trim().url(),
    location: z.string().trim().max(120).nullable(),
    priceCents: z.number().int().min(0).nullable(),
    priceNote: z.string().trim().max(80).nullable(),
    startsOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
    dateNote: z.string().trim().max(80).nullable(),
    durationDays: z.number().int().min(0).max(365).nullable(),
    availability: z.enum(['unknown', 'open', 'limited', 'full', 'waitlist', 'unpublished']),
    summary: z.string().trim().max(600).nullable(),
  }),
})

/** Saves an AI result as a real course, optionally hangs it on a requirement and starts watching it. */
export async function adoptCourse(input: unknown): Promise<ActionResult<{ courseId: string }>> {
  try {
    const { household } = await requireViewer()
    const data = adoptInput.parse(input)

    if (data.requirementId) {
      const [owned] = await db
        .select({ id: requirements.id })
        .from(requirements)
        .innerJoin(goals, eq(goals.id, requirements.goalId))
        .where(and(eq(requirements.id, data.requirementId), eq(goals.householdId, household.id)))
        .limit(1)
      if (!owned) return fail('Die eis bestaat niet.')
    }

    const courseId = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(courses)
        .values({
          householdId: household.id,
          title: data.course.title,
          provider: data.course.provider,
          url: data.course.url,
          location: data.course.location,
          priceCents: data.course.priceCents,
          priceNote: data.course.priceNote,
          startsOn: data.course.startsOn,
          dateNote: data.course.dateNote,
          durationDays: data.course.durationDays,
          availability: data.course.availability,
          summary: data.course.summary,
          source: 'ai',
        })
        .returning({ id: courses.id })

      if (data.requirementId) {
        await tx.insert(enrollments).values({
          requirementId: data.requirementId,
          courseId: row.id,
          personId: data.personId,
          state: 'option',
        })
        // A found course is a candidate, so only somebody with nothing planned
        // moves. Whoever is further along keeps where they are.
        await tx
          .update(requirementAssignments)
          .set({ status: 'option', updatedAt: new Date() })
          .where(
            and(
              eq(requirementAssignments.requirementId, data.requirementId),
              data.personId
                ? eq(requirementAssignments.personId, data.personId)
                : sql`${requirementAssignments.personId} is null`,
              eq(requirementAssignments.status, 'none'),
            ),
          )
      }

      if (data.watch) {
        await tx.insert(monitors).values({
          householdId: household.id,
          courseId: row.id,
          url: data.course.url,
          intervalMinutes: 360,
          status: 'waiting',
          nextCheckAt: new Date(),
        })
      }

      return row.id
    })

    revalidatePath('/', 'layout')
    return { ok: true, data: { courseId } }
  } catch (err) {
    return boom(err, 'De cursus kon niet worden toegevoegd.')
  }
}

/* --------------------------------------------------------------- strategie -- */

export type Strategy = Awaited<ReturnType<typeof suggestStrategy>>

export async function askStrategy(goalId: string): Promise<ActionResult<Strategy>> {
  try {
    const { household, user } = await requireViewer()
    if (!aiIsConfigured()) return fail('OPENAI_API_KEY ontbreekt, AI-functies staan uit.')
    z.string().uuid().parse(goalId)

    const goal = await db.query.goals.findFirst({
      where: and(eq(goals.id, goalId), eq(goals.householdId, household.id)),
      with: { requirements: { with: { assignments: true } } },
    })
    if (!goal) return fail('Dat doel bestaat niet.')

    const people = await db.query.people.findMany({
      where: (p, { eq: is }) => is(p.householdId, household.id),
    })

    const strategy = await suggestStrategy({
      goalTitle: goal.title,
      goalNote: goal.note,
      targetDate: goal.targetDate,
      existingRequirements: goal.requirements.map((r) => ({
        title: r.title,
        description: r.description,
        // The weakest link, so the model knows what is genuinely still open.
        status: weakestStatus(r.assignments),
      })),
      peopleCount: people.length,
      ctx: { householdId: household.id, userId: user.id, goalId },
    })

    return { ok: true, data: strategy }
  } catch (err) {
    return boom(err, 'Het advies kon niet worden opgehaald. Probeer het nog eens.')
  }
}
