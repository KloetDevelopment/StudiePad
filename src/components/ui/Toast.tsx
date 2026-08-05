'use client'

import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'

export type ToastTone = 'ok' | 'warn' | 'bad'

export interface ToastOptions {
  title: string
  description?: string
  tone?: ToastTone
  /** Milliseconds before it leaves on its own. Defaults to 5000. */
  duration?: number
}

export interface ToastItem extends ToastOptions {
  id: string
  tone: ToastTone
}

/**
 * Callable, so `const toast = useToast(); toast({ title })` works, and it also
 * carries `.toast` and `.dismiss` for people who prefer destructuring.
 */
export type ToastFn = ((options: ToastOptions) => string) & {
  toast: (options: ToastOptions) => string
  dismiss: (id: string) => void
}

const BAR: Record<ToastTone, string> = {
  ok: '#6ba3a0',
  warn: '#e0a458',
  bad: '#d4614a',
}

const DEFAULT_DURATION = 5000

const ToastContext = createContext<ToastFn | null>(null)

export interface ToastProviderProps {
  children: ReactNode
  /** Oldest toasts drop off above this count. Defaults to 4. */
  max?: number
}

export function ToastProvider({ children, max = 4 }: ToastProviderProps) {
  const [items, setItems] = useState<ToastItem[]>([])
  const seq = useRef(0)

  const dismiss = useCallback((id: string) => {
    setItems((list) => list.filter((t) => t.id !== id))
  }, [])

  const push = useCallback(
    (options: ToastOptions) => {
      seq.current += 1
      const id = `t${seq.current}`
      const item: ToastItem = { ...options, id, tone: options.tone ?? 'ok' }
      setItems((list) => [...list, item].slice(-max))
      return id
    },
    [max],
  )

  const api = useMemo<ToastFn>(() => {
    const fn = ((options: ToastOptions) => push(options)) as ToastFn
    fn.toast = push
    fn.dismiss = dismiss
    return fn
  }, [push, dismiss])

  return (
    <ToastContext.Provider value={api}>
      {children}

      <div
        role="region"
        aria-live="polite"
        aria-label="Meldingen"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[100] flex flex-col items-end gap-[10px] p-[20px]"
      >
        <AnimatePresence initial={false}>
          {items.map((item) => (
            <ToastRow key={item.id} item={item} onDismiss={dismiss} />
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  )
}

export function useToast(): ToastFn {
  const api = useContext(ToastContext)
  if (!api) throw new Error('useToast moet binnen een ToastProvider staan.')
  return api
}

function ToastRow({
  item,
  onDismiss,
}: {
  item: ToastItem
  onDismiss: (id: string) => void
}) {
  const reduce = useReducedMotion()
  const [paused, setPaused] = useState(false)
  const left = useRef(item.duration ?? DEFAULT_DURATION)
  const startedAt = useRef(0)

  useEffect(() => {
    if (paused || left.current <= 0) return
    startedAt.current = Date.now()
    const timer = window.setTimeout(() => onDismiss(item.id), left.current)
    return () => {
      window.clearTimeout(timer)
      left.current = Math.max(0, left.current - (Date.now() - startedAt.current))
    }
  }, [paused, item.id, onDismiss])

  return (
    <motion.button
      type="button"
      layout
      aria-label="Melding sluiten"
      onClick={() => onDismiss(item.id)}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      initial={reduce ? { opacity: 0 } : { opacity: 0, x: 24 }}
      animate={reduce ? { opacity: 1 } : { opacity: 1, x: 0 }}
      exit={
        reduce
          ? { opacity: 0, transition: { duration: 0.14 } }
          : { opacity: 0, x: 24, transition: { duration: 0.14, ease: [0.4, 0, 1, 1] } }
      }
      transition={
        reduce ? { duration: 0.14 } : { type: 'spring', stiffness: 420, damping: 34, mass: 0.7 }
      }
      className="pointer-events-auto w-[min(360px,calc(100vw-40px))] cursor-pointer rounded-none border border-edge-2 bg-row px-[16px] py-[13px] text-left shadow-[0_24px_48px_rgba(0,0,0,0.55)]"
      style={{ borderLeft: `2px solid ${BAR[item.tone]}` }}
    >
      <div className="font-display text-[13px] font-semibold leading-[1.3] tracking-[-0.02em] text-ink">
        {item.title}
      </div>
      {item.description ? (
        <div className="mt-[5px] text-[12.5px] leading-[1.45] text-mute">{item.description}</div>
      ) : null}
    </motion.button>
  )
}

export default ToastProvider
