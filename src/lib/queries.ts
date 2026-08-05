import 'server-only'

import { asc, desc, eq, sql as raw } from 'drizzle-orm'

import { db } from '@/db'
import {
  alerts,
  courses,
  enrollments,
  goals,
  monitors,
  people,
  requirementAssignments,
  requirements,
  users,
  type AlertEvidence,
  type Availability,
  type EnrollmentState,
  type GoalStatus,
  type MonitorState,
  type RequirementStatus,
} from '@/db/schema'
import { prettyUrl } from '@/lib/design'
import type { TimelineData, TimelineItem, TimelineKind } from '@/components/scene/types'

/* ------------------------------------------------------------- the plan -- */

export type PlanEnrollment = {
  id: string
  state: EnrollmentState
  note: string | null
  personId: string | null
  personName: string | null
  personColor: string | null
  course: {
    id: string
    title: string
    provider: string | null
    url: string | null
    location: string | null
    priceCents: number | null
    priceNote: string | null
    startsOn: string | null
    dateNote: string | null
    durationDays: number | null
    availability: Availability
    summary: string | null
    monitored: boolean
  }
}

/** One person's own progress on one requirement. personId null means nobody is on it yet. */
export type RequirementAssignee = {
  id: string
  personId: string | null
  personName: string | null
  personColor: string | null
  status: RequirementStatus
  note: string | null
}

export type PlanRequirement = {
  id: string
  goalId: string
  title: string
  description: string | null
  sort: number
  assignees: RequirementAssignee[]
  /**
   * The weakest link across everyone on this requirement. A skill two people
   * need is only really covered once both of them have it.
   */
  status: RequirementStatus
  enrollments: PlanEnrollment[]
}

/** Weakest first, so the aggregate below is a plain minimum. */
const STATUS_RANK: Record<RequirementStatus, number> = {
  none: 0,
  risk: 1,
  option: 2,
  planned: 3,
  self: 4,
  covered: 5,
}

export function weakestStatus(assignees: { status: RequirementStatus }[]): RequirementStatus {
  if (assignees.length === 0) return 'none'
  return assignees.reduce<RequirementStatus>(
    (worst, a) => (STATUS_RANK[a.status] < STATUS_RANK[worst] ? a.status : worst),
    'covered',
  )
}

export function statusRank(status: RequirementStatus): number {
  return STATUS_RANK[status]
}

export type PlanGoal = {
  id: string
  title: string
  note: string | null
  targetDate: string | null
  status: GoalStatus
  isPrimary: boolean
  sort: number
  requirements: PlanRequirement[]
  /** Requirements that have at least one enrollment, or are marked as self-taught. */
  coveredCount: number
  requirementCount: number
  /** Sum of the price of every course booked against this goal, in cents. */
  costCents: number
  /** Requirements with nothing planned at all. */
  openCount: number
}

export type Plan = {
  goals: PlanGoal[]
  people: { id: string; name: string; color: string; userId: string | null }[]
  courses: PlanCourse[]
}

export type PlanCourse = {
  id: string
  title: string
  provider: string | null
  url: string | null
  location: string | null
  priceCents: number | null
  priceNote: string | null
  startsOn: string | null
  dateNote: string | null
  durationDays: number | null
  availability: Availability
  summary: string | null
  monitored: boolean
  usedBy: number
}

const COVERED: RequirementStatus[] = ['covered', 'planned', 'self']

