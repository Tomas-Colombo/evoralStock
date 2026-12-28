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
 * Inversa de la regla: la clienta sabe a cuánto quiere vender. Se guarda
 * como monto fijo para que el precio quede exacto (en porcentaje, el
 * numeric(12,4) lo corre unos pesos). Null si el precio final no deja
 * margen (margen) o no baja el precio (descuento).
 */
export function valorDesdePrecioFinal(input: {
  tipoRegla: TipoRegla
  costo: number | null
  precio: number | null
  precioFinal: number
}): number | null {
  const { tipoRegla, costo, precio, precioFinal } = input
  if (!isFinite(precioFinal) || precioFinal <= 0) return null
  const monto =
    tipoRegla === 'margen'
      ? costo == null ? null : precioFinal - costo
      : tipoRegla === 'descuento'
        ? precio == null ? null : precio - precioFinal
        : null
  return monto != null && monto > 0 ? redondearCentavos(monto) : null
}
