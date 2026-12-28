'use client'

import { ConfirmDialog } from '@/components/ui/ConfirmDialog'

export function RevaluarUsdDialog({
  open,
  description,
  onConfirm,
  onCancel,
}: {
  open: boolean
  description: string
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <ConfirmDialog
      open={open}
      title="¿Revaluar costos en USD al dólar vigente?"
      description={description}
      confirmLabel="Revaluar costos"
      cancelLabel="Cancelar"
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  )
}
