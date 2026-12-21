import type { EstadoVenta } from '@/lib/types/ventas'

export type FiltroEstadoVenta = 'registradas' | 'anuladas' | 'todas'

const ESTADO_POR_FILTRO: Record<FiltroEstadoVenta, EstadoVenta | undefined> = {
  registradas: 'registrada',
  anuladas: 'anulada',
  todas: undefined,
}

export const OPCIONES_FILTRO_ESTADO: Array<{ value: FiltroEstadoVenta; label: string }> = [
  { value: 'registradas', label: 'Registradas' },
  { value: 'anuladas', label: 'Anuladas' },
  { value: 'todas', label: 'Todas' },
]

/**
 * Filtro `?estado=` de `/ventas` y `/api/ventas/export`. Sin param (o con uno
 * desconocido) oculta las anuladas: las ventas rehechas tapaban a las que valen.
 */
export function resolverFiltroEstado(param: string | null | undefined): {
  filtro: FiltroEstadoVenta
  estado: EstadoVenta | undefined
} {
  const filtro: FiltroEstadoVenta = param === 'anuladas' || param === 'todas' ? param : 'registradas'
  return { filtro, estado: ESTADO_POR_FILTRO[filtro] }
}
