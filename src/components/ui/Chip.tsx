import type { ReactNode } from 'react'

export type ChipTone = 'outline' | 'solid' | 'soft'

export interface ChipProps {
  children: ReactNode
  /** Any CSS colour. Hex gets alpha applied for the soft tone. */
  color?: string
  tone?: ChipTone
  /** Small square swatch before the label, handy in lists of people. */
  dot?: string
  title?: string
  className?: string
}

const cx = (...v: Array<string | false | null | undefined>) => v.filter(Boolean).join(' ')

/** Adds alpha to a hex colour. Anything else falls back to color-mix. */
export function withAlpha(color: string, alpha: number): string {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim())
  if (match) {
    const raw = match[1] ?? ''
    const hex =
      raw.length === 3
        ? raw
            .split('')
            .map((c) => c + c)
            .join('')
        : raw
    const r = parseInt(hex.slice(0, 2), 16)
    const g = parseInt(hex.slice(2, 4), 16)
    const b = parseInt(hex.slice(4, 6), 16)
    return `rgba(${r}, ${g}, ${b}, ${alpha})`
  }
  return `color-mix(in srgb, ${color} ${Math.round(alpha * 100)}%, transparent)`
}

/**
 * The mono status pill used across lists and headers. Square, hairline border,
 * always uppercase.
 */
export function Chip({
  children,
  color = '#e0a458',
  tone = 'outline',
  dot,
  title,
  className,
}: ChipProps) {
  const style =
    tone === 'solid'
      ? { background: color, color: '#0a0b0c', borderColor: color }
      : tone === 'soft'
        ? { background: withAlpha(color, 0.12), color, borderColor: withAlpha(color, 0.35) }
        : { background: 'transparent', color, borderColor: color }

  return (
    <span
      title={title}
      className={cx(
        'inline-flex items-center gap-[6px] whitespace-nowrap rounded-none border align-middle',
        'font-mono text-[10px] uppercase leading-none tracking-[0.08em]',
        'px-[10px] py-[4px]',
        className,
      )}
      style={{ borderWidth: 1, borderStyle: 'solid', ...style }}
    >
      {dot ? (
        <span
          aria-hidden="true"
          className="block size-[6px] shrink-0"
          style={{ background: dot }}
        />
      ) : null}
      {children}
    </span>
  )
}

export default Chip
