import { useMemo, useState } from 'react'
import type {
  CondicionHabitual,
  ProveedorCondicionPagoRow,
} from '@/lib/types/cuenta-corriente'

/**
 * Condición habitual de cada proveedor. Es estado y no solo la prop porque el
 * alta rápida suma la del proveedor recién creado, que el server no mandó.
 */
export function useCondicionesProveedor(iniciales: ProveedorCondicionPagoRow[]) {
  const [condiciones, setCondiciones] = useState(iniciales)
  const porProveedor = useMemo(
    () => new Map(condiciones.map((c) => [c.id_proveedor, c])),
    [condiciones],
  )

  /** Devuelve la fila agregada: el estado recién se ve en el próximo render. */
  function agregar(idProveedor: string, habitual: CondicionHabitual | null) {
    if (!habitual) return undefined
    const fila: ProveedorCondicionPagoRow = {
      id_proveedor: idProveedor,
      id_tenant: '',
      condicion_pago: habitual.condicion,
      plazo_dias: habitual.plazoDias,
      moneda: habitual.moneda,
      updated_at: '',
    }
    setCondiciones((prev) => [...prev, fila])
    return fila
  }

  return { porProveedor, agregar }
}
