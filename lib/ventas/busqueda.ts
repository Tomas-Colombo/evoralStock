import type { CodigoResuelto } from '@/lib/dal/inventario/codigo'

/**
 * Escapa comodines de LIKE/ILIKE (`\`, `%`, `_`) en ese orden para que
 * entradas como `"%%%"` o `"___"` busquen esos caracteres literales y no
 * matcheen toda la tabla.
 */
export function escaparPatronIlike(texto: string): string {
  return texto
    .replace(/\\/g, '\\\\')
    .replace(/%/g, '\\%')
    .replace(/_/g, '\\_')
}

export type FiltroVentaProducto =
  | { tipo: 'item'; idItem: string }
  | { tipo: 'producto'; idProducto: string; talle?: string }

export type ResultadoResolucionCodigoVenta =
  | { ok: true; filtro: FiltroVentaProducto; etiqueta: string }
  | { ok: false; reason: 'item-not-found' }

/**
 * Traduce el resultado de `resolverCodigo` al filtro de búsqueda puntual de
 * ventas:
 *   - QR / EAN exacto → `idItem`
 *   - SKU con talle → `idProducto` + `talle`
 *   - SKU sin talle o nombre → `idProducto`
 *   - `null` → `item-not-found`
 */
export function codigoResueltoAFiltroVenta(
  resuelto: CodigoResuelto | null,
): ResultadoResolucionCodigoVenta {
  if (!resuelto) {
    return { ok: false, reason: 'item-not-found' }
  }
  if (resuelto.tipo === 'item') {
    return {
      ok: true,
      filtro: { tipo: 'item', idItem: resuelto.item.id_item },
      etiqueta: resuelto.item.qr_code,
    }
  }
  const talle = resuelto.talle?.trim() || undefined
  return {
    ok: true,
    filtro: {
      tipo: 'producto',
      idProducto: resuelto.producto.id_producto,
      ...(talle ? { talle } : {}),
    },
    etiqueta: talle ? `${resuelto.producto.nombre} (talle ${talle})` : resuelto.producto.nombre,
  }
}

/**
 * Une los resultados de las búsquedas que corren en paralelo para un mismo
 * texto (N°/cliente y código): sin repetir ventas, más nuevas primero y con el
 * mismo tope que cada búsqueda por separado.
 */
export function combinarResultadosBusqueda<T extends { id_venta: string; fecha: string }>(
  grupos: T[][],
  limite: number,
): T[] {
  const porId = new Map<string, T>()
  for (const venta of grupos.flat()) {
    if (!porId.has(venta.id_venta)) porId.set(venta.id_venta, venta)
  }
  return [...porId.values()]
    .sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0))
    .slice(0, limite)
}
