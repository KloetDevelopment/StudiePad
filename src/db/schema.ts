import { relations, sql } from 'drizzle-orm'
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'

/* ---------------------------------------------------------------- enums -- */

export const goalStatus = pgEnum('goal_status', ['idea', 'later', 'active', 'done'])

export const requirementStatus = pgEnum('requirement_status', [
  'none', // niets gepland
  'risk', // er ligt iets, maar het wankelt
  'option', // kandidaat, nog geen besluit
  'planned', // cursus geboekt of gekozen
  'self', // zelf doen, geen cursus nodig
  'covered', // afgerond
])

export const enrollmentState = pgEnum('enrollment_state', [
  'option',
  'planned',
  'booked',
  'waitlist',
  'done',
])

export const availability = pgEnum('availability', [
  'unknown',
  'open',
  'limited',
  'full',
  'waitlist',
  'unpublished',
])

export const courseSource = pgEnum('course_source', ['manual', 'ai', 'monitor'])

export const monitorStatus = pgEnum('monitor_status', [
  'ok',
  'attention',
  'alert',
  'waiting',
  'error',
])

export const alertSeverity = pgEnum('alert_severity', ['info', 'attention', 'alert'])

export const aiRunKind = pgEnum('ai_run_kind', [
  'course_search',
  'goal_strategy',
  'requirement_breakdown',
  'page_extract',
])

export const aiRunStatus = pgEnum('ai_run_status', ['running', 'ok', 'error'])

/* ----------------------------------------------------------- households -- */

export const households = pgTable('households', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    name: text('name').notNull(),
    isOwner: boolean('is_owner').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  },
  (t) => [uniqueIndex('users_email_key').on(sql`lower(${t.email})`)],
)

export const sessions = pgTable(
  'sessions',
  {
    // Stores a SHA-256 of the cookie value, never the value itself.
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    userAgent: text('user_agent'),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
)

export const invites = pgTable(
  'invites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    tokenHash: text('token_hash').notNull(),
    invitedByUserId: uuid('invited_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    // When set, accepting the invite claims this person row instead of creating one.
    personId: uuid('person_id'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('invites_token_key').on(t.tokenHash),
    index('invites_household_idx').on(t.householdId),
  ],
)

/** Somebody who follows courses. Has a login only once the invite is accepted. */
export const people = pgTable(
  'people',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    color: text('color').notNull().default('#e0a458'),
    sort: integer('sort').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('people_household_idx').on(t.householdId)],
)

/* ---------------------------------------------------------------- plan --- */

export const goals = pgTable(
  'goals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    note: text('note'),
    targetDate: date('target_date'),
    status: goalStatus('status').notNull().default('active'),
    isPrimary: boolean('is_primary').notNull().default(false),
    sort: integer('sort').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('goals_household_idx').on(t.householdId, t.sort)],
)

export const requirements = pgTable(
  'requirements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    goalId: uuid('goal_id')
      .notNull()
      .references(() => goals.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description'),
    sort: integer('sort').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('requirements_goal_idx').on(t.goalId, t.sort)],
)

/**
 * How far one person is with one requirement. Two people who both need the same
 * skill each track it separately, so "gedekt" never hides someone who still has
 * to learn it.
 *
 * A row with person_id NULL is the requirement's own state while nobody is
 * assigned to it yet.
 */
export const requirementAssignments = pgTable(
  'requirement_assignments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requirementId: uuid('requirement_id')
      .notNull()
      .references(() => requirements.id, { onDelete: 'cascade' }),
    personId: uuid('person_id').references(() => people.id, { onDelete: 'cascade' }),
    status: requirementStatus('status').notNull().default('none'),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('assignments_requirement_idx').on(t.requirementId),
    uniqueIndex('assignments_person_key')
      .on(t.requirementId, t.personId)
      .where(sql`${t.personId} is not null`),
    uniqueIndex('assignments_unassigned_key')
      .on(t.requirementId)
      .where(sql`${t.personId} is null`),
  ],
)

