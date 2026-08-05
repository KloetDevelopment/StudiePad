'use client'

import { useRouter } from 'next/navigation'
import { useCallback, useState, useTransition } from 'react'

import { useToast } from '@/components/ui/Toast'

/** The ok branch of a server action result. */
export type ActionSuccess<TRes> = Extract<TRes, { ok: true }>

export interface UseActionOptions<TRes extends { ok: boolean }> {
  /** Toast title shown when the call comes back ok. */
  success?: string
  /** Runs after a successful call, before the refresh lands. */
  onDone?: (res: ActionSuccess<TRes>) => void
}

export interface UseAction<TArgs extends unknown[], TRes> {
  /** Never throws. Returns null when the call itself blew up. */
  run: (...args: TArgs) => Promise<TRes | null>
  pending: boolean
  error: string | null
  clearError: () => void
}

/**
 * Panel that carries a server error at the top of a modal body. Square, rust
 * hairline, same padding as the fields under it.
 */
export const ERROR_PANEL = [
  'mb-[18px] rounded-none border border-[rgba(212,97,74,0.55)]',
  'bg-[rgba(212,97,74,0.08)] px-[14px] py-[11px]',
  'text-[13px] leading-[1.5] text-rust-soft',
].join(' ')

const GENERIC = 'Er ging iets mis. Probeer het nog een keer.'

/** Server actions answer with `{ ok: false, error }`, but TRes only promises `ok`. */
function readError(value: unknown): string {
  if (value && typeof value === 'object' && 'error' in value) {
    const { error } = value as { error?: unknown }
    if (typeof error === 'string' && error.length > 0) return error
  }
  return GENERIC
}

/**
 * Wraps a server action in a transition, keeps the failure message in state and
 * repaints the server components once the call succeeds.
 */
export function useAction<TArgs extends unknown[], TRes extends { ok: boolean }>(
  fn: (...args: TArgs) => Promise<TRes>,
  opts?: UseActionOptions<TRes>,
): UseAction<TArgs, TRes> {
  const router = useRouter()
  const toast = useToast()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  const success = opts?.success
  const onDone = opts?.onDone

  const clearError = useCallback(() => setError(null), [])

  const run = useCallback(
    (...args: TArgs) =>
      new Promise<TRes | null>((resolve) => {
        setError(null)
        startTransition(async () => {
          try {
            const res = await fn(...args)
            if (res.ok) {
              if (success) toast({ title: success })
              // A generic cannot be narrowed on a boolean field, hence the cast.
              onDone?.(res as ActionSuccess<TRes>)
              router.refresh()
            } else {
              setError(readError(res))
            }
            resolve(res)
          } catch (err) {
            console.error('[useAction]', err)
            setError(GENERIC)
            resolve(null)
          }
        })
      }),
    [fn, onDone, router, success, toast],
  )

  return { run, pending, error, clearError }
}

export default useAction
