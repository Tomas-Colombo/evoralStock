import type { CodigoResuelto } from '@/lib/types/inventario'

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

const PREFIJO_NUMERO_VENTA_RE = /^(?:#|n[°º]|nro\.?)\s*(\d+)$/i
const DIGITOS_VENTA_RE = /^\d+$/

/**
 * Interpreta un texto de búsqueda como número corrido de venta:
 * `"7"`, `"#7"`, `"N° 7"`, `"Nº7"`, `"nro 7"`.
 * Tope 9 dígitos (`<= 999_999_999`) para no desbordar `integer` en Postgres.
 * Cualquier otra entrada (0, negativos, 10+ dígitos, texto) devuelve `null`.
 */
export function parsearNumeroVentaBusqueda(raw: string): number | null {
  const limpio = raw.trim()
  if (!limpio) return null

  let digitos: string | undefined
  if (DIGITOS_VENTA_RE.test(limpio)) {
    digitos = limpio
  } else {
    const match = PREFIJO_NUMERO_VENTA_RE.exec(limpio)
    digitos = match?.[1]
  }

  if (!digitos || digitos.length > 9) return null
  const numero = Number(digitos)
  if (!Number.isSafeInteger(numero) || numero <= 0) return null
  return numero
}

/**
 * Une los resultados de las búsquedas que corren en paralelo para un mismo
 * texto (N°/cliente y código): sin repetir ventas, con coincidencias exactas
 * prioritarias primeras (nunca desplazadas por el tope) y el resto ordenado
 * por fecha descendente.
 */
export function combinarResultadosBusqueda<T extends { id_venta: string; fecha: string }>(
  grupos: T[][],
  limite: number,
  prioritarios: T[] = [],
): T[] {
  const vistos = new Set<string>(prioritarios.map((v) => v.id_venta))
  const resto = new Map<string, T>()
  for (const venta of grupos.flat()) {
    if (!vistos.has(venta.id_venta) && !resto.has(venta.id_venta)) {
      resto.set(venta.id_venta, venta)
    }
  }
  const ordenados = [...resto.values()]
    .sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0))
    .slice(0, Math.max(0, limite - prioritarios.length))
  return [...prioritarios, ...ordenados]
}