export async function getPlan(householdId: string): Promise<Plan> {
  const [goalRows, peopleRows, courseRows] = await Promise.all([
    db.query.goals.findMany({
      where: eq(goals.householdId, householdId),
      orderBy: [asc(goals.sort), asc(goals.createdAt)],
      with: {
        requirements: {
          orderBy: [asc(requirements.sort), asc(requirements.createdAt)],
          with: {
            assignments: { with: { person: true } },
            enrollments: {
              orderBy: [asc(enrollments.createdAt)],
              with: { course: true, person: true },
            },
          },
        },
      },
    }),
    db
      .select({ id: people.id, name: people.name, color: people.color, userId: people.userId })
      .from(people)
      .where(eq(people.householdId, householdId))
      .orderBy(asc(people.sort), asc(people.createdAt)),
    db
      .select({
        course: courses,
        monitorId: monitors.id,
        usedBy: raw<number>`(select count(*)::int from ${enrollments} where ${enrollments.courseId} = ${courses.id})`,
      })
      .from(courses)
      .leftJoin(monitors, eq(monitors.courseId, courses.id))
      .where(eq(courses.householdId, householdId))
      .orderBy(asc(courses.title)),
  ])

  const monitored = new Set(courseRows.filter((r) => r.monitorId).map((r) => r.course.id))

  const mapped: PlanGoal[] = goalRows.map((g) => {
    const reqs: PlanRequirement[] = g.requirements.map((r) => {
      const assignees: RequirementAssignee[] = r.assignments
        .map((a) => ({
          id: a.id,
          personId: a.personId,
          personName: a.person?.name ?? null,
          personColor: a.person?.color ?? null,
          status: a.status,
          note: a.note,
        }))
        // Real people first, in the household's own order, then the unassigned row.
        .sort((a, b) => {
          if (!a.personId) return 1
          if (!b.personId) return -1
          return (a.personName ?? '').localeCompare(b.personName ?? '', 'nl')
        })

      return {
        id: r.id,
        goalId: r.goalId,
        title: r.title,
        description: r.description,
        assignees,
        status: weakestStatus(assignees),
        sort: r.sort,
        enrollments: r.enrollments.map((e) => ({
          id: e.id,
          state: e.state,
          note: e.note,
          personId: e.personId,
          personName: e.person?.name ?? null,
          personColor: e.person?.color ?? null,
          course: {
            id: e.course.id,
            title: e.course.title,
            provider: e.course.provider,
            url: e.course.url,
            location: e.course.location,
            priceCents: e.course.priceCents,
            priceNote: e.course.priceNote,
            startsOn: e.course.startsOn,
            dateNote: e.course.dateNote,
            durationDays: e.course.durationDays,
            availability: e.course.availability,
            summary: e.course.summary,
            monitored: monitored.has(e.course.id),
          },
        })),
      }
    })

    // Each course counts once per goal, so two requirements sharing a course do
    // not double the bill.
    const seen = new Set<string>()
    let costCents = 0
    for (const r of reqs) {
      for (const e of r.enrollments) {
        if (e.state === 'option' || seen.has(e.course.id)) continue
        seen.add(e.course.id)
        costCents += e.course.priceCents ?? 0
      }
    }

    return {
      id: g.id,
      title: g.title,
      note: g.note,
      targetDate: g.targetDate,
      status: g.status,
      isPrimary: g.isPrimary,
      sort: g.sort,
      requirements: reqs,
      requirementCount: reqs.length,
      coveredCount: reqs.filter((r) => COVERED.includes(r.status)).length,
      openCount: reqs.filter((r) => r.status === 'none').length,
      costCents,
    }
  })

  return {
    goals: mapped,
    people: peopleRows,
    courses: courseRows.map((r) => ({
      id: r.course.id,
      title: r.course.title,
      provider: r.course.provider,
      url: r.course.url,
      location: r.course.location,
      priceCents: r.course.priceCents,
      priceNote: r.course.priceNote,
      startsOn: r.course.startsOn,
      dateNote: r.course.dateNote,
      durationDays: r.course.durationDays,
      availability: r.course.availability,
      summary: r.course.summary,
      monitored: monitored.has(r.course.id),
      usedBy: r.usedBy,
    })),
  }
}

/* ----------------------------------------------------------------- head -- */

export type PlanStats = {
  goalCount: number
  peopleCount: number
  requirementCount: number
  coveredCount: number
  openCount: number
  costCents: number
  /** Cost of everything still marked as an option, so it can be shown separately. */
  optionCostCents: number
  nextCourse: { title: string; startsOn: string; personName: string | null } | null
  /** Goals whose target date is closer than the courses that feed them. */
  clashes: { goalId: string; goalTitle: string; reason: string }[]
}

