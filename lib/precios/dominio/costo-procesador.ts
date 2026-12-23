import type { TipoValorRegla } from '@/lib/types/precios'

/**
 * Costo real del procesador en porcentaje, sumando el IVA sobre el arancel
 * (`arancel_pct * (1 + iva_arancel_pct / 100)`).
 */
export function costoRealProcesadorPct(arancelPct: number, ivaArancelPct: number): number {
  return arancelPct * (1 + ivaArancelPct / 100)
}

/**
 * Margen en puntos porcentuales de un recargo por cuotas frente al costo real
 * del procesador. Devuelve `null` si no hay arancel o el recargo es monto fijo.
 */
export function margenRecargoContraCosto(
  recargo: { tipo_valor: TipoValorRegla; valor: number },
  costoPct: number | null,
): number | null {
  if (costoPct === null || recargo.tipo_valor !== 'porcentaje') return null
  return recargo.valor - costoPct
}

/** Redondea un porcentaje a 3 decimales (`numeric(6,3)`) para mostrar en UI. */
export function redondearPorcentaje(n: number): number {
  return Math.round(n * 1000) / 1000
}
