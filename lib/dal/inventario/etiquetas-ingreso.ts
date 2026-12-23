import 'server-only'
import { createServerClient } from '@/lib/dal/supabase'
import {
  claveProductoTalle,
  type ConteoImprimiblesIngreso,
} from '@/lib/inventario/dominio/etiquetas'
import { ESTADOS_IMPRIMIBLES } from './item'

/**
 * Cuenta unidades imprimibles (`ESTADOS_IMPRIMIBLES`) de un ingreso agrupadas
 * por producto y por producto + talle en una sola fuente paginada de a 1000
 * filas para no truncar si PostgREST corta en `max_rows`.
 */
export async function getConteoImprimiblesPorIngreso(
  idIngreso: string,
): Promise<ConteoImprimiblesIngreso> {
  const supabase = await createServerClient()
  const porProducto: Record<string, number> = {}
  const porProductoTalle: Record<string, number> = {}
  let total = 0
  const PAGE = 1000
  let desde = 0

  while (true) {
    const { data, error } = await supabase
      .from('item_producto')
      .select('id_producto, talle')
      .eq('id_ingreso', idIngreso)
      .in('estado_item', [...ESTADOS_IMPRIMIBLES])
      .order('id_item', { ascending: true })
      .range(desde, desde + PAGE - 1)
    if (error) throw new Error(`getConteoImprimiblesPorIngreso: ${error.message}`)

    const rows = (data ?? []) as Array<{ id_producto: string; talle: string | null }>
    for (const r of rows) {
      total += 1
      porProducto[r.id_producto] = (porProducto[r.id_producto] ?? 0) + 1
      const k = claveProductoTalle(r.id_producto, r.talle)
      porProductoTalle[k] = (porProductoTalle[k] ?? 0) + 1
    }

    if (rows.length < PAGE) break
    desde += PAGE
  }

  return { total, porProducto, porProductoTalle }
}
