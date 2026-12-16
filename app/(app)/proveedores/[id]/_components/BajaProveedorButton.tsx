'use client'

import { BajaReactivarButton } from '@/components/acciones/BajaReactivarButton'
import { setProveedorActivoAction } from '../../actions'

/**
 * Dar de baja tiene efectos visibles en toda la app (deja de aparecer en
 * selectores), por eso pide confirmación en los dos sentidos.
 */
export function BajaProveedorButton({
  id,
  activo,
  tieneDeudaPendiente,
}: {
  id: string
  activo: boolean
  tieneDeudaPendiente: boolean
}) {
  return (
    <BajaReactivarButton
      activo={activo}
      onCambiar={(nuevo) => setProveedorActivoAction({ id, activo: nuevo })}
      confirmarBaja={{
        title: '¿Dar de baja el proveedor?',
        description: tieneDeudaPendiente
          ? 'No aparecerá en nuevos movimientos. Tiene deuda pendiente: los movimientos históricos quedan igual.'
          : 'No aparecerá en nuevos movimientos.',
      }}
      confirmarReactivar={{
        title: '¿Reactivar el proveedor?',
        description: 'Vuelve a aparecer en los selectores.',
      }}
      toastBaja="Proveedor dado de baja"
      toastReactivar="Proveedor reactivado"
    />
  )
}
