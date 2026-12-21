import { convertirUsdEnArs } from '@/lib/cotizacion/convertir'
import type { CostoProductoVigente } from '@/lib/types/inventario'

export function redondearCosto(costo: number): number {
  return Math.round(costo * 100) / 100
}

export type CostoProductoUsdConOriginal = CostoProductoVigente & {
  moneda: 'USD'
  costoOriginalUsd: number
  cotizacionAplicada: number
}

export function esUsdConOriginal(
  vigente: CostoProductoVigente | null | undefined,
): vigente is CostoProductoUsdConOriginal {
  return (
    vigente != null &&
    vigente.moneda === 'USD' &&
    vigente.costoOriginalUsd != null &&
    vigente.cotizacionAplicada != null
  )
}

export type PayloadCorreccionProducto =
  | {
      costo: number
      moneda: 'ARS'
    }
  | {
      costo: number
      moneda: 'USD'
      costoOriginalUsd: number
      cotizacionAplicada: number
      cotizacionFechaValor: string | null
    }

export type ResultadoCorreccionProducto =
  | { ok: true; costo: PayloadCorreccionProducto }
  | { ok: false; reason: 'costo-sin-cambios' | 'costo-invalido' }

/**
 * Resuelve la corrección del costo vigente de un producto (camino A, REQ-CORR-01 y REQ-CORR-07).
 * Compara en la moneda original cuando corresponde y no incluye claves USD en ARS.
 */
export function resolverCorreccionProducto(
  vigente: CostoProductoVigente | null,
  monto: number,
): ResultadoCorreccionProducto {
  const montoRedondeado = redondearCosto(monto)
  if (!Number.isFinite(montoRedondeado) || montoRedondeado <= 0) {
    return { ok: false, reason: 'costo-invalido' }
  }

  if (esUsdConOriginal(vigente)) {
    if (montoRedondeado === redondearCosto(vigente.costoOriginalUsd)) {
      return { ok: false, reason: 'costo-sin-cambios' }
    }
    const costoArs = convertirUsdEnArs(montoRedondeado, vigente.cotizacionAplicada)
    if (costoArs <= 0) {
      return { ok: false, reason: 'costo-invalido' }
    }
    return {
      ok: true,
      costo: {
        costo: costoArs,
        moneda: 'USD',
        costoOriginalUsd: montoRedondeado,
        cotizacionAplicada: vigente.cotizacionAplicada,
        cotizacionFechaValor: vigente.cotizacionFechaValor,
      },
    }
  }

  if (vigente && montoRedondeado === redondearCosto(vigente.costo)) {
    return { ok: false, reason: 'costo-sin-cambios' }
  }
  return {
    ok: true,
    costo: {
      costo: montoRedondeado,
      moneda: 'ARS',
    },
  }
}

/**
 * Devuelve la corrección más reciente (mayor `created_at`), o `null` si no hay.
 * No muta el array recibido.
 */
export function ultimaCorreccion<T extends { created_at: string }>(
  correcciones: readonly T[] | null | undefined,
): T | null {
  if (!correcciones || correcciones.length === 0) return null
  let ultima = correcciones[0]
  for (let i = 1; i < correcciones.length; i++) {
    if (correcciones[i].created_at > ultima.created_at) {
      ultima = correcciones[i]
    }
  }
  return ultima
}

/**
 * Costo vigente de una línea de ingreso (REQ-CORR-04): vale el último corregido;
 * si no hay, el original. Si el original es `null` (costo pendiente), siempre `null`.
 */
export function costoVigenteDeLinea(
  original: number | null | undefined,
  corregido: number | null | undefined,
): number | null {
  if (original == null) return null
  return corregido ?? original
}

export interface AvisosCorreccionInput {
  camino: 'producto' | 'ingreso'
  tipoIngreso?: 'compra' | 'consignacion'
  unidadesACambiar: number
  unidadesVendidas: number
  /** Solo camino 'producto': unidades en consignación que no cambian desde la ficha. */
  unidadesConsignacion?: number
  /** Solo camino 'ingreso': cantidad de talles/líneas que se corrigen juntas. */
  lineasEnIngreso?: number
  actualizaPrecioDesactualizado: boolean
  moneda: 'ARS' | 'USD'
  montoNuevo?: number | null
  cotizacionAplicada?: number | null
  /** Cotización vigente del producto (solo si difiere de la del ingreso en camino 'ingreso', G7). */
  cotizacionProducto?: number | null
  /** True cuando el registro tenía moneda = 'USD' pero costo_original_usd nulo (REQ-CORR-07 N2). */
  usdSinOriginal?: boolean
}

