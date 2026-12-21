export type EstadoActivoFiltro = 'activos' | 'baja' | 'todos'

export const OPCIONES_ESTADO_ACTIVO: Array<{ value: EstadoActivoFiltro; label: string }> = [
  { value: 'activos', label: 'Activos' },
  { value: 'baja', label: 'De baja' },
  { value: 'todos', label: 'Todos' },
]

/**
 * Normaliza el query param `?estado=` de listados con baja lógica.
 * Sin parámetro o con un valor inválido vuelve a `'activos'`.
 */
export function parsearEstadoActivo(valor?: string | null): EstadoActivoFiltro {
  if (valor === 'baja' || valor === 'todos') return valor
  return 'activos'
}
