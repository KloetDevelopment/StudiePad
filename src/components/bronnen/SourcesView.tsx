'use client'

import { useCallback, useRef, useState } from 'react'

import type { AlertRow, MonitorRow, Plan, SourceStats } from '@/lib/queries'

import { AlertFeed } from './AlertFeed'
import { MonitorTable } from './MonitorTable'
import { SearchPanel } from './SearchPanel'

export type SourcesViewProps = {
  monitors: MonitorRow[]
  alerts: AlertRow[]
  stats: SourceStats
  plan: Plan
  aiOn: boolean
  personId: string | null
  initialQuery: string
}

export function SourcesView({
  monitors,
  alerts,
  stats,
  plan,
  aiOn,
  personId,
  initialQuery,
}: SourcesViewProps) {
  const [query, setQuery] = useState(initialQuery)
  const searchRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  /** De rijen zonder aanbieder sturen hun eis naar het zoekveld hierboven. */
  const searchFor = useCallback((title: string) => {
    setQuery(title)
    searchRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    window.setTimeout(() => inputRef.current?.focus(), 260)
  }, [])

  const lastRun = stats.lastRunAt
    ? new Date(stats.lastRunAt).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
    : null

  return (
    <main className="mx-auto w-full max-w-[1420px] px-[44px] pb-[120px] pt-[64px]">
      <div className="flex flex-col gap-[48px]">
        <header className="flex flex-wrap items-end gap-[56px]">
          <div className="min-w-0 max-w-[600px] flex-1">
            <div className="font-mono text-[11px] uppercase leading-none tracking-[0.14em] text-amber">
              Bronnen
            </div>

            <h1 className="mt-[16px] font-display text-[44px] font-semibold leading-[1.04] tracking-[-0.035em] text-ink">
              Wat de robot vindt en blijft checken
            </h1>

            <p className="mt-[18px] text-[14.5px] leading-[1.65] text-mute">
              {`De pagina's hieronder worden op een vast ritme opnieuw gelezen. De prijs, de datum en het aantal plekken komen daar vandaan, niet uit wat je zelf ooit hebt ingetypt. Zodra er iets verandert, krijg je daar een mail over.`}
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-[44px]">
            <Stat value={String(stats.watched)} label={`pagina's bewaakt`} />
            <Stat
              value={String(stats.openAlerts)}
              label="open meldingen"
              color={stats.openAlerts > 0 ? '#e08b7a' : undefined}
            />
            <Stat
              value={lastRun ?? 'nog niet gedraaid'}
              label="laatste ronde"
              small={lastRun === null}
            />
          </div>
        </header>

        <div ref={searchRef}>
          <SearchPanel
            plan={plan}
            aiOn={aiOn}
            personId={personId}
            query={query}
            onQueryChange={setQuery}
            inputRef={inputRef}
          />
        </div>

        <MonitorTable monitors={monitors} plan={plan} onSearchFor={searchFor} />

        <AlertFeed alerts={alerts} />
      </div>
    </main>
  )
}

function Stat({
  value,
  label,
  color,
  small = false,
}: {
  value: string
  label: string
  color?: string
  small?: boolean
}) {
  return (
    <div>
      <div
        suppressHydrationWarning
        className={`tabular font-mono leading-none ${small ? 'text-[15px]' : 'text-[28px]'}`}
        style={{ color: color ?? '#e8e6e3' }}
      >
        {value}
      </div>
      <div className={`text-[12px] leading-none text-mute-3 ${small ? 'mt-[8px]' : 'mt-[10px]'}`}>
        {label}
      </div>
    </div>
  )
}

export default SourcesView
