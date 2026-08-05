/**
 * Pure geometry for the timeline: month maths, row packing, colour choice.
 * No three.js, no React, so it stays testable and runs on the server too.
 */

import type { TimelineData, TimelineGoal, TimelineItem, TimelineKind } from './types'

/* ------------------------------------------------------------- constants -- */

/** World units per month along the rail. */
export const UNITS_PER_MONTH = 1.7

/** Height of the first orb row, and the step between rows. */
export const ROW_BASE = 1.45
export const ROW_STEP = 1.55

/** An orb never claims less horizontal room than this. */
export const MIN_ITEM_WIDTH = 1.15

/** Breathing room between two orbs before they are pushed onto separate rows. */
export const ROW_GAP = 0.45

export const BEAM_HEIGHT = 7.4
export const BEAM_WIDTH = 0.13
export const BEAM_GLOW_WIDTH = 1.5
export const BEAM_PICK_WIDTH = 1.6
export const NOW_HEIGHT = 8.4
export const NOW_WIDTH = 0.09

/** How far the ground lattice reaches on either side of the rail. */
export const LATTICE_DEPTH = 4

export const RAIL_Y = 0.015
export const TICK_Y = 0.42
export const TICK_Z = 1.15

/** Colours the scene draws with. Brighter than the flat UI palette, glow eats saturation. */
export const SCENE_COLORS = {
  grid: '#2b4a52',
  rail: '#8fd8d2',
  now: '#ffffff',
  amber: '#f0b978',
  teal: '#7fc9c4',
  rust: '#ff7a5c',
  grey: '#9aa3a8',
  label: '#c9d6d5',
  fog: '#070a0b',
  background: '#0b0d0e',
} as const

/** Opacity multiplier for everything that is not on the selected goal. */
export const DIMMED = 0.13

/* ------------------------------------------------------------------ kind -- */

export type OrbStyle = {
  color: string
  /** Opacity driver for the solid core. */
  fill: number
  /** Opacity driver for the glow or wireframe shell. */
  edge: number
  /** Hollow kinds get a wireframe shell instead of a glow sprite. */
  wire: boolean
  /** Still looking, so the shell stutters when its goal is picked. */
  flicker: boolean
}

const KIND_STYLE: Record<TimelineKind, OrbStyle> = {
  confirmed: { color: SCENE_COLORS.teal, fill: 0.2, edge: 0.95, wire: false, flicker: false },
  planned: { color: SCENE_COLORS.amber, fill: 0.18, edge: 0.85, wire: false, flicker: false },
  full: { color: SCENE_COLORS.rust, fill: 0.16, edge: 0.85, wire: false, flicker: false },
  option: { color: SCENE_COLORS.grey, fill: 0.07, edge: 0.42, wire: true, flicker: false },
  missing: { color: SCENE_COLORS.rust, fill: 0.06, edge: 0.7, wire: true, flicker: true },
}

/**
 * A booked or planned course carries the colour of the person doing it.
 * The other kinds keep their state colour, because the state is the message.
 */
export function styleFor(item: TimelineItem): OrbStyle {
  const base = KIND_STYLE[item.kind] ?? KIND_STYLE.option
  const wearsPerson = item.kind === 'confirmed' || item.kind === 'planned'
  if (wearsPerson && item.personColor) return { ...base, color: item.personColor }
  return base
}

/* ------------------------------------------------------------------ math -- */

/** Month index to world x. The middle of the span sits at the origin. */
export function monthToX(month: number, span: number): number {
  return (month - span / 2) * UNITS_PER_MONTH
}

export function clampScroll(value: number, span: number): number {
  const max = Math.max(0.5, span + 0.5)
  return Math.min(max, Math.max(-0.5, value))
}

/** Stable per item, so an orb keeps its own drift when the list re-renders. */
function phaseOf(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) {
    h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  }
  return ((h >>> 0) % 6283) / 1000
}

/* ---------------------------------------------------------------- layout -- */

export type PlacedItem = {
  item: TimelineItem
  style: OrbStyle
  /** Centre of the orb. */
  x: number
  /** Resting height, before idle drift. */
  y: number
  radius: number
  width: number
  row: number
  /** Top of the stem that ties the orb to the rail. */
  stemTop: number
  phase: number
}

export type PlacedGoal = {
  goal: TimelineGoal
  x: number
  /** false when the goal has no target date and is parked at the far right. */
  dated: boolean
}

export type PlacedTick = { x: number; label: string }

export type Layout = {
  span: number
  items: PlacedItem[]
  goals: PlacedGoal[]
  ticks: PlacedTick[]
  nowX: number
  centerX: number
  minX: number
  maxX: number
  rows: number
}

/** Where an undated goal parks, measured in months past the end of the span. */
const PARKED_OFFSET = 1.8

/**
 * Packs the items into rows so no two orbs overlap, walking left to right.
 * Mirrors the hand-written scene: first row that has run out of ink wins.
 */
export function packItems(items: readonly TimelineItem[], span: number): PlacedItem[] {
  const sorted = [...items].sort((a, b) => a.month - b.month || (a.id < b.id ? -1 : 1))
  const rowEnds: number[] = []

  return sorted.map((item) => {
    const duration = Math.max(0.4, item.duration)
    const width = Math.max(MIN_ITEM_WIDTH, duration * UNITS_PER_MONTH)
    const x0 = monthToX(item.month, span)
    const x1 = x0 + width

    let row = 0
    while (rowEnds[row] !== undefined && rowEnds[row] > x0 - ROW_GAP) row++
    rowEnds[row] = x1

    const radius = 0.34 + Math.min(1, duration / 3) * 0.34
    const y = ROW_BASE + row * ROW_STEP

    return {
      item,
      style: styleFor(item),
      x: x0 + width / 2,
      y,
      radius,
      width,
      row,
      stemTop: y - radius * 0.7,
      phase: phaseOf(item.id),
    }
  })
}

export function buildLayout(data: TimelineData): Layout {
  const span = Math.max(1, data.span)
  const items = packItems(data.items, span)

  const goals: PlacedGoal[] = data.goals.map((goal) => ({
    goal,
    dated: goal.month !== null,
    x: monthToX(goal.month ?? span + PARKED_OFFSET, span),
  }))

  const ticks: PlacedTick[] = data.ticks.map((tick) => ({
    x: monthToX(tick.month, span),
    label: tick.label.toUpperCase(),
  }))

  const rows = items.reduce((max, placed) => Math.max(max, placed.row + 1), 0)

  return {
    span,
    items,
    goals,
    ticks,
    nowX: monthToX(data.nowMonth, span),
    centerX: monthToX(span / 2, span),
    minX: monthToX(-1.5, span),
    maxX: monthToX(span + PARKED_OFFSET + 1.5, span),
    rows,
  }
}

/** Whole months that carry a lattice line, plus which of them are major. */
export function latticeMonths(span: number): { month: number; major: boolean }[] {
  const out: { month: number; major: boolean }[] = []
  const first = Math.floor(-1.5)
  const last = Math.ceil(span + PARKED_OFFSET + 1.5)
  for (let m = first; m <= last; m++) {
    out.push({ month: m, major: ((m % 3) + 3) % 3 === 0 })
  }
  return out
}

/** Scroll position that puts a goal in the middle of the view. */
export function scrollForMonth(month: number | null, span: number): number {
  return clampScroll((month ?? span + PARKED_OFFSET) - 2, span)
}
