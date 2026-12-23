import type { EstadoItem, ItemProductoRow } from '@/lib/types/inventario'
import { hoyISO } from '@/lib/utils/hoy'

export function esImprimible(estado: EstadoItem, incluirReservados: boolean): boolean {
  return estado === 'disponible' || (incluirReservados && estado === 'reservado')
}

/**
 * Fecha "relevante" del ítem para filtrar por período: la del último
 * movimiento significativo según su estado actual.
 */
export function fechaRelevante(it: ItemProductoRow): string | null {
  switch (it.estado_item) {
    case 'vendido':
      return it.fecha_venta ?? it.fecha_ingreso
    case 'devuelto':
    case 'devuelto_cliente':
      return it.fecha_devolucion ?? it.fecha_ingreso
    case 'baja':
      return it.updated_at
    default:
      return it.fecha_ingreso
  }
}

/**
 * Día calendario del comercio de `fechaRelevante`. Cortar el string ISO daba el
 * día UTC: lo vendido después de las 21 caía en el día siguiente del filtro.
 */
export function diaRelevante(it: ItemProductoRow): string | null {
  const f = fechaRelevante(it)
  return f ? hoyISO(new Date(f)) : null
}

/** Cuenta por (talle, estado) — talle null se agrupa como "__sin__". */
export function agruparPorTalle(items: readonly ItemProductoRow[]) {
  const map = new Map<string, Record<EstadoItem, number>>()
  for (const it of items) {
    const clave = it.talle ?? '__sin__'
    if (!map.has(clave)) {
      map.set(clave, {
        disponible: 0,
        reservado: 0,
        vendido: 0,
        devuelto: 0,
        devuelto_cliente: 0,
        baja: 0,
        en_revendedora: 0,
      })
    }
    map.get(clave)![it.estado_item] += 1
  }
  return map
}

export interface FilaBreakdownTalle {
  talle: string
  label: string
  counts: Record<EstadoItem, number>
}

/**
 * Construye el breakdown por talle en orden estable: los talles de la
 * categoría primero (según su orden), luego cualquier otro talle histórico
 * ordenado alfabéticamente, y "Sin talle" al final.
 */
export function construirBreakdownTalles(
  items: readonly ItemProductoRow[],
  tallesCategoria: readonly string[] = [],
): FilaBreakdownTalle[] {
  const grupos = agruparPorTalle(items)
  const claves = Array.from(grupos.keys())
  const ordenadas = [
    ...tallesCategoria.filter((t) => claves.includes(t)),
    ...claves.filter((k) => k !== '__sin__' && !tallesCategoria.includes(k)).sort(),
    ...(claves.includes('__sin__') ? ['__sin__'] : []),
  ]
  return ordenadas.map((k) => ({
    talle: k,
    label: k === '__sin__' ? 'Sin talle' : k,
    counts: grupos.get(k)!,
  }))
}