export function planStats(plan: Plan): PlanStats {
  const reqs = plan.goals.flatMap((g) => g.requirements)
  const seen = new Set<string>()
  let costCents = 0
  let optionCostCents = 0

  for (const r of reqs) {
    for (const e of r.enrollments) {
      if (seen.has(e.course.id)) continue
      seen.add(e.course.id)
      const price = e.course.priceCents ?? 0
      if (e.state === 'option') optionCostCents += price
      else costCents += price
    }
  }

  const today = new Date().toISOString().slice(0, 10)
  const upcoming = reqs
    .flatMap((r) => r.enrollments)
    .filter((e) => e.course.startsOn && e.course.startsOn >= today && e.state !== 'option')
    .sort((a, b) => (a.course.startsOn! < b.course.startsOn! ? -1 : 1))[0]

  return {
    goalCount: plan.goals.length,
    peopleCount: plan.people.length,
    requirementCount: reqs.length,
    coveredCount: reqs.filter((r) => COVERED.includes(r.status)).length,
    openCount: reqs.filter((r) => r.status === 'none').length,
    costCents,
    optionCostCents,
    nextCourse: upcoming
      ? {
          title: upcoming.course.title,
          startsOn: upcoming.course.startsOn!,
          personName: upcoming.personName,
        }
      : null,
    clashes: findClashes(plan),
  }
}

/**
 * A goal is in trouble when a course it depends on starts after the goal is
 * due, or when the goal has a date but some requirement has nothing planned.
 */
function findClashes(plan: Plan): { goalId: string; goalTitle: string; reason: string }[] {
  const out: { goalId: string; goalTitle: string; reason: string }[] = []

  for (const g of plan.goals) {
    if (g.status === 'done') continue

    if (g.targetDate) {
      const late = g.requirements
        .flatMap((r) => r.enrollments)
        .filter((e) => e.course.startsOn && e.course.startsOn > g.targetDate!)
      if (late.length > 0) {
        const worst = late.sort((a, b) => (a.course.startsOn! > b.course.startsOn! ? -1 : 1))[0]
        out.push({
          goalId: g.id,
          goalTitle: g.title,
          reason: `${worst.course.title} start pas na de streefdatum.`,
        })
      }

      if (g.openCount > 0) {
        out.push({
          goalId: g.id,
          goalTitle: g.title,
          reason:
            g.openCount === 1
              ? 'Er is nog een eis zonder cursus.'
              : `Er zijn nog ${g.openCount} eisen zonder cursus.`,
        })
      }
    }

    const stuck = g.requirements
      .flatMap((r) => r.enrollments)
      .filter((e) => e.state === 'waitlist' || e.course.availability === 'full')
    if (stuck.length > 0) {
      out.push({
        goalId: g.id,
        goalTitle: g.title,
        reason: `${stuck[0].course.title} zit vol.`,
      })
    }
  }

  return out
}

/* ------------------------------------------------------------- timeline -- */

const MONTH_LABELS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']

/** Fractional months between two dates, using a 30.44-day month. */
function monthsBetween(from: Date, to: Date): number {
  const years = to.getUTCFullYear() - from.getUTCFullYear()
  const months = to.getUTCMonth() - from.getUTCMonth()
  const days = (to.getUTCDate() - from.getUTCDate()) / 30.44
  return years * 12 + months + days
}

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null
  const d = new Date(`${value.slice(0, 10)}T12:00:00Z`)
  return Number.isNaN(d.getTime()) ? null : d
}

/**
 * A course with only a fuzzy note like "2027-04" still deserves a spot, so a
 * `YYYY-MM` note is treated as the middle of that month.
 */
function fuzzyDate(startsOn: string | null, dateNote: string | null): Date | null {
  const exact = parseDate(startsOn)
  if (exact) return exact
  if (dateNote && /^\d{4}-\d{2}$/.test(dateNote)) return parseDate(`${dateNote}-15`)
  return null
}

function enrollmentKind(state: EnrollmentState, availability: Availability): TimelineKind {
  if (state === 'waitlist' || availability === 'full' || availability === 'waitlist') return 'full'
  if (state === 'option') return 'option'
  if (state === 'done' || state === 'booked') return 'confirmed'
  return 'planned'
}

