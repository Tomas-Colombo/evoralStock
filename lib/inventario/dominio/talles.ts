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
