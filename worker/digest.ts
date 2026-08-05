import { and, eq, gt, inArray, isNull, lt, sql as raw } from 'drizzle-orm'

import { db } from '@/db'
import { alerts, courses, users } from '@/db/schema'
import type { AlertSeverity } from '@/db/schema'
import { mailIsConfigured, sendAlertMail } from '@/lib/mail'

import { log, reason } from './log'

/**
 * Verzamelt meldingen die nog niet gemaild zijn en stuurt er per huishouden
 * een mail over. De wachttijd van twee minuten laat een reeks controles in
 * een enkele mail landen.
 */

const MAX_PER_RUN = 500

export type DigestResult = { households: number; alerts: number; sent: number }

function emailEnabled(): boolean {
  const value = (process.env.WORKER_EMAIL_ENABLED ?? 'true').trim().toLowerCase()
  return value !== 'false' && value !== '0' && value !== 'nee'
}

type PendingAlert = {
  id: string
  householdId: string
  title: string
  body: string | null
  severity: AlertSeverity
  courseUrl: string | null
}

export async function runDigest(): Promise<DigestResult> {
  const empty: DigestResult = { households: 0, alerts: 0, sent: 0 }
  if (!emailEnabled()) return empty
  if (!mailIsConfigured()) return empty

  const pending: PendingAlert[] = await db
    .select({
      id: alerts.id,
      householdId: alerts.householdId,
      title: alerts.title,
      body: alerts.body,
      severity: alerts.severity,
      courseUrl: courses.url,
    })
    .from(alerts)
    .leftJoin(courses, eq(alerts.courseId, courses.id))
    .where(
      and(
        isNull(alerts.emailedAt),
        lt(alerts.createdAt, raw`now() - interval '2 minutes'`),
        // Oudere meldingen blijven in de app staan, maar we proberen ze niet eeuwig te mailen.
        gt(alerts.createdAt, raw`now() - interval '24 hours'`),
      ),
    )
    .orderBy(alerts.createdAt)
    .limit(MAX_PER_RUN)

  if (pending.length === 0) return empty

  const byHousehold = new Map<string, PendingAlert[]>()
  for (const alert of pending) {
    const list = byHousehold.get(alert.householdId)
    if (list) list.push(alert)
    else byHousehold.set(alert.householdId, [alert])
  }

  const householdIds = [...byHousehold.keys()]
  const readers = await db
    .select({ householdId: users.householdId, email: users.email })
    .from(users)
    .where(inArray(users.householdId, householdIds))

  const inboxes = new Map<string, string[]>()
  for (const reader of readers) {
    const list = inboxes.get(reader.householdId)
    if (list) list.push(reader.email)
    else inboxes.set(reader.householdId, [reader.email])
  }

  let sent = 0
  for (const [householdId, list] of byHousehold) {
    const to = inboxes.get(householdId)
    if (!to || to.length === 0) {
      log.warn('huishouden zonder mailadres, melding blijft staan', { householdId })
      continue
    }

    let ok = false
    try {
      ok = await sendAlertMail({
        to,
        items: list.map((alert) => ({
          title: alert.title,
          body: alert.body,
          severity: alert.severity,
          courseUrl: alert.courseUrl,
        })),
      })
    } catch (err) {
      log.error('mail versturen mislukt', { householdId, error: reason(err) })
      ok = false
    }

    if (!ok) {
      // emailed_at blijft leeg, de volgende ronde probeert het opnieuw.
      log.warn('mail niet verstuurd, melding blijft open', { householdId, alerts: list.length })
      continue
    }

    await db
      .update(alerts)
      .set({ emailedAt: new Date() })
      .where(
        inArray(
          alerts.id,
          list.map((alert) => alert.id),
        ),
      )

    sent += 1
    log.info('meldingen gemaild', { householdId, alerts: list.length, ontvangers: to.length })
  }

  return { households: byHousehold.size, alerts: pending.length, sent }
}
