import type { TipoRegla, TipoValorRegla } from '@/lib/types/precios'
import { porcentajeDe, redondearCentavos } from '@/lib/utils/redondeo'

/** Precio resultante de un descuento sobre el precio de venta (`valor` en fracción). */
export function precioConRegla(input: {
  tipoRegla: Extract<TipoRegla, 'descuento'>
  tipoValor: TipoValorRegla
  valor: number
  costo: number | null
  precio: number | null
}): number | null {
  const { tipoRegla, tipoValor, valor, precio } = input
  if (!isFinite(valor) || valor <= 0) return null
  if (tipoRegla === 'descuento') {
    if (precio == null) return null
    return tipoValor === 'porcentaje'
      ? redondearCentavos(precio - porcentajeDe(precio, valor * 100))
      : redondearCentavos(precio - valor)
  }
  return null
}

/**
 * Inversa del descuento: la clienta sabe a cuánto quiere vender y se guarda
 * como monto fijo para que el precio quede exacto. Null si no baja el precio.
 */
export function valorDesdePrecioFinal(input: {
  tipoRegla: Extract<TipoRegla, 'descuento'>
  costo: number | null
  precio: number | null
  precioFinal: number
}): number | null {
  const { tipoRegla, precio, precioFinal } = input
  if (!isFinite(precioFinal) || precioFinal <= 0) return null
  if (tipoRegla !== 'descuento' || precio == null) return null
  const monto = precio - precioFinal
  return monto > 0 ? redondearCentavos(monto) : null
}
