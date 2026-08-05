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
  requirementAssignments,
  requirements,
  users,
  type AlertEvidence,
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

/**
 * Een eis heeft geen eigen status meer. Per persoon staat er een regel, en de
 * eis is pas gedekt als de zwakste regel dat is. `person: null` is de regel die
 * er staat zolang er niemand op de eis zit.
 */
type AssigneeSeed = {
  person: PersonKey | null
  status: RequirementStatus
  note?: string
}

type RequirementSeed = {
  title: string
  description: string
  assignees: AssigneeSeed[]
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
  /** Wanneer de laatste controle liep. De meldingen hangen aan dezelfde tijd. */
  checkedAt: Date
  /** Aantal mislukte controles op rij. Nul betekent: alles gaat goed. */
  failureCount?: number
  lastError?: string
}

type AlertSeed = {
  severity: 'info' | 'attention' | 'alert'
  kind: string
  title: string
  body: string
  course: string
  createdAt: Date
  /** Waar de melding vandaan komt, zodat de bewering na te lopen is. */
  evidence: AlertEvidence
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
        assignees: [{ person: 'owner', status: 'planned', note: 'Cursus is geboekt.' }],
      },
      {
        // Twee mensen op dezelfde eis, met een verschillende stand. Dit is het
        // geval waar de oude ene status van de eis overheen keek.
        title: 'Recht en waterpas metselen',
        description: 'Halfsteens verband, 1,2 m hoog, met een strek boven de doorgang.',
        assignees: [
          {
            person: 'partner',
            status: 'risk',
            note: 'Staat op de wachtlijst, er is nog geen datum.',
          },
          {
            person: 'owner',
            status: 'none',
            note: 'Metselt mee aan de muur, maar heeft zelf nog geen cursus.',
          },
        ],
      },
      {
        title: 'Afwatering en grondwerk',
        description: 'Drainage langs de muur en aansluiten op de put.',
        assignees: [
          { person: 'owner', status: 'self', note: 'Zelf doen, hier is geen cursus voor nodig.' },
        ],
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
        // De een is klaar, de ander niet. De eis staat dus op risico, niet op
        // gedekt.
        title: 'Houtskeletwanden zetten',
        description: 'Stijl- en regelwerk, schoren en beplating voor 18 m2 wand.',
        assignees: [
          { person: 'owner', status: 'covered', note: 'Cursus houtskeletbouw afgerond.' },
          {
            person: 'partner',
            status: 'risk',
            note: 'Leert het tijdens de klus, geen eigen cursus.',
          },
        ],
      },
      {
        title: 'Overspanning en balklaag',
        description: 'Veranda-achtige constructie met een overspanning van 4,2 m.',
        assignees: [{ person: 'owner', status: 'planned' }],
      },
      {
        title: 'Spouwmuur met kozijnsparing',
        description: 'Buitenblad metselen rond een kozijn van 2,4 m breed.',
        assignees: [
          { person: 'partner', status: 'planned', note: 'De datum van de cursus is nog niet bekend.' },
        ],
      },
      {
        title: 'Plat dak waterdicht maken',
        description: 'Afschot, dakbeschot en bitumen inclusief opstanden.',
        assignees: [{ person: 'owner', status: 'planned' }],
      },
      {
        title: 'Kozijnen maken en sluitbaar afhangen',
        description: 'Twee draaikiepramen en een buitendeur, zelf gemaakt.',
        assignees: [
          { person: 'partner', status: 'option', note: 'Nog geen besluit, kozijnen kopen kan ook.' },
        ],
      },
      {
        title: 'Isolatie en elektra aanleggen',
        description: 'Rc 4,5 in wand en dak, plus vier groepen naar de meterkast.',
        assignees: [
          { person: null, status: 'none', note: 'Er zit nog niemand op, en er is nog geen cursus gevonden.' },
        ],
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
        assignees: [{ person: 'partner', status: 'planned' }],
      },
      {
        title: 'Fabrieksmatig spuitwerk',
        description: 'Egaal spuiten in twee lagen, zonder loopneuzen.',
        assignees: [{ person: null, status: 'none' }],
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
        // Derde eis met twee verschillende standen: een optie tegenover niets.
        title: 'Dakkapel plaatsen',
        description: 'Sparing zagen, prefab plaatsen en waterdicht aansluiten.',
        assignees: [
          { person: 'owner', status: 'option', note: 'Cursus staat als optie, datum onbekend.' },
          { person: 'partner', status: 'none', note: 'Helpt mee met plaatsen, nog niets geregeld.' },
        ],
      },
      {
        title: 'Dak isoleren en dampdicht afwerken',
        description: 'Rc 6,0 tussen de sporen, folie en beplating.',
        assignees: [{ person: null, status: 'none' }],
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

const INTERVAL_MINUTES = 360
/** Gelijk aan MAX_BACKOFF_MINUTES in de worker. */
const MAX_BACKOFF_MINUTES = 24 * 60

/**
 * De drie controles die iets opleverden. De melding krijgt hetzelfde tijdstip
 * als de controle, zodat het bewijs bij de melding klopt.
 */
const WAITLIST_CHECK_AT = minutesAgo(3 * 60)
const FAILED_CHECK_AT = minutesAgo(330)
const PRICE_CHECK_AT = minutesAgo(7 * 24 * 60)

/**
 * Letterlijk de tekst die fetchPage bij een 404 teruggeeft. De worker schrijft
 * die op twee plaatsen weg, dus hier staat in de bewaking en in de melding
 * precies hetzelfde.
 */
const FAILED_CHECK_ERROR = 'de pagina gaf status 404'

const monitorSeeds: MonitorSeed[] = [
  { course: 'fundering', status: 'ok', checkedAt: minutesAgo(120) },
  { course: 'metselen', status: 'alert', checkedAt: WAITLIST_CHECK_AT },
  { course: 'houtskeletbouw', status: 'ok', checkedAt: minutesAgo(210) },
  { course: 'bouwenMetHout', status: 'attention', checkedAt: minutesAgo(240) },
  { course: 'spouwmuur', status: 'waiting', checkedAt: minutesAgo(270) },
  { course: 'platDak', status: 'ok', checkedAt: minutesAgo(300) },
  {
    course: 'kasten',
    status: 'error',
    checkedAt: FAILED_CHECK_AT,
    failureCount: 3,
    lastError: FAILED_CHECK_ERROR,
  },
]

/**
 * Alleen dingen die een bewaker echt van een pagina kan aflezen: een prijs die
 * verandert, een inschrijfknop die verdwijnt, en een controle die faalt.
 */
const alertSeeds: AlertSeed[] = [
  {
    severity: 'alert',
    kind: 'sold_out',
    title: 'Metselen zit vol, inschrijven kan niet meer',
    body: 'De inschrijfknop is weg. Op de pagina staat nu een wachtlijstformulier.',
    course: 'metselen',
    createdAt: WAITLIST_CHECK_AT,
    evidence: {
      url: courseSeedByKey('metselen').url,
      method: 'heuristiek',
      httpStatus: 200,
      checkedAt: WAITLIST_CHECK_AT.toISOString(),
      changes: [
        { field: 'beschikbaarheid', before: 'Bijna vol', after: 'Wachtlijst' },
        { field: 'vrije plaatsen', before: '2', after: '0' },
      ],
      snippet:
        'Deze cursus is volgeboekt. Laat je gegevens achter voor de wachtlijst, wij nemen contact op zodra er een plaats vrijkomt.',
    },
  },
  {
    // Drie mislukte controles op rij: dat is precies de grens waarop de worker
    // van scrape_failed naar page_gone gaat, dus dit alarm hoort hierbij.
    severity: 'alert',
    kind: 'page_gone',
    title: 'Pagina van Kasten op Maat Maken is niet te lezen',
    body: 'Drie controles op rij een 404. Mogelijk is de pagina verplaatst, de link is het nakijken waard.',
    course: 'kasten',
    createdAt: FAILED_CHECK_AT,
    evidence: {
      url: courseSeedByKey('kasten').url,
      // De pagina is nooit gelezen, dus er is ook geen lezer om te noemen.
      method: null,
      httpStatus: 404,
      checkedAt: FAILED_CHECK_AT.toISOString(),
      // Er viel niets te vergelijken, dus er is ook niets veranderd.
      changes: [],
      snippet: null,
      error: FAILED_CHECK_ERROR,
      failureCount: 3,
    },
  },
  {
    severity: 'info',
    kind: 'price_changed',
    title: 'Prijs van Hellend Dak en Plat Dak omhoog',
    body: 'Op de cursuspagina staat nu € 420, dat was € 395.',
    course: 'platDak',
    createdAt: PRICE_CHECK_AT,
    evidence: {
      url: courseSeedByKey('platDak').url,
      method: 'heuristiek',
      httpStatus: 200,
      checkedAt: PRICE_CHECK_AT.toISOString(),
      // Zelfde vorm als money() in design.ts, want die schrijft deze regel.
      changes: [{ field: 'prijs', before: '€ 395', after: '€ 420' }],
      snippet: 'Prijs: € 420,00 per persoon, inclusief materiaal, koffie en lunch.',
    },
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
  assignments: number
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

    /* de stand per persoon, want de eis heeft er zelf geen meer */
    const insertedAssignments = await tx
      .insert(requirementAssignments)
      .values(
        goalSeeds.flatMap((goal) =>
          goal.requirements.flatMap((requirement) => {
            // Een eis zonder regels heeft ook geen stand meer. Beter hier
            // stuklopen dan een eis wegschrijven waar niemand iets van weet.
            if (requirement.assignees.length === 0) {
              throw new Error(`Seed: vereiste "${requirement.title}" heeft geen enkele regel.`)
            }
            return requirement.assignees.map((assignee) => ({
              requirementId: must(requirementIdByTitle, requirement.title, 'vereiste'),
              personId: assignee.person ? personIds[assignee.person] : null,
              status: assignee.status,
              note: assignee.note ?? null,
            }))
          }),
        ),
      )
      .returning({ id: requirementAssignments.id })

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
        monitorSeeds.map((monitor) => {
          const course = courseSeedByKey(monitor.course)
          const failures = monitor.failureCount ?? 0
          // Na een storing wacht de bewaker langer, precies zoals de worker het
          // rekent: het interval verdubbelt per mislukte poging, met een dag als
          // bovengrens.
          const wait =
            failures > 0
              ? Math.min(INTERVAL_MINUTES * 2 ** failures, MAX_BACKOFF_MINUTES)
              : INTERVAL_MINUTES

          return {
            householdId: household.id,
            courseId: must(courseIdByKey, monitor.course, 'cursus'),
            url: course.url,
            intervalMinutes: INTERVAL_MINUTES,
            enabled: true,
            status: monitor.status,
            lastCheckedAt: monitor.checkedAt,
            nextCheckAt: plusMinutes(monitor.checkedAt, wait),
            failureCount: failures,
            lastError: monitor.lastError ?? null,
            contentHash: contentHashOf(course),
          }
        }),
      )
      .returning({ id: monitors.id, courseId: monitors.courseId })

    const monitorIdByCourseId = new Map(
      insertedMonitors.map((monitor) => [monitor.courseId, monitor.id]),
    )

    /*
     * Een meting per bewaking, zodat de historie niet leeg is. Alleen gelukte
     * controles staan hier: de worker schrijft bij een mislukking geen meting
     * weg, en zou een lege regel later als vorige stand lezen.
     */
    const snapshotRows: (typeof monitorSnapshots.$inferInsert)[] = monitorSeeds.map((seed) => {
      const course = courseSeedByKey(seed.course)
      const failures = seed.failureCount ?? 0
      // Faalt een bewaking op dit moment, dan is de laatste goede meting van
      // voor de storing.
      const checkedAt =
        failures > 0 ? plusMinutes(seed.checkedAt, -failures * INTERVAL_MINUTES) : seed.checkedAt

      return {
        monitorId: must(monitorIdByCourseId, must(courseIdByKey, seed.course, 'cursus'), 'bewaking'),
        checkedAt,
        httpStatus: 200,
        method: 'heuristiek',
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
    })

    const insertedSnapshots = await tx
      .insert(monitorSnapshots)
      .values(snapshotRows)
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
            evidence: alert.evidence,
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
      assignments: insertedAssignments.length,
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
    ['toewijzingen', counts.assignments],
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