export function buildTimeline(plan: Plan, now = new Date()): TimelineData {
  const dated: Date[] = []
  for (const g of plan.goals) {
    const d = parseDate(g.targetDate)
    if (d) dated.push(d)
    for (const r of g.requirements) {
      for (const e of r.enrollments) {
        const cd = fuzzyDate(e.course.startsOn, e.course.dateNote)
        if (cd) dated.push(cd)
      }
    }
  }

  // Start the rail one month before the earliest thing on it, and never later
  // than this month, so "NU" is always visible.
  const earliest = dated.length
    ? new Date(Math.min(...dated.map((d) => d.getTime())))
    : new Date(now)
  const originMs = Math.min(earliest.getTime(), now.getTime())
  const originDate = new Date(originMs)
  const origin = new Date(Date.UTC(originDate.getUTCFullYear(), originDate.getUTCMonth() - 1, 1, 12))

  const latest = dated.length ? new Date(Math.max(...dated.map((d) => d.getTime()))) : new Date(now)
  const span = Math.max(12, Math.ceil(monthsBetween(origin, latest)) + 3)

  const items: TimelineItem[] = []

  for (const g of plan.goals) {
    const goalDate = parseDate(g.targetDate)

    for (const r of g.requirements) {
      if (r.enrollments.length > 0) {
        for (const e of r.enrollments) {
          const d = fuzzyDate(e.course.startsOn, e.course.dateNote)
          // Undated courses park just before the goal they serve, so the shape
          // of the plan still reads even when the provider publishes nothing.
          const month = d
            ? monthsBetween(origin, d)
            : goalDate
              ? Math.max(0, monthsBetween(origin, goalDate) - 4)
              : span * 0.75

          items.push({
            id: e.id,
            goalId: g.id,
            title: e.course.title,
            month,
            duration: Math.max(0.4, (e.course.durationDays ?? 1) / 21),
            personName: e.personName,
            personColor: e.personColor,
            dateLabel: e.course.startsOn
              ? formatDay(e.course.startsOn)
              : (e.course.dateNote ?? 'datum onbekend'),
            priceLabel:
              e.course.priceCents != null
                ? `€ ${(e.course.priceCents / 100).toLocaleString('nl-NL')}`
                : (e.course.priceNote ?? 'onbekend'),
            kind: enrollmentKind(e.state, e.course.availability),
          })
        }
      }

      // A hole in the plan is a thing you should see, so it gets an orb too, and
      // one per person, because two people can be at different points on the
      // same skill.
      const open = r.assignees.filter(
        (a) => a.status === 'none' && !r.enrollments.some((e) => e.personId === a.personId),
      )
      for (const [i, a] of open.entries()) {
        items.push({
          // Colons, because a uuid is full of hyphens and this has to split back.
          id: `gap:${r.id}:${a.personId ?? 'niemand'}`,
          goalId: g.id,
          title: a.personName ? `${r.title} (${a.personName})` : r.title,
          month: goalDate
            ? Math.max(0, monthsBetween(origin, goalDate) - 2 + i * 0.5)
            : span * 0.6 + i * 0.5,
          duration: 0.9,
          personName: a.personName,
          personColor: a.personColor,
          dateLabel: 'niets gepland',
          priceLabel: 'onbekend',
          kind: 'missing',
        })
      }
    }
  }

  const ticks: { month: number; label: string }[] = []
  const step = span > 30 ? 6 : span > 16 ? 3 : 2
  for (let m = 0; m <= span; m += step) {
    const d = new Date(Date.UTC(origin.getUTCFullYear(), origin.getUTCMonth() + m, 1))
    ticks.push({
      month: m,
      label: `${MONTH_LABELS[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`.toUpperCase(),
    })
  }

  return {
    goals: plan.goals.map((g) => {
      const d = parseDate(g.targetDate)
      return {
        id: g.id,
        title: g.title,
        month: d ? monthsBetween(origin, d) : null,
        dateLabel: g.targetDate ? formatMonth(g.targetDate) : 'geen datum',
        color: goalColor(g),
      }
    }),
    items,
    nowMonth: monthsBetween(origin, now),
    ticks,
    span,
  }
}

function goalColor(g: PlanGoal): string {
  if (g.status === 'idea') return '#9aa3a8'
  if (g.isPrimary) return '#e0a458'
  return '#6ba3a0'
}

