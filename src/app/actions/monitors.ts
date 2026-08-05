'use server'

import { revalidatePath } from 'next/cache'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '@/db'
import { courses, monitors } from '@/db/schema'
import { requireViewer } from '@/lib/auth'
import { isInterval } from '@/lib/monitors'
import type { ActionResult } from './plan'

const fail = (error: string) => ({ ok: false as const, error })

function boom(err: unknown, fallback: string) {
  if (err instanceof Error && err.message === 'UNAUTHORIZED') {
    return fail('Je sessie is verlopen. Log opnieuw in.')
  }
  console.error('[monitor-action]', err)
  return fail(fallback)
}

const monitorInput = z.object({
  courseId: z.string().uuid(),
  intervalMinutes: z.number().int().refine(isInterval, 'Kies een geldig interval.'),
})

/** Turns on the watch for a course. The course needs a URL to watch. */
export async function startMonitor(input: unknown): Promise<ActionResult> {
  try {
    const { household } = await requireViewer()
    const data = monitorInput.parse(input)

    const [course] = await db
      .select({ id: courses.id, url: courses.url })
      .from(courses)
      .where(and(eq(courses.id, data.courseId), eq(courses.householdId, household.id)))
      .limit(1)

    if (!course) return fail('Die cursus bestaat niet.')
    if (!course.url) return fail('Zet eerst een link bij de cursus, anders valt er niets te lezen.')

    const [existing] = await db
      .select({ id: monitors.id })
      .from(monitors)
      .where(eq(monitors.courseId, course.id))
      .limit(1)

    if (existing) {
      await db
        .update(monitors)
        .set({
          enabled: true,
          url: course.url,
          intervalMinutes: data.intervalMinutes,
          nextCheckAt: new Date(),
          failureCount: 0,
          lastError: null,
        })
        .where(eq(monitors.id, existing.id))
      revalidatePath('/', 'layout')
      return { ok: true, id: existing.id }
    }

    const [row] = await db
      .insert(monitors)
      .values({
        householdId: household.id,
        courseId: course.id,
        url: course.url,
        intervalMinutes: data.intervalMinutes,
        status: 'waiting',
        nextCheckAt: new Date(),
      })
      .returning({ id: monitors.id })

    revalidatePath('/', 'layout')
    return { ok: true, id: row.id }
  } catch (err) {
    return boom(err, 'De bewaking kon niet worden aangezet.')
  }
}

export async function setMonitorEnabled(id: string, enabled: boolean): Promise<ActionResult> {
  try {
    const { household } = await requireViewer()
    const res = await db
      .update(monitors)
      .set({ enabled, ...(enabled ? { nextCheckAt: new Date(), failureCount: 0 } : {}) })
      .where(and(eq(monitors.id, id), eq(monitors.householdId, household.id)))
      .returning({ id: monitors.id })
    if (res.length === 0) return fail('Die bewaking bestaat niet.')
    revalidatePath('/', 'layout')
    return { ok: true, id }
  } catch (err) {
    return boom(err, 'De bewaking kon niet worden aangepast.')
  }
}

export async function setMonitorInterval(id: string, intervalMinutes: number): Promise<ActionResult> {
  try {
    const { household } = await requireViewer()
    const value = z.number().int().refine(isInterval).parse(intervalMinutes)

    const res = await db
      .update(monitors)
      .set({ intervalMinutes: value })
      .where(and(eq(monitors.id, id), eq(monitors.householdId, household.id)))
      .returning({ id: monitors.id })
    if (res.length === 0) return fail('Die bewaking bestaat niet.')
    revalidatePath('/', 'layout')
    return { ok: true, id }
  } catch (err) {
    return boom(err, 'Het interval kon niet worden opgeslagen.')
  }
}

/** Puts the monitor at the front of the queue so the worker picks it up next tick. */
export async function checkMonitorNow(id: string): Promise<ActionResult> {
  try {
    const { household } = await requireViewer()
    const res = await db
      .update(monitors)
      .set({ nextCheckAt: new Date(), enabled: true })
      .where(and(eq(monitors.id, id), eq(monitors.householdId, household.id)))
      .returning({ id: monitors.id })
    if (res.length === 0) return fail('Die bewaking bestaat niet.')
    revalidatePath('/bronnen')
    return { ok: true, id }
  } catch (err) {
    return boom(err, 'De controle kon niet worden ingepland.')
  }
}

export async function deleteMonitor(id: string): Promise<ActionResult> {
  try {
    const { household } = await requireViewer()
    const res = await db
      .delete(monitors)
      .where(and(eq(monitors.id, id), eq(monitors.householdId, household.id)))
      .returning({ id: monitors.id })
    if (res.length === 0) return fail('Die bewaking bestaat niet.')
    revalidatePath('/', 'layout')
    return { ok: true }
  } catch (err) {
    return boom(err, 'De bewaking kon niet worden verwijderd.')
  }
}
