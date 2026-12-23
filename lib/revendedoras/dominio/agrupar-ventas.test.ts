import { describe, expect, it } from 'vitest'
import type { RvpMisVentasRow } from '@/lib/types/revendedoras'
import { agruparVentas } from './agrupar-ventas'

function fila(overrides: Partial<RvpMisVentasRow> & { id_venta: string; id_detalle_venta: string }): RvpMisVentasRow {
  return {
    fecha_venta: '2026-08-10',
    estado_venta: 'registrada',
    liquidada: true,
    fecha_liquidacion: null,
    descripcion: 'Remera',
    talle: 'M',
    precio_venta: 10000,
    comision_liquidada: 1500,
    comision_estimada: 0,
    comision_total: 1500,
    contacto_nombre: 'Ana',
    contacto_telefono: null,
    ...overrides,
  }
}

describe('agruparVentas', () => {
  it('agrupa artículos por id_venta y suma totales y comisiones', () => {
    const res = agruparVentas([
      fila({ id_venta: 'v-1', id_detalle_venta: 'd-1', precio_venta: 10000, comision_total: 1500, liquidada: true }),
      fila({ id_venta: 'v-1', id_detalle_venta: 'd-2', precio_venta: 5000, comision_total: 750, liquidada: false }),
      fila({ id_venta: 'v-2', id_detalle_venta: 'd-3', precio_venta: 8000, comision_total: 1200, liquidada: true }),
    ])
    expect(res).toHaveLength(2)
    expect(res[0].total).toBe(15000)
    expect(res[0].comision_total).toBe(2250)
    expect(res[0].liquidada).toBe(false)
    expect(res[0].articulos).toHaveLength(2)
    expect(res[1].total).toBe(8000)
    expect(res[1].liquidada).toBe(true)
  })
})