export interface AvisosCorreccionResultado {
  equivalenteArs: number | null
  equivalenteArsProducto: number | null
  avisos: string[]
}

const fmtArs = new Intl.NumberFormat('es-AR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

/**
 * Arma los avisos de consecuencias antes de confirmar una corrección de costo
 * (REQ-CORR-05, REQ-CORR-07, DR-CORR-06, G7).
 */
export function construirAvisosCorreccionCosto(
  input: AvisosCorreccionInput,
): AvisosCorreccionResultado {
  const avisos: string[] = []
  let equivalenteArs: number | null = null
  let equivalenteArsProducto: number | null = null

  const hayCotizProductoDistinta =
    input.camino === 'ingreso' &&
    input.actualizaPrecioDesactualizado &&
    input.moneda === 'USD' &&
    input.cotizacionAplicada != null &&
    input.cotizacionAplicada > 0 &&
    input.cotizacionProducto != null &&
    input.cotizacionProducto > 0 &&
    input.cotizacionProducto !== input.cotizacionAplicada

  if (
    input.moneda === 'USD' &&
    input.cotizacionAplicada != null &&
    input.cotizacionAplicada > 0 &&
    input.montoNuevo != null &&
    Number.isFinite(input.montoNuevo) &&
    input.montoNuevo > 0
  ) {
    equivalenteArs = convertirUsdEnArs(input.montoNuevo, input.cotizacionAplicada)
    if (hayCotizProductoDistinta) {
      equivalenteArsProducto = convertirUsdEnArs(input.montoNuevo, input.cotizacionProducto!)
      avisos.push(
        `Equivalente en pesos — registro del ingreso: $${fmtArs.format(equivalenteArs)} (cotización $${fmtArs.format(input.cotizacionAplicada)}); costo del producto: $${fmtArs.format(equivalenteArsProducto)} (cotización $${fmtArs.format(input.cotizacionProducto!)}).`,
      )
    } else {
      avisos.push(
        `Equivalente en pesos: $${fmtArs.format(equivalenteArs)} (cotización $${fmtArs.format(input.cotizacionAplicada)}).`,
      )
    }
  }

  if (input.usdSinOriginal) {
    avisos.push(
      'Este costo se registró en dólares sin monto original; la corrección se carga en pesos.',
    )
  }

  if (input.camino === 'ingreso' && input.lineasEnIngreso != null && input.lineasEnIngreso > 1) {
    avisos.push(
      `Se corrigen las ${input.lineasEnIngreso} líneas (talles) de este producto en el ingreso.`,
    )
  }

  // REQ-CORR-05 N1: 0 unidades a cambiar se informa explícitamente, nunca se oculta.
  if (input.unidadesACambiar === 0) {
    avisos.push('0 unidades sin vender cambian de costo.')
  } else if (hayCotizProductoDistinta && equivalenteArs != null && equivalenteArsProducto != null) {
    const montoUnidades =
      input.tipoIngreso === 'compra' ? equivalenteArsProducto : equivalenteArs
    avisos.push(
      input.unidadesACambiar === 1
        ? `1 unidad sin vender cambia su costo a $${fmtArs.format(montoUnidades)}.`
        : `${input.unidadesACambiar} unidades sin vender cambian su costo a $${fmtArs.format(montoUnidades)}.`,
    )
  } else if (input.unidadesACambiar === 1) {
    avisos.push('1 unidad sin vender cambia su costo.')
  } else {
    avisos.push(`${input.unidadesACambiar} unidades sin vender cambian su costo.`)
  }

  if (input.unidadesVendidas === 1) {
    avisos.push('1 unidad ya vendida conserva el costo anterior.')
  } else if (input.unidadesVendidas > 1) {
    avisos.push(`${input.unidadesVendidas} unidades ya vendidas conservan el costo anterior.`)
  }

  if (input.camino === 'producto' && input.unidadesConsignacion && input.unidadesConsignacion > 0) {
    if (input.unidadesConsignacion === 1) {
      avisos.push('1 unidad en consignación no cambia; corregila desde su ingreso.')
    } else {
      avisos.push(
        `${input.unidadesConsignacion} unidades en consignación no cambian; corregilas desde su ingreso.`,
      )
    }
  }

  if (input.actualizaPrecioDesactualizado) {
    avisos.push(
      'El precio de venta va a quedar desactualizado hasta que lo apliques desde Control de precios.',
    )
  }

  return { equivalenteArs, equivalenteArsProducto, avisos }
}
