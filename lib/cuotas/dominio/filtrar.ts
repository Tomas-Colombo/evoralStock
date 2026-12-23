import type { EstadoCuota, FiltroEstadoCuotas } from '@/lib/types/ventas'

export interface CuotaFiltrable {
  estado: EstadoCuota
  fecha_vencimiento: string
}

export function esDeuda(e: EstadoCuota | string): boolean {
  return e === 'pendiente' || e === 'parcial'
}

/**
 * Filtra las cuotas en la ficha del cliente según el selector de estado.
 * `'todas'` excluye las `'anulada'` (las anuladas se ven en el detalle de la venta).
 */
export function coincide(c: CuotaFiltrable, f: FiltroEstadoCuotas, hoy: string): boolean {
  switch (f) {
    case 'todas':
      return c.estado !== 'anulada'
    case 'con_deuda':
      return esDeuda(c.estado)
    case 'vencidas':
      return esDeuda(c.estado) && c.fecha_vencimiento < hoy
    case 'vence_este_mes':
      return esDeuda(c.estado) && c.fecha_vencimiento.slice(0, 7) === hoy.slice(0, 7)
    case 'parciales':
      return c.estado === 'parcial'
    case 'pagadas':
      return c.estado === 'pagada'
    case 'incobrables':
      return c.estado === 'incobrable'
  }
}
