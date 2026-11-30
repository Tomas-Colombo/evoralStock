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