export const courses = pgTable(
  'courses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    provider: text('provider'),
    url: text('url'),
    location: text('location'),
    priceCents: integer('price_cents'),
    /** Shown when there is no number, e.g. "op aanvraag". */
    priceNote: text('price_note'),
    startsOn: date('starts_on'),
    /** Shown when the date is fuzzy, e.g. "2027-01" or "datum onbekend". */
    dateNote: text('date_note'),
    durationDays: integer('duration_days'),
    availability: availability('availability').notNull().default('unknown'),
    source: courseSource('source').notNull().default('manual'),
    summary: text('summary'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('courses_household_idx').on(t.householdId)],
)

/** A course booked against one requirement, for one person. */
export const enrollments = pgTable(
  'enrollments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requirementId: uuid('requirement_id')
      .notNull()
      .references(() => requirements.id, { onDelete: 'cascade' }),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    personId: uuid('person_id').references(() => people.id, { onDelete: 'set null' }),
    state: enrollmentState('state').notNull().default('planned'),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('enrollments_requirement_idx').on(t.requirementId),
    index('enrollments_course_idx').on(t.courseId),
  ],
)

/* ------------------------------------------------------------ monitoring -- */

export const monitors = pgTable(
  'monitors',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    intervalMinutes: integer('interval_minutes').notNull().default(360),
    enabled: boolean('enabled').notNull().default(true),
    status: monitorStatus('status').notNull().default('waiting'),
    lastCheckedAt: timestamp('last_checked_at', { withTimezone: true }),
    nextCheckAt: timestamp('next_check_at', { withTimezone: true }).notNull().defaultNow(),
    failureCount: integer('failure_count').notNull().default(0),
    lastError: text('last_error'),
    /** SHA-256 of the last extracted payload, so an unchanged page is cheap. */
    contentHash: text('content_hash'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('monitors_course_key').on(t.courseId),
    index('monitors_due_idx').on(t.enabled, t.nextCheckAt),
  ],
)

export const monitorSnapshots = pgTable(
  'monitor_snapshots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    monitorId: uuid('monitor_id')
      .notNull()
      .references(() => monitors.id, { onDelete: 'cascade' }),
    checkedAt: timestamp('checked_at', { withTimezone: true }).notNull().defaultNow(),
    httpStatus: integer('http_status'),
    /** How the fields below were read: 'ai' or 'heuristiek'. */
    method: text('method'),
    priceCents: integer('price_cents'),
    priceNote: text('price_note'),
    startsOn: date('starts_on'),
    dateNote: text('date_note'),
    availability: availability('availability').notNull().default('unknown'),
    seatsLeft: integer('seats_left'),
    contentHash: text('content_hash'),
    raw: jsonb('raw'),
  },
  (t) => [index('snapshots_monitor_idx').on(t.monitorId, t.checkedAt)],
)

export const alerts = pgTable(
  'alerts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    courseId: uuid('course_id').references(() => courses.id, { onDelete: 'cascade' }),
    monitorId: uuid('monitor_id').references(() => monitors.id, { onDelete: 'cascade' }),
    severity: alertSeverity('severity').notNull().default('info'),
    /** Machine-readable reason: price_changed, seats_low, sold_out, date_found, ... */
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    body: text('body'),
    /**
     * Why the app believes this. Holds the URL it read, how it read it, the
     * before and after values, the HTTP status and a short page fragment, so a
     * claim can be checked instead of taken on faith.
     */
    evidence: jsonb('evidence').$type<AlertEvidence | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    readAt: timestamp('read_at', { withTimezone: true }),
    emailedAt: timestamp('emailed_at', { withTimezone: true }),
  },
  (t) => [index('alerts_household_idx').on(t.householdId, t.createdAt)],
)

export type AlertEvidence = {
  /** The page the claim came from. */
  url?: string | null
  /** 'ai' or 'heuristiek', so a bad read can be traced to the reader. */
  method?: string | null
  httpStatus?: number | null
  checkedAt?: string | null
  /** Field by field, what it was and what it became. */
  changes?: { field: string; before: string | null; after: string | null }[]
  /** The piece of the page the value was taken from. */
  snippet?: string | null
  /** Set when the check itself failed. */
  error?: string | null
  failureCount?: number | null
}

/* -------------------------------------------------------------------- ai -- */

