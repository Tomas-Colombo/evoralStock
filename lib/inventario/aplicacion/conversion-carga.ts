import 'server-only'

import { getCotizacionVigente } from '@/lib/dal/precios/cotizacion'
import { convertirUsdEnArs } from '@/lib/cotizacion/convertir'

/**
 * Helper compartido para resolver cotización vigente y convertir líneas de carga en USD a ARS.
 * Mantiene una sola consulta de cotización por acción y propaga cotizacionDesactualizada.
 */
export async function resolverConversionCarga<T extends { costoUnitario?: number | null }>(
  moneda: string | undefined | null,
  lineas: T[],
): Promise<
  | {
      ok: true
      esUsd: boolean
      cotizacionValor: number | null
      cotizacionFechaValor: string | null
      cotizacionDesactualizada: boolean
      lineas: (T & { costoOriginalUsd?: number | null })[]
    }
  | { ok: false; reason: string }
> {
  const esUsd = moneda === 'USD'
  if (!esUsd) {
    return {
      ok: true,
      esUsd: false,
      cotizacionValor: null,
      cotizacionFechaValor: null,
      cotizacionDesactualizada: false,
      lineas,
    }
  }

  try {
    const cot = await getCotizacionVigente()
    if (!cot || !cot.valor || cot.valor <= 0 || !cot.fechaValor) {
      return { ok: false, reason: 'sin-cotizacion-dolar' }
    }
    const lineasConvertidas = lineas.map((linea) => {
      const costoOriginal = linea.costoUnitario
      if (costoOriginal == null) {
        return {
          ...linea,
          costoUnitario: null,
          costoOriginalUsd: null,
        }
      }
      const costoArs = convertirUsdEnArs(costoOriginal, cot.valor)
      return {
        ...linea,
        costoUnitario: costoArs,
        costoOriginalUsd: costoOriginal,
      }
    })
    return {
      ok: true,
      esUsd: true,
      cotizacionValor: cot.valor,
      cotizacionFechaValor: cot.fechaValor,
      cotizacionDesactualizada: Boolean(cot.desactualizada),
      lineas: lineasConvertidas,
    }
  } catch (e) {
    const msg = (e as Error).message
    return { ok: false, reason: msg.includes('sin-cotizacion-dolar') ? 'sin-cotizacion-dolar' : msg }
  }
}
