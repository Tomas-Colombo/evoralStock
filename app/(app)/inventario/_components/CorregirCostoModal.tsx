'use client'

import { Modal } from '@/components/ui/Modal'
import { CorregirCostoForm, type CorreccionTarget } from './CorregirCostoForm'

export function CorregirCostoModal({
  open,
  target,
  onClose,
  onSaved,
}: {
  open: boolean
  target: CorreccionTarget | null
  onClose: () => void
  onSaved?: () => void
}) {
  const key = target
    ? target.camino === 'producto'
      ? `prod-${target.idProducto}`
      : `ing-${target.idIngreso}-${target.idProducto}`
    : 'empty'

  return (
    <Modal
      open={open && target !== null}
      onClose={onClose}
      title={target ? `Corregir costo: ${target.nombreProducto}` : 'Corregir costo'}
      size="md"
    >
      {target && (
        <CorregirCostoForm
          key={key}
          target={target}
          onCancel={onClose}
          onSaved={onSaved}
        />
      )}
    </Modal>
  )
}
