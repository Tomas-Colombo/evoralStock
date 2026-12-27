'use client'

import { Modal } from '@/components/ui/Modal'
import type { CondicionHabitual } from '@/lib/types/cuenta-corriente'
import type { ProveedorRow, TipoProveedor } from '@/lib/types/inventario'
import { NuevoProveedorForm } from './NuevoProveedorForm'

/**
 * Alta de proveedor en modal: lo usan el listado de proveedores y el ingreso
 * de mercadería. `Modal` desmonta el contenido al cerrarse, así que cada
 * apertura arranca con el formulario vacío sin un `reset()` a mano.
 */
export function NuevoProveedorModal({
  open,
  onClose,
  onCreated,
  tiposPermitidos,
  puedeConfigurarCondicion,
}: {
  open: boolean
  onClose: () => void
  onCreated: (proveedor: ProveedorRow, condicion: CondicionHabitual | null) => void
  tiposPermitidos: readonly TipoProveedor[]
  puedeConfigurarCondicion: boolean
}) {
  return (
    <Modal open={open} onClose={onClose} title="Nuevo proveedor" size="lg">
      <NuevoProveedorForm
        onSuccess={onCreated}
        onCancel={onClose}
        tiposPermitidos={tiposPermitidos}
        puedeConfigurarCondicion={puedeConfigurarCondicion}
      />
    </Modal>
  )
}
