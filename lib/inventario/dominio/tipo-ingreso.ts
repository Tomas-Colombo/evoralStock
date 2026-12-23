import type { TipoIngreso, TipoProveedor } from '@/lib/types/inventario'

/**
 * Deduce el tipo de ingreso del stock inicial a partir del tipo de proveedor
 * y de si la capacidad de consignación está habilitada en el tenant.
 */
export function tipoIngresoDeProveedor(
  tipoProveedor: TipoProveedor,
  consignacionHabilitada: boolean,
): TipoIngreso {
  return tipoProveedor === 'consignatario' && consignacionHabilitada
    ? 'consignacion'
    : 'compra'
}
