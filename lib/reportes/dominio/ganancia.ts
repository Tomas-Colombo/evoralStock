import type { FinanzasResultadosRow } from '@/lib/types/reportes'

export interface CostoVenta {
  concepto: string
  explicacion: string
  monto: number
}

/**
 * Lo que se resta entre la ganancia sobre ventas y la final, además de los
 * gastos. Sin estas filas el cuadro no cerraba: se descontaban sin mostrarse.
 */
export function otrosCostos(
  r: Pick<
    FinanzasResultadosRow,
    'costo_cobro' | 'incobrables' | 'bajas_inventario' | 'comision_liquidada'
  >,
): CostoVenta[] {
  return [
    {
      concepto: 'Menos costos de cobro',
      explicacion: 'Lo que retienen tarjetas y billeteras',
      monto: r.costo_cobro,
    },
    {
      concepto: 'Menos comisiones',
      explicacion: 'Comisiones liquidadas a revendedores',
      monto: r.comision_liquidada,
    },
    {
      concepto: 'Menos incobrables',
      explicacion: 'Cuotas que diste por perdidas',
      monto: r.incobrables,
    },
    {
      concepto: 'Menos pérdidas de stock',
      explicacion: 'Costo de las prendas dadas de baja',
      monto: r.bajas_inventario ?? 0,
    },
  ].filter((c) => c.monto !== 0)
}

/** Ganancia con todos los costos menos los gastos. `null` = sin permiso de costos. */
export function gananciaAntesDeGastos(
  r: Pick<FinanzasResultadosRow, 'ganancia_final' | 'gastos'>,
): number | null {
  return r.ganancia_final == null ? null : r.ganancia_final + r.gastos
}
