import { convertirUsdEnArs } from '@/lib/cotizacion/convertir'

export interface AvisosCorreccionInput {
  camino: 'producto' | 'ingreso'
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
  /** True cuando el registro tenía moneda = 'USD' pero costo_original_usd nulo (REQ-CORR-07 N2). */
  usdSinOriginal?: boolean
}

export interface AvisosCorreccionResultado {
  equivalenteArs: number | null
  avisos: string[]
}

const fmtArs = new Intl.NumberFormat('es-AR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

/**
 * Arma los avisos de consecuencias antes de confirmar una corrección de costo
 * (REQ-CORR-05, REQ-CORR-07, DR-CORR-06).
 */
export function construirAvisosCorreccionCosto(
  input: AvisosCorreccionInput,
): AvisosCorreccionResultado {
  const avisos: string[] = []
  let equivalenteArs: number | null = null

  if (
    input.moneda === 'USD' &&
    input.cotizacionAplicada != null &&
    input.cotizacionAplicada > 0 &&
    input.montoNuevo != null &&
    Number.isFinite(input.montoNuevo) &&
    input.montoNuevo > 0
  ) {
    equivalenteArs = convertirUsdEnArs(input.montoNuevo, input.cotizacionAplicada)
    avisos.push(
      `Equivalente en pesos: $${fmtArs.format(equivalenteArs)} (cotización $${fmtArs.format(input.cotizacionAplicada)}).`,
    )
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

  return { equivalenteArs, avisos }
}
