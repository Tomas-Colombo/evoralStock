import type { CategoriaGastoStatus } from '@/lib/types/rendiciones'

export type EstadoPresupuesto = Pick<
  CategoriaGastoStatus,
  'presupuesto_mensual' | 'gastado_mes' | 'gastado_pct' | 'restante' | 'sin_control' | 'alerta'
>

/**
 * Evalúa el consumo del presupuesto mensual de una categoría de gasto.
 *   - Sin presupuesto (`null`): `sin_control`
 *   - ≥ 100% (o presupuesto 0 con gasto > 0): `excedido`
 *   - ≥ 80%: `cerca`
 *   - < 80%: `ok`
 */
export function evaluarPresupuesto(
  gastado: number,
  presupuesto: number | null,
): EstadoPresupuesto {
  if (presupuesto == null) {
    return {
      presupuesto_mensual: null,
      gastado_mes: Number(gastado.toFixed(2)),
      gastado_pct: null,
      restante: null,
      sin_control: true,
      alerta: 'sin_control',
    }
  }
  const pct = presupuesto === 0 ? (gastado > 0 ? 999 : 0) : (gastado / presupuesto) * 100
  const restante = presupuesto - gastado
  const alerta: CategoriaGastoStatus['alerta'] =
    pct >= 100 ? 'excedido' : pct >= 80 ? 'cerca' : 'ok'
  return {
    presupuesto_mensual: presupuesto,
    gastado_mes: Number(gastado.toFixed(2)),
    gastado_pct: Number(pct.toFixed(1)),
    restante: Number(restante.toFixed(2)),
    sin_control: false,
    alerta,
  }
}