function formatDay(iso: string): string {
  const d = parseDate(iso)
  if (!d) return iso
  return `${d.getUTCDate()} ${MONTH_LABELS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

function formatMonth(iso: string): string {
  const d = parseDate(iso)
  if (!d) return iso
  return `${MONTH_LABELS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

/* ------------------------------------------------------------- monitors -- */

export type MonitorRow = {
  id: string
  courseId: string
  courseTitle: string
  url: string
  prettyUrl: string
  status: MonitorState
  enabled: boolean
  intervalMinutes: number
  lastCheckedAt: Date | null
  nextCheckAt: Date
  lastError: string | null
  failureCount: number
  priceCents: number | null
  priceNote: string | null
  startsOn: string | null
  dateNote: string | null
  availability: Availability
}

export async function getMonitors(householdId: string): Promise<MonitorRow[]> {
  const rows = await db
    .select({ monitor: monitors, course: courses })
    .from(monitors)
    .innerJoin(courses, eq(courses.id, monitors.courseId))
    .where(eq(monitors.householdId, householdId))
    .orderBy(asc(courses.title))

  return rows.map(({ monitor, course }) => ({
    id: monitor.id,
    courseId: course.id,
    courseTitle: course.title,
    url: monitor.url,
    prettyUrl: prettyUrl(monitor.url),
    status: monitor.status,
    enabled: monitor.enabled,
    intervalMinutes: monitor.intervalMinutes,
    lastCheckedAt: monitor.lastCheckedAt,
    nextCheckAt: monitor.nextCheckAt,
    lastError: monitor.lastError,
    failureCount: monitor.failureCount,
    priceCents: course.priceCents,
    priceNote: course.priceNote,
    startsOn: course.startsOn,
    dateNote: course.dateNote,
    availability: course.availability,
  }))
}

export { prettyUrl }

export type AlertRow = {
  id: string
  severity: 'info' | 'attention' | 'alert'
  kind: string
  title: string
  body: string | null
  /** How the app knows this, so the claim can be checked instead of believed. */
  evidence: AlertEvidence | null
  createdAt: Date
  readAt: Date | null
  courseId: string | null
  courseTitle: string | null
  courseUrl: string | null
}

export async function getAlerts(householdId: string, limit = 30): Promise<AlertRow[]> {
  const rows = await db
    .select({
      alert: alerts,
      courseTitle: courses.title,
      courseUrl: courses.url,
    })
    .from(alerts)
    .leftJoin(courses, eq(courses.id, alerts.courseId))
    .where(eq(alerts.householdId, householdId))
    .orderBy(desc(alerts.createdAt))
    .limit(limit)

  return rows.map(({ alert, courseTitle, courseUrl }) => ({
    id: alert.id,
    severity: alert.severity,
    kind: alert.kind,
    title: alert.title,
    body: alert.body,
    evidence: alert.evidence ?? null,
    createdAt: alert.createdAt,
    readAt: alert.readAt,
    courseId: alert.courseId,
    courseTitle,
    courseUrl,
  }))
}

export type SourceStats = {
  watched: number
  openAlerts: number
  lastRunAt: Date | null
  uncoveredRequirements: number
}

export async function getSourceStats(householdId: string): Promise<SourceStats> {
  const [[counts], [lastRun], [open]] = await Promise.all([
    db
      .select({ watched: raw<number>`count(*)::int` })
      .from(monitors)
      .where(eq(monitors.householdId, householdId)),
    db
      .select({ at: raw<Date | null>`max(${monitors.lastCheckedAt})` })
      .from(monitors)
      .where(eq(monitors.householdId, householdId)),
    db
      .select({ n: raw<number>`count(*)::int` })
      .from(alerts)
      .where(raw`${alerts.householdId} = ${householdId} and ${alerts.readAt} is null`),
  ])

  // One count per requirement, however many people are still stuck on it.
  const [uncovered] = await db
    .select({ n: raw<number>`count(distinct ${requirements.id})::int` })
    .from(requirements)
    .innerJoin(goals, eq(goals.id, requirements.goalId))
    .innerJoin(
      requirementAssignments,
      eq(requirementAssignments.requirementId, requirements.id),
    )
    .where(
      raw`${goals.householdId} = ${householdId} and ${requirementAssignments.status} = 'none'`,
    )

  return {
    watched: counts?.watched ?? 0,
    openAlerts: open?.n ?? 0,
    lastRunAt: lastRun?.at ?? null,
    uncoveredRequirements: uncovered?.n ?? 0,
  }
}

/* -------------------------------------------------------------- members -- */

export type Member = {
  personId: string
  name: string
  color: string
  email: string | null
  isOwner: boolean
  hasLogin: boolean
}

export async function getMembers(householdId: string): Promise<Member[]> {
  const rows = await db
    .select({ person: people, user: users })
    .from(people)
    .leftJoin(users, eq(users.id, people.userId))
    .where(eq(people.householdId, householdId))
    .orderBy(asc(people.sort), asc(people.createdAt))

  return rows.map(({ person, user }) => ({
    personId: person.id,
    name: person.name,
    color: person.color,
    email: user?.email ?? null,
    isOwner: user?.isOwner ?? false,
    hasLogin: !!user,
  }))
}
