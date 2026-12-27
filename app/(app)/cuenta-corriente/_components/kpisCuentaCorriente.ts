import type { BandKpi } from '@/components/shell/PageBand'
import type { ResumenCuentaCorrienteMoneda } from '@/lib/types/cuenta-corriente'
import { MONEDA_LABEL } from '@/lib/types/moneda'
import { formatearMontoMoneda } from '@/lib/utils/moneda'

const SIN_MOVIMIENTOS: ResumenCuentaCorrienteMoneda[] = [
  { moneda: 'ARS', saldo: 0, vencido: 0, sin_valorizar: 0 },
]

/**
 * KPIs de la franja: saldo y vencido por moneda, porque pesos y dólares nunca
 * se suman. Los comparten el listado y la cuenta de un proveedor.
 */
export function kpisCuentaCorriente(resumen: ResumenCuentaCorrienteMoneda[]): BandKpi[] {
  return (resumen.length > 0 ? resumen : SIN_MOVIMIENTOS).flatMap((r) => {
    const notas = [
      r.saldo < 0 ? 'A favor' : null,
      r.sin_valorizar > 0
        ? `${r.sin_valorizar} ${r.sin_valorizar === 1 ? 'ingreso' : 'ingresos'} sin valorizar`
        : null,
    ].filter(Boolean)
    return [
      {
        label: `Saldo ${MONEDA_LABEL[r.moneda]}`,
        value: formatearMontoMoneda(r.saldo, r.moneda),
        sub: notas.length > 0 ? notas.join(' · ') : undefined,
      },
      {
        label: `Vencido ${MONEDA_LABEL[r.moneda]}`,
        value: formatearMontoMoneda(r.vencido, r.moneda),
        tone: r.vencido > 0 ? ('warn' as const) : ('default' as const),
      },
    ]
  })
}
