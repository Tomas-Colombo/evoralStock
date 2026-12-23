import { describe, expect, it } from 'vitest'
import type { ItemProductoRow } from '@/lib/types/inventario'
import {
  agruparPorTalle,
  construirBreakdownTalles,
  diaRelevante,
  esImprimible,
  fechaRelevante,
} from './ficha-producto'

function item(overrides: Partial<ItemProductoRow> = {}): ItemProductoRow {
  return {
    id_item: 'it-1',
    id_tenant: 't-1',
    id_producto: 'p-1',
    id_ingreso: null,
    id_ingreso_detalle: null,
    qr_code: 'QR-1',
    codigo_ean: '123456',
    talle: 'M',
    estado_item: 'disponible',
    costo_ingreso: null,
    tipo_ingreso: 'compra',
    fecha_ingreso: '2026-08-01T10:00:00Z',
    fecha_venta: null,
    fecha_devolucion: null,
    created_at: '2026-08-01T10:00:00Z',
    updated_at: '2026-08-02T10:00:00Z',
    ...overrides,
  }
}

describe('ficha-producto', () => {
  it('esImprimible solo incluye disponibles y opcionalmente reservados', () => {
    expect(esImprimible('disponible', false)).toBe(true)
    expect(esImprimible('reservado', false)).toBe(false)
    expect(esImprimible('reservado', true)).toBe(true)
    expect(esImprimible('vendido', true)).toBe(false)
  })

  it('fechaRelevante elige la fecha del último movimiento según estado', () => {
    expect(fechaRelevante(item({ estado_item: 'vendido', fecha_venta: '2026-08-10' }))).toBe('2026-08-10')
    expect(fechaRelevante(item({ estado_item: 'devuelto', fecha_devolucion: '2026-08-11' }))).toBe('2026-08-11')
    expect(fechaRelevante(item({ estado_item: 'baja', updated_at: '2026-08-12' }))).toBe('2026-08-12')
    expect(fechaRelevante(item({ estado_item: 'disponible', fecha_ingreso: '2026-08-01' }))).toBe('2026-08-01')
  })

  it('diaRelevante usa el día de Argentina para lo vendido de noche', () => {
    // 22:30 del 10/08 en Argentina = 01:30 UTC del 11/08.
    expect(diaRelevante(item({ estado_item: 'vendido', fecha_venta: '2026-08-11T01:30:00Z' }))).toBe('2026-08-10')
  })

  it('agruparPorTalle y construirBreakdownTalles respetan orden de categoría, históricos y Sin talle al final', () => {
    const items = [
      item({ id_item: '1', talle: null, estado_item: 'disponible' }),
      item({ id_item: '2', talle: 'XL', estado_item: 'vendido' }),
      item({ id_item: '3', talle: 'S', estado_item: 'disponible' }),
      item({ id_item: '4', talle: 'L', estado_item: 'disponible' }),
    ]
    expect(agruparPorTalle(items).size).toBe(4)
    const breakdown = construirBreakdownTalles(items, ['L', 'S'])
    expect(breakdown.map((b) => b.label)).toEqual(['L', 'S', 'XL', 'Sin talle'])
  })
})
