/** Normaliza talles: trim, saca vacíos y duplicados (case-insensitive). */
export function normalizarTalles(talles?: string[] | null): string[] {
  if (!talles) return []
  const vistos = new Set<string>()
  const out: string[] = []
  for (const t of talles) {
    const v = t.trim()
    if (!v) continue
    const k = v.toLowerCase()
    if (vistos.has(k)) continue
    vistos.add(k)
    out.push(v)
  }
  return out
}

export type LineaTalle = {
  talle: string | null
  cantidad: number
}

export type BorradorTalle = {
  talle: string | null
  cantidad: string
}

/**
 * Un borrador de talle está pendiente de agregar si el usuario tocó talle o
 * cantidad, la cantidad es mayor a 0 y todavía queda cupo en la línea.
 */
export function esBorradorTallePendiente(
  borrador: BorradorTalle | null,
  tallesCargados: readonly LineaTalle[],
  max?: number,
): boolean {
  if (!borrador) return false
  const cant = Math.floor(Number(borrador.cantidad || 0))
  if (!Number.isFinite(cant) || cant <= 0) return false
  if (max != null) {
    const total = tallesCargados.reduce((a, l) => a + l.cantidad, 0)
    if (max - total <= 0) return false
  }
  return true
}
