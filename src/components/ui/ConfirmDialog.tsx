'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import { Button } from './Button'
import { Modal } from './Modal'

export interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  body?: ReactNode
  eyebrow?: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  /** Awaited. The confirm button spins until it settles. */
  onConfirm: () => void | Promise<void>
}

/** Modal preset for anything you cannot undo. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  body,
  eyebrow,
  confirmLabel = 'Verwijderen',
  cancelLabel = 'Annuleren',
  onConfirm,
}: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  async function run() {
    if (busy) return
    setBusy(true)
    try {
      await onConfirm()
    } finally {
      if (alive.current) setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (busy) return
        onOpenChange(next)
      }}
      size="sm"
      eyebrow={eyebrow}
      title={title}
      dismissable={!busy}
      hideClose={busy}
      footer={
        <>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => onOpenChange(false)}>
            {cancelLabel}
          </Button>
          <Button variant="danger" size="sm" loading={busy} onClick={run}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {typeof body === 'string' ? (
        <p className="m-0 text-[13.5px] leading-[1.6] text-mute">{body}</p>
      ) : (
        body
      )}
    </Modal>
  )
}

/* -------------------------------------------------------------- imperative -- */

export interface ConfirmOptions {
  title: string
  body?: ReactNode
  eyebrow?: string
  confirmLabel?: string
  cancelLabel?: string
  /** Optional work to run on confirm. The button spins until it settles. */
  onConfirm?: () => void | Promise<void>
}

export type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>

const ConfirmContext = createContext<ConfirmFn | null>(null)

export interface ConfirmProviderProps {
  children: ReactNode
}

export function ConfirmProvider({ children }: ConfirmProviderProps) {
  const [open, setOpen] = useState(false)
  // Kept after closing so the exit animation still has its text.
  const [options, setOptions] = useState<ConfirmOptions | null>(null)
  const resolver = useRef<((value: boolean) => void) | null>(null)

  const settle = useCallback((value: boolean) => {
    resolver.current?.(value)
    resolver.current = null
    setOpen(false)
  }, [])

  const confirm = useCallback<ConfirmFn>((next) => {
    // A second call while one is open answers the first with no.
    resolver.current?.(false)
    resolver.current = null
    setOptions(next)
    setOpen(true)
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve
    })
  }, [])

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}

      <ConfirmDialog
        open={open}
        onOpenChange={(next) => {
          if (!next) settle(false)
        }}
        title={options?.title ?? ''}
        body={options?.body}
        eyebrow={options?.eyebrow}
        confirmLabel={options?.confirmLabel}
        cancelLabel={options?.cancelLabel}
        onConfirm={async () => {
          await options?.onConfirm?.()
          settle(true)
        }}
      />
    </ConfirmContext.Provider>
  )
}

export function useConfirm(): ConfirmFn {
  const confirm = useContext(ConfirmContext)
  if (!confirm) throw new Error('useConfirm moet binnen een ConfirmProvider staan.')
  return confirm
}

export default ConfirmDialog
