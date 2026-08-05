/** The props contract for the holographic timeline. Nothing in the scene is hardcoded. */

export type TimelineKind = 'confirmed' | 'planned' | 'option' | 'full' | 'missing'

export type TimelineItem = {
  id: string
  goalId: string
  title: string
  /** Fractional month offset from the timeline origin. */
  month: number
  /** Duration in months, minimum 0.4. */
  duration: number
  personName: string | null
  personColor: string | null
  dateLabel: string
  priceLabel: string
  kind: TimelineKind
}

export type TimelineGoal = {
  id: string
  title: string
  /** null when the goal has no target date; render it parked at the far right, dimmed. */
  month: number | null
  dateLabel: string
  color: string
}

export type TimelineData = {
  goals: TimelineGoal[]
  items: TimelineItem[]
  /** Fractional month offset of today, so the NU marker lands in the right place. */
  nowMonth: number
  /** Tick labels along the rail. */
  ticks: { month: number; label: string }[]
  /** Total span in months, so scroll clamps correctly. */
  span: number
}

export type TimelineProps = {
  data: TimelineData
  selectedGoalId: string | null
  onSelectGoal: (goalId: string) => void
  /** Fired when a course orb is clicked, so the page can open its modal. */
  onSelectItem?: (itemId: string) => void
  className?: string
}
