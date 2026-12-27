export type TipoMovimientoFiltro = 'todos' | 'devolucion' | 'cambio'

export const OPCIONES_TIPO_MOVIMIENTO: Array<{ value: TipoMovimientoFiltro; label: string }> = [
  { value: 'todos', label: 'Todos' },
  { value: 'devolucion', label: 'Devoluciones' },
  { value: 'cambio', label: 'Cambios' },
]

/** Cualquier valor desconocido de la URL muestra todo, nunca una lista vacía. */
export function resolverTipoMovimiento(valor: string | undefined): TipoMovimientoFiltro {
  return valor === 'devolucion' || valor === 'cambio' ? valor : 'todos'
}
