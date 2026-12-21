'use client'

import { useCallback, useId, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { Portal } from './Portal'

export interface ModalProps {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  /** Optional footer slot (usually a Cancel/Save button pair). */
  footer?: ReactNode
  /** `md` (default) or `lg` for wider content (forms with several columns). */
  size?: 'md' | 'lg' | 'xl'
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

const SIZE_CLASS = {
  md: 'max-w-md',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
} as const

/**
 * General-purpose modal for forms and multi-line dialogs. Shares the same
 * manual focus-trap + Esc-to-close mechanics as `ConfirmDialog` (design
 * note: jsdom has been flaky with native `<dialog>`).
 *
 * NOT for destructive confirmations — use `ConfirmDialog` for those; it
 * enforces primary-button-first focus and has a `danger` variant.
 */
export function Modal({ open, title, onClose, children, footer, size = 'md' }: ModalProps) {
  const baseId = useId()
  const titleId = `${baseId}-title`
  const dialogRef = useRef<HTMLDivElement>(null)

  // Focus the first focusable element inside the dialog (usually the first
  // input). This is a callback ref rather than an `[open]` effect because the
  // dialog renders through a client-only Portal and therefore attaches one
  // commit after `open` flips — an effect would fire while the node is null.
  const setDialogNode = useCallback((node: HTMLDivElement | null) => {
    dialogRef.current = node
    node?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)?.focus()
  }, [])

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    // A nested modal is a React child of its parent's dialog, so its key events
    // bubble there through the portal: Escape used to close both at once.
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key !== 'Tab' || !dialogRef.current) return
    event.stopPropagation()

    const focusable = Array.from(
      dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
    )
    if (focusable.length === 0) return

    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    const active = document.activeElement

    if (event.shiftKey && (active === first || !focusable.includes(active as HTMLElement))) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && active === last) {
      event.preventDefault()
      first.focus()
    }
  }

  if (!open) return null

  return (
    <Portal>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-text/40 p-4 backdrop-blur-[2px]"
        onClick={onClose}
      >
        <div
          ref={setDialogNode}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={handleKeyDown}
          // max-h + scroll is a last-resort guard: content slots cap their own
          // height, but a short viewport must never clip the dialog chrome.
          // `dvh`, not `vh`: on phones 100vh ignores the browser's address bar,
          // so a tall dialog put its confirm button behind it. Header and
          // footer stick for the same reason: the action never scrolls away.
          className={`flex max-h-[calc(100dvh-2rem)] w-full flex-col overflow-y-auto ${SIZE_CLASS[size]} rounded-lg border border-line bg-card shadow-[0_24px_64px_-16px_rgb(0_0_0/0.35)] motion-safe:animate-[fadeUp_0.18s_ease-out]`}
        >
          <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-card px-4 py-4 sm:px-6">
            <h2 id={titleId} className="font-display text-lg text-text">
              {title}
            </h2>
            <button
              type="button"
              aria-label="Cerrar"
              onClick={onClose}
              className="-mr-2 inline-flex h-10 w-10 shrink-0 items-center sm:h-8 sm:w-8 justify-center rounded-md text-lg leading-none text-muted transition-colors hover:bg-hover hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ink"
            >
              <span aria-hidden>×</span>
            </button>
          </div>
          <div className="px-4 py-5 sm:px-6">{children}</div>
          {footer && (
            <div className="sticky bottom-0 z-10 flex flex-wrap justify-end gap-3 border-t border-border bg-card px-4 py-4 sm:px-6">{footer}</div>
          )}
        </div>
      </div>
    </Portal>
  )
}
