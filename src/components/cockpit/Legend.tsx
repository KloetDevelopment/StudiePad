'use client'

export type LegendProps = {
  range: string
  people: { id: string; name: string; color: string }[]
}

export function Legend({ range, people }: LegendProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <span className="font-mono text-[10.5px] tracking-[0.12em] text-mute-3">{range}</span>
      <span className="h-px min-w-8 flex-1 bg-[linear-gradient(to_right,rgba(255,255,255,0.14),rgba(255,255,255,0.03))]" />
      {people.map((p) => (
        <span key={p.id} className="inline-flex items-center gap-2 text-xs text-mute-2">
          <span className="h-[9px] w-[9px]" style={{ background: p.color }} />
          {p.name}
        </span>
      ))}
      <span className="inline-flex items-center gap-2 text-xs text-mute-2">
        <span className="h-[9px] w-[9px] border border-dashed border-edge-4" />
        Optie
      </span>
      <span className="inline-flex items-center gap-2 text-xs text-rust-soft">
        <span className="h-[9px] w-[9px] bg-rust" />
        Nog zoeken
      </span>
    </div>
  )
}
