import { describe, expect, it } from 'vitest'
import type { CodigoResuelto } from '@/lib/dal/inventario/codigo'
import type { ItemProductoRow } from '@/lib/types/inventario'
import type { ProductoRowConCategoria } from '@/lib/dal/inventario/producto'
import { codigoResueltoAFiltroVenta, escaparPatronIlike, combinarResultadosBusqueda } from './busqueda'

describe('escaparPatronIlike', () => {
  it('escapa porcentajes para que %%% no matchee todo', () => {
    expect(escaparPatronIlike('%%%')).toBe('\\%\\%\\%')
  })

  it('escapa guiones bajos', () => {
    expect(escaparPatronIlike('a_b')).toBe('a\\_b')
  })

  it('escapa barras invertidas antes que % y _', () => {
    expect(escaparPatronIlike('a\\%_b')).toBe('a\\\\\\%\\_b')
  })

  it('deja intacto un nombre normal', () => {
    expect(escaparPatronIlike('Ana Pérez')).toBe('Ana Pérez')
  })
})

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
    const r = combinarResultadosBusqueda([[v('a', '2026-11-02')], [v('a', '2026-11-02'), v('b', '2026-11-01')]], 20)
    expect(r.map((x) => x.id_venta)).toEqual(['a', 'b'])
  })

  it('ordena por fecha descendente y respeta el tope', () => {
    const r = combinarResultadosBusqueda(
      [[v('vieja', '2026-01-01'), v('media', '2026-06-01')], [v('nueva', '2026-11-01')]],
      2,
    )
    expect(r.map((x) => x.id_venta)).toEqual(['nueva', 'media'])
  })
})
