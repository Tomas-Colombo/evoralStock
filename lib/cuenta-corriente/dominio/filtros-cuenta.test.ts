import { describe, expect, it } from 'vitest'
import { parsearFiltrosCuenta, queryFiltrosCuenta } from './filtros-cuenta'

describe('parsearFiltrosCuenta', () => {
  it('sin params no filtra nada y arranca en la primera página', () => {
    expect(parsearFiltrosCuenta({})).toEqual({
      desde: '',
      hasta: '',
      moneda: '',
      remito: '',
      estadoFactura: 'todas',
      medio: '',
      estadoPago: 'todos',
      paginaFacturas: 1,
      paginaPagos: 1,
    })
  })

  it('ignora lo que no reconoce en vez de pasarlo a la base', () => {
    const f = parsearFiltrosCuenta({
      desde: '2026-02-31',
      moneda: 'EUR',
      estadoFactura: 'x',
      medio: 'trueque',
      estadoPago: 'x',
      paginaPagos: '-4',
    })
    expect(f).toEqual(parsearFiltrosCuenta({}))
  })

  it('con el período al revés usa un solo día', () => {
    const f = parsearFiltrosCuenta({ desde: '2026-03-10', hasta: '2026-03-01' })
    expect([f.desde, f.hasta]).toEqual(['2026-03-10', '2026-03-10'])
  })
})

describe('queryFiltrosCuenta', () => {
  it('ida y vuelta conserva los filtros, para poder volver a la misma vista', () => {
    const params = {
      desde: '2026-03-01',
      hasta: '2026-03-31',
      moneda: 'USD',
      remito: 'A-1',
      estadoFactura: 'vencidas',
      medio: 'efectivo',
      estadoPago: 'anulados',
      paginaFacturas: '2',
      paginaPagos: '3',
    }
    expect(Object.fromEntries(queryFiltrosCuenta(parsearFiltrosCuenta(params)))).toEqual(params)
  })

  it('no escribe los valores por defecto', () => {
    expect(queryFiltrosCuenta(parsearFiltrosCuenta({})).toString()).toBe('')
  })
})
