'use client'

import * as Dialog from '@radix-ui/react-dialog'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import type { ReactNode } from 'react'

const cx = (...v: Array<string | false | null | undefined>) => v.filter(Boolean).join(' ')

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl'

const WIDTH: Record<ModalSize, number> = { sm: 440, md: 600, lg: 860, xl: 1100 }

export interface ModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  /** Mono uppercase kicker above the title. */
  eyebrow?: ReactNode
  description?: ReactNode
  size?: ModalSize
  /** Buttons for the footer bar. Already wrapped in ModalFooter, pass them bare. */
  footer?: ReactNode
  children?: ReactNode
  /** Set false while something is saving so the modal cannot be dismissed. */
  dismissable?: boolean
  hideClose?: boolean
  className?: string
  bodyClassName?: string
}

export interface ModalFooterProps {
  children: ReactNode
  className?: string
}

/** Right aligned action bar with a top hairline. */
export function ModalFooter({ children, className }: ModalFooterProps) {
  return (
    <div
      className={cx(
        'flex shrink-0 items-center justify-end gap-[10px] border-t border-edge px-[24px] py-[16px]',
        className,
      )}
    >
      {children}
    </div>
  )
}

/**
 * Radix Dialog with the house animation. The portal is force mounted and gated
 * by AnimatePresence so the exit still runs after `open` flips to false.
 */
export function Modal({
  open,
  onOpenChange,
  title,
  eyebrow,
  description,
  size = 'md',
  footer,
  children,
  dismissable = true,
  hideClose = false,
  className,
  bodyClassName,
}: ModalProps) {
  const reduce = useReducedMotion()

  const block = (event: Event) => {
    if (!dismissable) event.preventDefault()
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open ? (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-[60]"
                style={{
                  background: 'rgba(4,5,6,0.72)',
                  backdropFilter: 'blur(6px)',
                  WebkitBackdropFilter: 'blur(6px)',
                }}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              />
            </Dialog.Overlay>

            {/* Centring lives here so motion owns the transform on the panel. */}
            <div className="pointer-events-none fixed inset-0 z-[61] flex items-center justify-center p-[20px]">
              <Dialog.Content
                asChild
                forceMount
                onPointerDownOutside={block}
                onInteractOutside={block}
                onEscapeKeyDown={block}
              >
                <motion.div
                  className={cx(
                    'pointer-events-auto flex flex-col rounded-none bg-panel',
                    'border border-[rgba(255,255,255,0.12)]',
                    className,
                  )}
                  style={{
                    width: WIDTH[size],
                    maxWidth: '100%',
                    maxHeight: 'min(88vh, 900px)',
                    boxShadow: '0 60px 120px rgba(0,0,0,0.7)',
                  }}
                  initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 12 }}
                  animate={reduce ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
                  exit={
                    reduce
                      ? { opacity: 0, transition: { duration: 0.14 } }
                      : {
                          opacity: 0,
                          scale: 0.98,
                          y: 6,
                          transition: { duration: 0.14, ease: [0.4, 0, 1, 1] },
                        }
                  }
                  transition={
                    reduce
                      ? { duration: 0.14 }
                      : { type: 'spring', stiffness: 420, damping: 34, mass: 0.7 }
                  }
                >
                  {/* header */}
                  <div className="flex shrink-0 items-start gap-[16px] border-b border-edge px-[24px] py-[18px]">
                    <div className="min-w-0 flex-1">
                      {eyebrow ? (
                        <div className="mb-[8px] font-mono text-[10px] uppercase leading-none tracking-[0.12em] text-mute-3">
                          {eyebrow}
                        </div>
                      ) : null}

                      <Dialog.Title className="m-0 font-display text-[19px] font-semibold leading-[1.2] tracking-[-0.03em] text-ink">
                        {title}
                      </Dialog.Title>

                      {description ? (
                        <Dialog.Description className="m-0 mt-[6px] text-[13px] leading-[1.5] text-mute">
                          {description}
                        </Dialog.Description>
                      ) : null}
                    </div>

                    {hideClose ? null : (
                      <Dialog.Close
                        aria-label="Sluiten"
                        className={cx(
                          '-mr-[8px] -mt-[4px] shrink-0 cursor-pointer p-[8px]',
                          'font-mono text-[13px] leading-none text-mute-3',
                          'transition-colors duration-[160ms] ease-[var(--ease-out-quint)] hover:text-amber',
                          'focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-amber',
                        )}
                      >
                        &#10005;
                      </Dialog.Close>
                    )}
                  </div>

                  {/* body */}
                  <div
                    className={cx(
                      'min-h-0 flex-1 overflow-y-auto px-[24px] py-[20px]',
                      bodyClassName,
                    )}
                  >
                    {children}
                  </div>

                  {footer ? <ModalFooter>{footer}</ModalFooter> : null}
                </motion.div>
              </Dialog.Content>
            </div>
          </Dialog.Portal>
        ) : null}
      </AnimatePresence>
    </Dialog.Root>
  )
}

export default Modal
