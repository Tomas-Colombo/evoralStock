import type { TipoRegla, TipoValorRegla } from '@/lib/types/precios'

const redondear = (n: number, decimales: number) => {
  const f = 10 ** decimales
  return Math.round(n * f) / f
}

/**
 * Precio que deja la regla sobre un producto, con la misma fórmula que
 * `sp_control_de_precios`: el margen va sobre el costo y el descuento sobre
 * el precio de venta. `valor` es fracción en porcentaje (0.15 = 15%).
 */
export function precioConRegla(input: {
  tipoRegla: TipoRegla
  tipoValor: TipoValorRegla
  valor: number
  costo: number | null
  precio: number | null
}): number | null {
  const { tipoRegla, tipoValor, valor, costo, precio } = input
  if (!isFinite(valor) || valor <= 0) return null
  if (tipoRegla === 'margen') {
    if (costo == null) return null
    return redondear(tipoValor === 'porcentaje' ? costo * (1 + valor) : costo + valor, 2)
  }
  if (tipoRegla === 'descuento') {
    if (precio == null) return null
    return redondear(tipoValor === 'porcentaje' ? precio * (1 - valor) : precio - valor, 2)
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
  return monto != null && monto > 0 ? redondear(monto, 2) : null
}
