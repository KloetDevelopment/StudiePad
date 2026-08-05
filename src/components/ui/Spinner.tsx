'use client'

import { motion, useReducedMotion } from 'motion/react'

export interface SpinnerProps {
  /** Edge length of each square, in px. */
  size?: number
  /** Any CSS colour. Defaults to the surrounding text colour. */
  color?: string
  /** Gap between the squares, in px. Defaults to the square size. */
  gap?: number
  className?: string
  /** Screen reader text. */
  label?: string
}

const SQUARES = [0, 1, 2]

const cx = (...v: Array<string | false | null | undefined>) => v.filter(Boolean).join(' ')

/**
 * Three squares pulsing in sequence. Square corners, no rotation, so it sits
 * next to mono labels without looking borrowed from another design.
 */
export function Spinner({
  size = 3,
  color = 'currentColor',
  gap,
  className,
  label = 'Bezig',
}: SpinnerProps) {
  const reduce = useReducedMotion()
  const space = gap ?? size

  return (
    <span
      role="status"
      aria-live="polite"
      className={cx('inline-flex items-center align-middle', className)}
      style={{ gap: `${space}px` }}
    >
      {SQUARES.map((i) => (
        <motion.span
          key={i}
          aria-hidden="true"
          style={{
            display: 'block',
            width: `${size}px`,
            height: `${size}px`,
            backgroundColor: color,
          }}
          initial={{ opacity: 0.25 }}
          animate={reduce ? { opacity: 0.65 } : { opacity: [0.25, 1, 0.25] }}
          transition={
            reduce
              ? { duration: 0 }
              : {
                  duration: 0.9,
                  ease: 'easeInOut',
                  repeat: Infinity,
                  repeatType: 'loop',
                  delay: i * 0.14,
                }
          }
        />
      ))}
      <span className="sr-only">{label}</span>
    </span>
  )
}

export default Spinner
