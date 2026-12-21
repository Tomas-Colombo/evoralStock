import type { FinanzasFlujoRow } from '@/lib/types/reportes'

/**
 * Devuelve el flujo neto sumándole los gastos operativos cuando el usuario no
 * tiene permiso para ver Gastos. Si `flujo_neto` es null (sin permiso de
 * costos), preserva null para no inventar un total parcial.
 */
export function flujoAntesDeGastos(
  flujo: Pick<FinanzasFlujoRow, 'flujo_neto' | 'gastos'>,
): number | null {
  if (flujo.flujo_neto == null) return null
  return flujo.flujo_neto + flujo.gastos
}
