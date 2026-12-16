import type { AlcanceRegla } from '@/lib/types/precios'

/** Mismo orden que `resolver_regla_margen` (00178). */
const ESPECIFICIDAD: Record<AlcanceRegla, number> = {
  producto: 4,
  categoria: 3,
  proveedor: 2,
  global: 1,
}

export interface ReglaVigente {
  id: string
  nombre: string
  alcance: AlcanceRegla
}

export interface ProductoConReglaMargen {
  id: string
  idCategoria: string | null
  /** Regla de margen que hoy resuelve el producto (null si ninguna). */
  idReglaMargen: string | null
}

export interface Conflicto {
  regla: ReglaVigente
  productos: number
}

/**
 * Qué reglas de margen vigentes reemplaza una regla nueva y cuáles le siguen
 * ganando, producto por producto, contra la regla que hoy resuelve cada uno.
 * La nueva le gana a la de menor especificidad y a la del mismo alcance (es la
 * última creada); pierde contra la de mayor especificidad.
 *
 * Por proveedor devuelve null: el proveedor de un producto sale del último
 * ingreso y la pantalla no lo tiene, así que no se puede saber qué productos
 * alcanza antes de crearla.
 */
export function conflictosDeReglaMargen(input: {
  alcance: AlcanceRegla
  /** id de producto o categoría según el alcance; ignorado en global. */
  idObjetivo: string
  productos: ProductoConReglaMargen[]
  reglas: ReglaVigente[]
}): { pisa: Conflicto[]; laPisan: Conflicto[] } | null {
  const { alcance, idObjetivo, productos, reglas } = input
  if (alcance === 'proveedor') return null

  const alcanzados = productos.filter((p) =>
    alcance === 'producto'
      ? p.id === idObjetivo
      : alcance === 'categoria'
        ? idObjetivo !== '' && p.idCategoria === idObjetivo
        : true,
  )

  const porId = new Map(reglas.map((r) => [r.id, r]))
  const pisa = new Map<string, Conflicto>()
  const laPisan = new Map<string, Conflicto>()
  for (const p of alcanzados) {
    const actual = p.idReglaMargen ? porId.get(p.idReglaMargen) : undefined
    if (!actual) continue
    const destino =
      ESPECIFICIDAD[alcance] >= ESPECIFICIDAD[actual.alcance] ? pisa : laPisan
    const c = destino.get(actual.id) ?? { regla: actual, productos: 0 }
    c.productos++
    destino.set(actual.id, c)
  }

  const ordenar = (m: Map<string, Conflicto>) =>
    [...m.values()].sort((a, b) => b.productos - a.productos)
  return { pisa: ordenar(pisa), laPisan: ordenar(laPisan) }
}
