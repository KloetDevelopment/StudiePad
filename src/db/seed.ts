/**
 * Vult de database met het demo-huishouden 'Bouwplan'.
 *
 *   npm run db:seed
 *   npm run db:seed -- --force
 *
 * De seed is idempotent: bestaat het huishouden al, dan stopt hij zonder iets te
 * wijzigen. Met --force wordt het huishouden eerst verwijderd (de foreign keys
 * ruimen de rest op) en daarna opnieuw opgebouwd, alles binnen een transactie.
 *
 * De wachtwoord-hash wordt hier lokaal berekend en niet uit src/lib/auth.ts
 * geimporteerd: dat bestand begint met `import 'server-only'` en dat werkt niet
 * onder tsx. Het formaat is identiek, dus de app kan de hash gewoon verifieren.
 */

import { createHash, randomBytes, scrypt as scryptCb } from 'node:crypto'
import { promisify } from 'node:util'

import { eq, sql as raw } from 'drizzle-orm'

import { db, sql as client } from './index'
import {
  alerts,
  courses,
  enrollments,
  goals,
  households,
  monitorSnapshots,
  monitors,
  people,
  requirements,
  users,
  type Availability,
  type EnrollmentState,
  type GoalStatus,
  type MonitorState,
  type RequirementStatus,
} from './schema'

/* ------------------------------------------------------------ instellingen -- */

const HOUSEHOLD_NAME = 'Bouwplan'
const DEFAULT_PASSWORD = 'studiepad'

const seedEmail = (process.env.SEED_EMAIL ?? 'ron@kloet-development.nl').trim().toLowerCase()
const seedPassword = process.env.SEED_PASSWORD ?? DEFAULT_PASSWORD
const seedName = (process.env.SEED_NAME ?? 'Ron').trim()
const force = process.argv.slice(2).includes('--force')

/* --------------------------------------------------------------- hashing -- */

const scrypt = promisify(scryptCb) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>

