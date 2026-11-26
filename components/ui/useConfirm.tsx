'use client'

import { useCallback, useState, type ReactNode } from 'react'
import { ConfirmDialog, type ConfirmDialogProps } from './ConfirmDialog'

export type ConfirmOptions = Pick<
  ConfirmDialogProps,
  'title' | 'description' | 'confirmLabel' | 'cancelLabel' | 'variant'
>

interface Pending {
  options: ConfirmOptions
  resolve: (confirmed: boolean) => void
}

/**
 * Promise-based replacement for `window.confirm()`. The native dialog cannot
 * be styled and breaks the design system, but it reads well inline in a
 * handler (`if (!confirm(...)) return`); this hook keeps that shape so call
 * sites do not grow per-screen "pending" state:
 *
 *   const [confirm, confirmDialog] = useConfirm()
 *   if (!(await confirm({ title: '¿Seguro?' }))) return
 *   ...
 *   return <>{...}{confirmDialog}</>
 */
export function useConfirm(): [(options: ConfirmOptions) => Promise<boolean>, ReactNode] {
  const [pending, setPending] = useState<Pending | null>(null)

  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        setPending({ options, resolve })
      }),
    [],
  )

  function settle(confirmed: boolean) {
    pending?.resolve(confirmed)
    setPending(null)
  }

  const dialog = (
    <ConfirmDialog
      open={pending !== null}
      title={pending?.options.title ?? ''}
      description={pending?.options.description}
      confirmLabel={pending?.options.confirmLabel ?? 'Confirmar'}
      cancelLabel={pending?.options.cancelLabel ?? 'Cancelar'}
      variant={pending?.options.variant}
      onConfirm={() => settle(true)}
      onCancel={() => settle(false)}
    />
  )

  return [confirm, dialog]
}
