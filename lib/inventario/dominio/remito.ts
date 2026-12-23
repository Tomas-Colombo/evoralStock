/**
 * Formatea el número de remito agregando " · parte N" cuando N > 1.
 * Devuelve `null` si no hay número de remito.
 */
export function formatearRemitoConParte(
  numeroRemito: string | null | undefined,
  numeroParte?: number | null,
): string | null {
  if (!numeroRemito) return null
  if (numeroParte != null && numeroParte > 1) {
    return `${numeroRemito} · parte ${numeroParte}`
  }
  return numeroRemito
}
