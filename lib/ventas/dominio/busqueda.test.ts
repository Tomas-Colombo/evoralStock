import { describe, expect, it } from 'vitest'
import type {
  CodigoResuelto,
  ItemProductoRow,
  ProductoRowConCategoria,
} from '@/lib/types/inventario'
import {
  codigoResueltoAFiltroVenta,
  combinarResultadosBusqueda,
  parsearNumeroVentaBusqueda,
} from './busqueda'

describe('codigoResueltoAFiltroVenta', () => {
  const itemStub = {
    id_item: '11111111-1111-4111-8111-111111111111',
    qr_code: 'QR-0001',
  } as ItemProductoRow

  const prodStub = {
    id_producto: '22222222-2222-4222-8222-222222222222',
    nombre: 'Remera básica',
  } as ProductoRowConCategoria

  it('devuelve item-not-found cuando el código no existe', () => {
    expect(codigoResueltoAFiltroVenta(null)).toEqual({ ok: false, reason: 'item-not-found' })
  })

  it('QR exacto resuelve a idItem', () => {
    const resuelto: CodigoResuelto = { tipo: 'item', item: itemStub }
    expect(codigoResueltoAFiltroVenta(resuelto)).toEqual({
      ok: true,
      filtro: { tipo: 'item', idItem: itemStub.id_item },
      etiqueta: 'QR-0001',
    })
  })

  it('SKU con talle resuelve a idProducto + talle', () => {
    const resuelto: CodigoResuelto = { tipo: 'producto', producto: prodStub, talle: 'M' }
    expect(codigoResueltoAFiltroVenta(resuelto)).toEqual({
      ok: true,
      filtro: { tipo: 'producto', idProducto: prodStub.id_producto, talle: 'M' },
      etiqueta: 'Remera básica (talle M)',
    })
  })

  it('SKU sin talle o nombre resuelve a idProducto sin talle', () => {
    const resuelto: CodigoResuelto = { tipo: 'producto', producto: prodStub, talle: null }
    expect(codigoResueltoAFiltroVenta(resuelto)).toEqual({
      ok: true,
      filtro: { tipo: 'producto', idProducto: prodStub.id_producto },
      etiqueta: 'Remera básica',
    })
  })
})

describe('combinarResultadosBusqueda', () => {
  const v = (id_venta: string, fecha: string) => ({ id_venta, fecha })

  it('no repite una venta que aparece en las dos búsquedas', () => {
    const r = combinarResultadosBusqueda(
      [[v('a', '2026-11-02')], [v('a', '2026-11-02'), v('b', '2026-11-01')]],
      20,
    )
    expect(r.map((x) => x.id_venta)).toEqual(['a', 'b'])
  })

  it('ordena por fecha descendente y respeta el tope', () => {
    const r = combinarResultadosBusqueda(
      [[v('vieja', '2026-01-01'), v('media', '2026-06-01')], [v('nueva', '2026-11-01')]],
      2,
    )
    expect(r.map((x) => x.id_venta)).toEqual(['nueva', 'media'])
  })

  it('ubica la coincidencia exacta primera y no la desplaza el tope', () => {
    const veinteMasNuevas = Array.from({ length: 20 }, (_, i) =>
      v(`n-${i}`, `2026-12-${String(20 - i).padStart(2, '0')}`),
    )
    const exactaVieja = v('exacta', '2020-01-01')
    const r = combinarResultadosBusqueda([veinteMasNuevas], 20, [exactaVieja])
    expect(r).toHaveLength(20)
    expect(r[0]?.id_venta).toBe('exacta')
  })
})

describe('parsearNumeroVentaBusqueda', () => {
  it.each([
    ['7', 7],
    ['#7', 7],
    ['N° 7', 7],
    ['Nº7', 7],
    ['nro 7', 7],
    ['  N° 125  ', 125],
    ['999999999', 999999999],
  ])('interpreta %s como %s', (entrada, esperado) => {
    expect(parsearNumeroVentaBusqueda(entrada)).toBe(esperado)
  })

  it.each([
    '',
    '   ',
    '0',
    '-7',
    '1000000000',
    '999999999999',
    'abc',
    'N° abc',
    '7a',
    'nro',
  ])('devuelve null para %s', (entrada) => {
    expect(parsearNumeroVentaBusqueda(entrada)).toBeNull()
  })
})
