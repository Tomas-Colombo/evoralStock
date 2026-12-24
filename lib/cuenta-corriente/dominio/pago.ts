import type { Moneda } from '@/lib/types/moneda'
import { redondearCentavos } from '@/lib/utils/redondeo'

export interface EntradaCalculoPago {
  monedaDeuda: Moneda
  monedaEntrega: Moneda
  montoEntrega: number
  cotizacion: number | null
}

export interface ResultadoCalculoPago {
  montoAplicado: number
  montoArs: number
}

/**
 * Vista previa de lo aplicado a la deuda y equivalente en pesos (REQ-CCP-07).
 * La base calcula y manda; este helper existe solo para la vista previa de UI
 * y su paridad con Postgres se verifica en tests.
 */
export function calcularAplicacionPago({
  monedaDeuda,
  monedaEntrega,
  montoEntrega,
  cotizacion,
}: EntradaCalculoPago): ResultadoCalculoPago {
  const monto = redondearCentavos(montoEntrega)
  if (monto <= 0) {
    return { montoAplicado: 0, montoArs: 0 }
  }

  if (monedaDeuda === 'ARS' && monedaEntrega === 'ARS') {
    return { montoAplicado: monto, montoArs: monto }
  }

  if (cotizacion == null || !Number.isFinite(cotizacion) || cotizacion <= 0) {
    return { montoAplicado: 0, montoArs: 0 }
  }

  if (monedaDeuda === 'USD' && monedaEntrega === 'ARS') {
    return {
      montoAplicado: redondearCentavos(monto / cotizacion),
      montoArs: monto,
    }
  }

  if (monedaDeuda === 'USD' && monedaEntrega === 'USD') {
    return {
      montoAplicado: monto,
      montoArs: redondearCentavos(monto * cotizacion),
    }
  }

  // ARS / USD
  const enPesos = redondearCentavos(monto * cotizacion)
  return {
    montoAplicado: enPesos,
    montoArs: enPesos,
  }
}
