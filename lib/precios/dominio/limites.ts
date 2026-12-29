import type { TipoRegla } from '@/lib/types/precios'

/** Tope del porcentaje de una regla, en puntos (500 = 500 %). Solo ataja errores de tipeo. */
export function maxPorcentajeRegla(tipoRegla: TipoRegla): number {
  return tipoRegla === 'margen' ? 100_000 : 500
}