export const aiRuns = pgTable(
  'ai_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    goalId: uuid('goal_id').references(() => goals.id, { onDelete: 'cascade' }),
    requirementId: uuid('requirement_id').references(() => requirements.id, {
      onDelete: 'cascade',
    }),
    kind: aiRunKind('kind').notNull(),
    status: aiRunStatus('status').notNull().default('running'),
    model: text('model'),
    prompt: text('prompt'),
    result: jsonb('result'),
    error: text('error'),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    durationMs: integer('duration_ms'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('ai_runs_household_idx').on(t.householdId, t.createdAt)],
)

/* -------------------------------------------------------------- relations -- */

export const householdsRelations = relations(households, ({ many }) => ({
  users: many(users),
  people: many(people),
  goals: many(goals),
  courses: many(courses),
  alerts: many(alerts),
  monitors: many(monitors),
}))

export const usersRelations = relations(users, ({ one, many }) => ({
  household: one(households, { fields: [users.householdId], references: [households.id] }),
  sessions: many(sessions),
}))

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, { fields: [sessions.userId], references: [users.id] }),
}))

export const peopleRelations = relations(people, ({ one, many }) => ({
  household: one(households, { fields: [people.householdId], references: [households.id] }),
  user: one(users, { fields: [people.userId], references: [users.id] }),
  enrollments: many(enrollments),
  assignments: many(requirementAssignments),
}))

export const goalsRelations = relations(goals, ({ one, many }) => ({
  household: one(households, { fields: [goals.householdId], references: [households.id] }),
  requirements: many(requirements),
}))

export const requirementsRelations = relations(requirements, ({ one, many }) => ({
  goal: one(goals, { fields: [requirements.goalId], references: [goals.id] }),
  enrollments: many(enrollments),
  assignments: many(requirementAssignments),
}))

export const requirementAssignmentsRelations = relations(requirementAssignments, ({ one }) => ({
  requirement: one(requirements, {
    fields: [requirementAssignments.requirementId],
    references: [requirements.id],
  }),
  person: one(people, { fields: [requirementAssignments.personId], references: [people.id] }),
}))

export const coursesRelations = relations(courses, ({ one, many }) => ({
  household: one(households, { fields: [courses.householdId], references: [households.id] }),
  enrollments: many(enrollments),
  monitor: one(monitors),
}))

export const enrollmentsRelations = relations(enrollments, ({ one }) => ({
  requirement: one(requirements, {
    fields: [enrollments.requirementId],
    references: [requirements.id],
  }),
  course: one(courses, { fields: [enrollments.courseId], references: [courses.id] }),
  person: one(people, { fields: [enrollments.personId], references: [people.id] }),
}))

export const monitorsRelations = relations(monitors, ({ one, many }) => ({
  course: one(courses, { fields: [monitors.courseId], references: [courses.id] }),
  snapshots: many(monitorSnapshots),
}))

export const monitorSnapshotsRelations = relations(monitorSnapshots, ({ one }) => ({
  monitor: one(monitors, { fields: [monitorSnapshots.monitorId], references: [monitors.id] }),
}))

export const alertsRelations = relations(alerts, ({ one }) => ({
  course: one(courses, { fields: [alerts.courseId], references: [courses.id] }),
  monitor: one(monitors, { fields: [alerts.monitorId], references: [monitors.id] }),
}))

/* ------------------------------------------------------------------ types -- */

export type Household = typeof households.$inferSelect
export type User = typeof users.$inferSelect
export type Session = typeof sessions.$inferSelect
export type Invite = typeof invites.$inferSelect
export type Person = typeof people.$inferSelect
export type Goal = typeof goals.$inferSelect
export type Requirement = typeof requirements.$inferSelect
export type RequirementAssignment = typeof requirementAssignments.$inferSelect
export type Course = typeof courses.$inferSelect
export type Enrollment = typeof enrollments.$inferSelect
export type Monitor = typeof monitors.$inferSelect
export type MonitorSnapshot = typeof monitorSnapshots.$inferSelect
export type Alert = typeof alerts.$inferSelect
export type AiRun = typeof aiRuns.$inferSelect

export type GoalStatus = (typeof goalStatus.enumValues)[number]
export type RequirementStatus = (typeof requirementStatus.enumValues)[number]
export type EnrollmentState = (typeof enrollmentState.enumValues)[number]
export type Availability = (typeof availability.enumValues)[number]
export type MonitorState = (typeof monitorStatus.enumValues)[number]
export type AlertSeverity = (typeof alertSeverity.enumValues)[number]
