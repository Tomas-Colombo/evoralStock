import type {
  CargoImputadoProveedor,
  EstadoCargoProveedor,
} from '@/lib/types/cuenta-corriente'

export const ESTADO_CARGO_LABEL: Record<EstadoCargoProveedor, string> = {
  pagado: 'Pagado',
  parcial: 'Parcial',
  vencido: 'Vencido',
  pendiente: 'Pendiente',
  sin_vencimiento: 'Sin vencimiento',
  falta_costo: 'Falta cargar el costo',
}

/**
 * Determina el estado visual de un cargo imputado (REQ-CCP-12).
 */
export function estadoCargoProveedor(
  cargo: Pick<CargoImputadoProveedor, 'resta' | 'pagado' | 'vencido' | 'fecha_vencimiento'>,
): EstadoCargoProveedor {
  if (cargo.resta <= 0) return 'pagado'
  if (cargo.vencido) return 'vencido'
  if (cargo.pagado > 0) return 'parcial'
  if (cargo.fecha_vencimiento == null) return 'sin_vencimiento'
  return 'pendiente'
}
