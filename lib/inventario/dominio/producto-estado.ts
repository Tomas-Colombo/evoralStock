export type EstadoProductoFiltro = 'activos' | 'baja' | 'todos'

/**
 * Normaliza el query param `?estado=` del listado de Inventario.
 * Sin parámetro o con un valor inválido vuelve a `'activos'`.
 */
export function parsearEstadoProducto(valor?: string | null): EstadoProductoFiltro {
  if (valor === 'baja' || valor === 'todos') return valor
  return 'activos'
}