const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await scrypt(password.normalize('NFKC'), salt, 64, SCRYPT)
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`
}

/* ------------------------------------------------------------------ tijd -- */

const now = new Date()
const MINUTE = 60_000

function minutesAgo(minutes: number): Date {
  return new Date(now.getTime() - minutes * MINUTE)
}

function plusMinutes(from: Date, minutes: number): Date {
  return new Date(from.getTime() + minutes * MINUTE)
}

/* ------------------------------------------------------------- brondata --- */

type PersonKey = 'owner' | 'partner'

type RequirementSeed = {
  title: string
  description: string
  status: RequirementStatus
}

type GoalSeed = {
  title: string
  note: string
  targetDate: string | null
  status: GoalStatus
  isPrimary: boolean
  requirements: RequirementSeed[]
}

type CourseSeed = {
  key: string
  title: string
  url: string
  priceCents: number | null
  priceNote: string | null
  startsOn: string | null
  dateNote: string | null
  durationDays: number
  availability: Availability
  seatsLeft: number | null
}

type EnrollmentSeed = {
  requirement: string
  course: string
  person: PersonKey
  state: EnrollmentState
}

type MonitorSeed = {
  course: string
  status: MonitorState
}

type AlertSeed = {
  severity: 'info' | 'attention' | 'alert'
  kind: string
  title: string
  body: string
  course: string
  createdAt: Date
}

const goalSeeds: GoalSeed[] = [
  {
    title: 'Tuinmuur en bergingsvloer',
    note: 'Eerste echte metselklus. De fundering kunnen we al uitzetten, maar het metselwerk hangt nog aan een cursus die vol zit.',
    targetDate: '2027-06-01',
    status: 'active',
    isPrimary: false,
    requirements: [
      {
        title: 'Fundering uitzetten en storten',
        description: 'Bouwraam, peilmaat en een vlakke vloer van 12 m2.',
        status: 'planned',
      },
      {
        title: 'Recht en waterpas metselen',
        description: 'Halfsteens verband, 1,2 m hoog, met een strek boven de doorgang.',
        status: 'risk',
      },
      {
        title: 'Afwatering en grondwerk',
        description: 'Drainage langs de muur en aansluiten op de put.',
        status: 'self',
      },
    ],
  },
  {
    title: 'Uitbouw achterzijde',
    note: 'De grote klus: fundering, wanden, kozijnen en een plat dak. Voor isolatie en elektra staat nog geen cursus gepland.',
    targetDate: '2028-04-01',
    status: 'active',
    isPrimary: true,
    requirements: [
      {
        title: 'Houtskeletwanden zetten',
        description: 'Stijl- en regelwerk, schoren en beplating voor 18 m2 wand.',
        status: 'covered',
      },
      {
        title: 'Overspanning en balklaag',
        description: 'Veranda-achtige constructie met een overspanning van 4,2 m.',
        status: 'planned',
      },
      {
        title: 'Spouwmuur met kozijnsparing',
        description: 'Buitenblad metselen rond een kozijn van 2,4 m breed.',
        status: 'planned',
      },
      {
        title: 'Plat dak waterdicht maken',
        description: 'Afschot, dakbeschot en bitumen inclusief opstanden.',
        status: 'planned',
      },
      {
        title: 'Kozijnen maken en sluitbaar afhangen',
        description: 'Twee draaikiepramen en een buitendeur, zelf gemaakt.',
        status: 'option',
      },
      {
        title: 'Isolatie en elektra aanleggen',
        description: 'Rc 4,5 in wand en dak, plus vier groepen naar de meterkast.',
        status: 'none',
      },
    ],
  },
  {
    title: 'Inbouwkasten woonkamer',
    note: 'Na de uitbouw: kasten op maat rond de nieuwe pui. Het spuitwerk moeten we nog uitzoeken.',
    targetDate: '2028-11-01',
    status: 'later',
    isPrimary: false,
    requirements: [
      {
        title: 'Kastenwand op maat maken',
        description: 'Plaatmateriaal zagen, verstek en scharnieren stellen.',
        status: 'planned',
      },
      {
        title: 'Fabrieksmatig spuitwerk',
        description: 'Egaal spuiten in twee lagen, zonder loopneuzen.',
        status: 'none',
      },
    ],
  },
  {
    title: 'Zolder met dakkapel',
    note: 'Nog een idee. Zodra er een streefdatum staat, gaat de bewaking hier ook op zoek.',
    targetDate: null,
    status: 'idea',
    isPrimary: false,
    requirements: [
      {
        title: 'Dakkapel plaatsen',
        description: 'Sparing zagen, prefab plaatsen en waterdicht aansluiten.',
        status: 'option',
      },
      {
        title: 'Dak isoleren en dampdicht afwerken',
        description: 'Rc 6,0 tussen de sporen, folie en beplating.',
        status: 'none',
      },
    ],
  },
]

const PROVIDER = 'Zelfbouwcursussen'
const LOCATION = 'Helmond'

const courseSeeds: CourseSeed[] = [
  {
    key: 'fundering',
    title: 'Bouwraam, Fundering en Beganegrondvloer',
    url: 'https://zelfbouwcursussen.nl/cursus-fundering-uitzetten/',
    priceCents: 14000,
    priceNote: null,
    startsOn: '2026-11-14',
    dateNote: null,
    durationDays: 1,
    availability: 'open',
    seatsLeft: null,
  },
  {
    key: 'metselen',
    title: 'Basiscursus Metselen',
    url: 'https://zelfbouwcursussen.nl/cursus-metselen/',
    priceCents: 39500,
    priceNote: null,
    startsOn: null,
    dateNote: 'datum onbekend',
    durationDays: 3,
    availability: 'waitlist',
    seatsLeft: 0,
  },
  {
    key: 'houtskeletbouw',
    title: 'Basiscursus Houtskeletbouw en Timmeren',
    url: 'https://zelfbouwcursussen.nl/cursus-houtskeletbouw/',
    priceCents: 39500,
    priceNote: null,
    startsOn: '2026-09-12',
    dateNote: null,
    durationDays: 3,
    availability: 'open',
    seatsLeft: null,
  },
  {
    key: 'bouwenMetHout',
    title: 'Vervolgcursus Bouwen met Hout',
    url: 'https://zelfbouwcursussen.nl/cursus-bouwen-met-hout-overkapping-veranda/',
    priceCents: 42000,
    priceNote: null,
    startsOn: null,
    dateNote: '2027-01',
    durationDays: 3,
    availability: 'limited',
    seatsLeft: 2,
  },
  {
    key: 'spouwmuur',
    title: 'Vervolgcursus Metselen, Spouwmuur met Kozijn',
    url: 'https://zelfbouwcursussen.nl/vervolgcursus-metselen-spouwmuur-speciaal-metselwerk/',
    priceCents: null,
    priceNote: 'op aanvraag',
    startsOn: null,
    dateNote: 'datum onbekend',
    durationDays: 3,
    availability: 'unpublished',
    seatsLeft: null,
  },
  {
    key: 'platDak',
    title: 'Vervolgcursus Hellend Dak en Plat Dak',
    url: 'https://zelfbouwcursussen.nl/cursus-hellend-dak-plat-dak/',
    priceCents: 42000,
    priceNote: null,
    startsOn: null,
    dateNote: '2027-04',
    durationDays: 3,
    availability: 'open',
    seatsLeft: null,
  },
  {
    key: 'kozijnen',
    title: 'Vervolgcursus Kozijnen maken, Afhangen en Sluitbaar Maken',
    url: 'https://zelfbouwcursussen.nl/cursus-kozijnen-maken/',
    priceCents: 42000,
    priceNote: null,
    startsOn: null,
    dateNote: '2027-10',
    durationDays: 3,
    availability: 'unknown',
    seatsLeft: null,
  },
  {
    key: 'kasten',
    title: 'Basiscursus Kasten op Maat Maken',
    url: 'https://zelfbouwcursussen.nl/cursus-kasten-op-maat/',
    priceCents: 42000,
    priceNote: null,
    startsOn: null,
    dateNote: '2027-06',
    durationDays: 3,
    availability: 'open',
    seatsLeft: null,
  },
  {
    key: 'dakkapel',
    title: 'Vervolgcursus Dakkapel Bouwen',
    url: 'https://zelfbouwcursussen.nl/cursus-dakkapel-bouwen/',
    priceCents: 42000,
    priceNote: null,
    startsOn: null,
    dateNote: 'datum onbekend',
    durationDays: 3,
    availability: 'unknown',
    seatsLeft: null,
  },
]

const enrollmentSeeds: EnrollmentSeed[] = [
  {
    requirement: 'Fundering uitzetten en storten',
    course: 'fundering',
    person: 'owner',
    state: 'booked',
  },
  {
    requirement: 'Recht en waterpas metselen',
    course: 'metselen',
    person: 'partner',
    state: 'waitlist',
  },
  {
    requirement: 'Houtskeletwanden zetten',
    course: 'houtskeletbouw',
    person: 'owner',
    state: 'done',
  },
  {
    requirement: 'Overspanning en balklaag',
    course: 'bouwenMetHout',
    person: 'owner',
    state: 'planned',
  },
  {
    requirement: 'Spouwmuur met kozijnsparing',
    course: 'spouwmuur',
    person: 'partner',
    state: 'planned',
  },
  {
    requirement: 'Plat dak waterdicht maken',
    course: 'platDak',
    person: 'owner',
    state: 'planned',
  },
  {
    requirement: 'Kozijnen maken en sluitbaar afhangen',
    course: 'kozijnen',
    person: 'partner',
    state: 'option',
  },
  {
    requirement: 'Kastenwand op maat maken',
    course: 'kasten',
    person: 'partner',
    state: 'planned',
  },
  {
    requirement: 'Dakkapel plaatsen',
    course: 'dakkapel',
    person: 'owner',
    state: 'option',
  },
]

const monitorSeeds: MonitorSeed[] = [
  { course: 'fundering', status: 'ok' },
  { course: 'metselen', status: 'alert' },
  { course: 'houtskeletbouw', status: 'ok' },
  { course: 'bouwenMetHout', status: 'attention' },
  { course: 'spouwmuur', status: 'waiting' },
  { course: 'platDak', status: 'ok' },
]

const alertSeeds: AlertSeed[] = [
  {
    severity: 'alert',
    kind: 'sold_out',
    title: 'Metselen in december zit vol',
    body: 'Partner staat op de wachtlijst, positie 2.',
    course: 'metselen',
    createdAt: minutesAgo(3 * 60),
  },
  {
    severity: 'attention',
    kind: 'seats_low',
    title: 'Nog twee plekken voor Bouwen met Hout',
    body: 'De cursus in januari loopt vol.',
    course: 'bouwenMetHout',
    createdAt: minutesAgo(24 * 60),
  },
  {
    severity: 'info',
    kind: 'price_changed',
    title: 'Prijs gewijzigd voor Hellend Dak en Plat Dak',
    body: 'Van € 395 naar € 420.',
    course: 'platDak',
    createdAt: minutesAgo(7 * 24 * 60),
  },
]

/* ------------------------------------------------------------- helpers ---- */

function must(map: Map<string, string>, key: string, what: string): string {
  const id = map.get(key)
  if (!id) throw new Error(`Seed: ${what} "${key}" is niet gevonden.`)
  return id
}

function courseSeedByKey(key: string): CourseSeed {
  const seed = courseSeeds.find((course) => course.key === key)
  if (!seed) throw new Error(`Seed: cursus "${key}" staat niet in de brondata.`)
  return seed
}

/** Zelfde vorm als wat de bewaker later van een pagina afleidt. */
function contentHashOf(course: CourseSeed): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        url: course.url,
        priceCents: course.priceCents,
        priceNote: course.priceNote,
        startsOn: course.startsOn,
        dateNote: course.dateNote,
        availability: course.availability,
        seatsLeft: course.seatsLeft,
      }),
    )
    .digest('hex')
}

type Counts = {
  households: number
  users: number
  people: number
  goals: number
  requirements: number
  courses: number
  enrollments: number
  monitors: number
  snapshots: number
  alerts: number
}

/* ---------------------------------------------------------------- build --- */

async function build(existingHouseholdId: string | null): Promise<Counts> {
  const passwordHash = await hashPassword(seedPassword)

  return db.transaction(async (tx): Promise<Counts> => {
    if (existingHouseholdId) {
      await tx.delete(households).where(eq(households.id, existingHouseholdId))
    }

    const [household] = await tx
      .insert(households)
      .values({ name: HOUSEHOLD_NAME })
      .returning({ id: households.id })

    const [owner] = await tx
      .insert(users)
      .values({
        householdId: household.id,
        email: seedEmail,
        passwordHash,
        name: seedName,
        isOwner: true,
      })
      .returning({ id: users.id })

    // Alleen de eigenaar heeft een login. Partner is een persoon zonder account,
    // precies het geval dat de uitnodiging later invult.
    const [ronPerson, partnerPerson] = await tx
      .insert(people)
      .values([
        {
          householdId: household.id,
          userId: owner.id,
          name: seedName,
          color: '#e0a458',
          sort: 0,
        },
        {
          householdId: household.id,
          userId: null,
          name: 'Partner',
          color: '#6ba3a0',
          sort: 1,
        },
      ])
      .returning({ id: people.id })

    const personIds: Record<PersonKey, string> = {
      owner: ronPerson.id,
      partner: partnerPerson.id,
    }

    /* doelen */
    const insertedGoals = await tx
      .insert(goals)
      .values(
        goalSeeds.map((goal, index) => ({
          householdId: household.id,
          title: goal.title,
          note: goal.note,
          targetDate: goal.targetDate,
          status: goal.status,
          isPrimary: goal.isPrimary,
          sort: index,
        })),
      )
      .returning({ id: goals.id, title: goals.title })

    const goalIdByTitle = new Map(insertedGoals.map((goal) => [goal.title, goal.id]))

    /* vereisten */
    const requirementRows = goalSeeds.flatMap((goal) =>
      goal.requirements.map((requirement, index) => ({
        goalId: must(goalIdByTitle, goal.title, 'doel'),
        title: requirement.title,
        description: requirement.description,
        status: requirement.status,
        sort: index,
      })),
    )

    const insertedRequirements = await tx
      .insert(requirements)
      .values(requirementRows)
      .returning({ id: requirements.id, title: requirements.title })

    const requirementIdByTitle = new Map(
      insertedRequirements.map((requirement) => [requirement.title, requirement.id]),
    )

    /* cursussen */
    const insertedCourses = await tx
      .insert(courses)
      .values(
        courseSeeds.map((course) => ({
          householdId: household.id,
          title: course.title,
          provider: PROVIDER,
          url: course.url,
          location: LOCATION,
          priceCents: course.priceCents,
          priceNote: course.priceNote,
          startsOn: course.startsOn,
          dateNote: course.dateNote,
          durationDays: course.durationDays,
          availability: course.availability,
          source: 'manual' as const,
        })),
      )
      .returning({ id: courses.id, title: courses.title })

    const courseIdByTitle = new Map(insertedCourses.map((course) => [course.title, course.id]))
    const courseIdByKey = new Map(
      courseSeeds.map((course) => [course.key, must(courseIdByTitle, course.title, 'cursus')]),
    )

    /* inschrijvingen */
    const insertedEnrollments = await tx
      .insert(enrollments)
      .values(
        enrollmentSeeds.map((enrollment) => ({
          requirementId: must(requirementIdByTitle, enrollment.requirement, 'vereiste'),
          courseId: must(courseIdByKey, enrollment.course, 'cursus'),
          personId: personIds[enrollment.person],
          state: enrollment.state,
        })),
      )
      .returning({ id: enrollments.id })

    /* bewaking */
    const insertedMonitors = await tx
      .insert(monitors)
      .values(
        monitorSeeds.map((monitor, index) => {
          const course = courseSeedByKey(monitor.course)
          const lastCheckedAt = minutesAgo(120 + index * 30)
          return {
            householdId: household.id,
            courseId: must(courseIdByKey, monitor.course, 'cursus'),
            url: course.url,
            intervalMinutes: 360,
            enabled: true,
            status: monitor.status,
            lastCheckedAt,
            nextCheckAt: plusMinutes(lastCheckedAt, 360),
            failureCount: 0,
            contentHash: contentHashOf(course),
          }
        }),
      )
      .returning({ id: monitors.id, courseId: monitors.courseId, lastCheckedAt: monitors.lastCheckedAt })

    const monitorIdByCourseId = new Map(
      insertedMonitors.map((monitor) => [monitor.courseId, monitor.id]),
    )

    /* een meting per bewaking, zodat de historie niet leeg is */
    const insertedSnapshots = await tx
      .insert(monitorSnapshots)
      .values(
        insertedMonitors.map((monitor, index) => {
          const seed = monitorSeeds[index]
          const course = courseSeedByKey(seed.course)
          return {
            monitorId: monitor.id,
            checkedAt: monitor.lastCheckedAt ?? minutesAgo(120),
            httpStatus: 200,
            priceCents: course.priceCents,
            priceNote: course.priceNote,
            startsOn: course.startsOn,
            dateNote: course.dateNote,
            availability: course.availability,
            seatsLeft: course.seatsLeft,
            contentHash: contentHashOf(course),
            raw: {
              source: 'seed',
              title: course.title,
              provider: PROVIDER,
              location: LOCATION,
              url: course.url,
            },
          }
        }),
      )
      .returning({ id: monitorSnapshots.id })

    /* meldingen: ongelezen, maar al gemaild zodat de worker niets naloopt */
    const insertedAlerts = await tx
      .insert(alerts)
      .values(
        alertSeeds.map((alert) => {
          const courseId = must(courseIdByKey, alert.course, 'cursus')
          return {
            householdId: household.id,
            courseId,
            monitorId: monitorIdByCourseId.get(courseId) ?? null,
            severity: alert.severity,
            kind: alert.kind,
            title: alert.title,
            body: alert.body,
            createdAt: alert.createdAt,
            readAt: null,
            emailedAt: plusMinutes(alert.createdAt, 5),
          }
        }),
      )
      .returning({ id: alerts.id })

    return {
      households: 1,
      users: 1,
      people: 2,
      goals: insertedGoals.length,
      requirements: insertedRequirements.length,
      courses: insertedCourses.length,
      enrollments: insertedEnrollments.length,
      monitors: insertedMonitors.length,
      snapshots: insertedSnapshots.length,
      alerts: insertedAlerts.length,
    }
  })
}

/* ----------------------------------------------------------------- main --- */

function report(counts: Counts): void {
  const rows: [string, number][] = [
    ['huishoudens', counts.households],
    ['gebruikers', counts.users],
    ['personen', counts.people],
    ['doelen', counts.goals],
    ['vereisten', counts.requirements],
    ['cursussen', counts.courses],
    ['inschrijvingen', counts.enrollments],
    ['bewakingen', counts.monitors],
    ['metingen', counts.snapshots],
    ['meldingen', counts.alerts],
  ]

  console.log('')
  console.log(`Huishouden "${HOUSEHOLD_NAME}" is aangemaakt:`)
  for (const [label, count] of rows) {
    console.log(`  ${label.padEnd(16)}${String(count).padStart(3)}`)
  }
  console.log('')
  console.log('Inloggen kan met:')
  console.log(`  e-mail      ${seedEmail}`)
  console.log(`  wachtwoord  ${seedPassword}`)
  if (seedPassword === DEFAULT_PASSWORD) {
    console.log('')
    console.log('Dit is het standaardwachtwoord. Wijzig het na de eerste keer inloggen.')
  }
  console.log('')
}

async function main(): Promise<void> {
  const [existing] = await db
    .select({ id: households.id })
    .from(households)
    .where(eq(households.name, HOUSEHOLD_NAME))
    .limit(1)

  if (existing && !force) {
    console.log(`Huishouden "${HOUSEHOLD_NAME}" bestaat al, er is niets gewijzigd.`)
    console.log('Opnieuw opbouwen kan met: npm run db:seed -- --force')
    return
  }

  // Het e-mailadres is uniek over alle huishoudens heen. Zit het adres in een
  // ander huishouden, dan zou de insert halverwege klappen.
  const [clash] = await db
    .select({ id: users.id, householdId: users.householdId })
    .from(users)
    .where(raw`lower(${users.email}) = ${seedEmail}`)
    .limit(1)

  if (clash && clash.householdId !== existing?.id) {
    console.error(`Het adres ${seedEmail} hoort al bij een ander huishouden.`)
    console.error('Kies een ander adres via SEED_EMAIL of ruim die gebruiker eerst op.')
    process.exitCode = 1
    return
  }

  if (existing) {
    console.log(`Huishouden "${HOUSEHOLD_NAME}" wordt verwijderd en opnieuw opgebouwd.`)
  }

  const counts = await build(existing?.id ?? null)
  report(counts)
}

try {
  await main()
} catch (err) {
  console.error('Seeden is mislukt:', err)
  process.exitCode = 1
} finally {
  await client.end()
}
