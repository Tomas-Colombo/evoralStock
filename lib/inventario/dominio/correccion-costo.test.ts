import { describe, expect, it } from 'vitest'
import { construirAvisosCorreccionCosto } from './correccion-costo'

describe('construirAvisosCorreccionCosto (REQ-CORR-05, REQ-CORR-07)', () => {
  it('camino producto ARS: informa unidades que cambian, vendidas, consignación y precio desactualizado', () => {
    const res = construirAvisosCorreccionCosto({
      camino: 'producto',
      unidadesACambiar: 6,
      unidadesVendidas: 2,
      unidadesConsignacion: 3,
      actualizaPrecioDesactualizado: true,
      moneda: 'ARS',
      montoNuevo: 4000,
    })

    expect(res.equivalenteArs).toBeNull()
    expect(res.avisos).toEqual([
      '6 unidades sin vender cambian su costo.',
      '2 unidades ya vendidas conservan el costo anterior.',
      '3 unidades en consignación no cambian; corregilas desde su ingreso.',
      'El precio de venta va a quedar desactualizado hasta que lo apliques desde Control de precios.',
    ])
  })

  it('N1: 0 unidades a cambiar lo dice explícitamente, no lo oculta', () => {
    const res = construirAvisosCorreccionCosto({
      camino: 'ingreso',
      unidadesACambiar: 0,
      unidadesVendidas: 1,
      lineasEnIngreso: 1,
      actualizaPrecioDesactualizado: false,
      moneda: 'ARS',
      montoNuevo: 4200,
    })

    expect(res.avisos).toContain('0 unidades sin vender cambian de costo.')
    expect(res.avisos).toContain('1 unidad ya vendida conserva el costo anterior.')
  })

  it('camino ingreso con múltiples talles: avisa que corrige todas las líneas', () => {
    const res = construirAvisosCorreccionCosto({
      camino: 'ingreso',
      unidadesACambiar: 9,
      unidadesVendidas: 0,
      lineasEnIngreso: 3,
      actualizaPrecioDesactualizado: true,
      moneda: 'ARS',
      montoNuevo: 4000,
    })

    expect(res.avisos[0]).toBe('Se corrigen las 3 líneas (talles) de este producto en el ingreso.')
    expect(res.avisos).toContain('9 unidades sin vender cambian su costo.')
  })

  it('REQ-CORR-07: moneda USD calcula equivalenteArs con redondeo de convertirUsdEnArs', () => {
    const res = construirAvisosCorreccionCosto({
      camino: 'producto',
      unidadesACambiar: 1,
      unidadesVendidas: 0,
      actualizaPrecioDesactualizado: true,
      moneda: 'USD',
      montoNuevo: 10.05,
      cotizacionAplicada: 100.55,
    })

    expect(res.equivalenteArs).toBe(1010.53)
    expect(res.avisos[0]).toContain('Equivalente en pesos:')
    expect(res.avisos[0]).toContain('1.010,53')
  })

  it('REQ-CORR-07 N2: USD sin monto original avisa que se carga en pesos', () => {
    const res = construirAvisosCorreccionCosto({
      camino: 'producto',
      unidadesACambiar: 2,
      unidadesVendidas: 0,
      actualizaPrecioDesactualizado: true,
      moneda: 'ARS',
      montoNuevo: 9500,
      usdSinOriginal: true,
    })

    expect(res.equivalenteArs).toBeNull()
    expect(res.avisos[0]).toBe(
      'Este costo se registró en dólares sin monto original; la corrección se carga en pesos.',
    )
  })

  it('G7 (REQ-CORR-05, REQ-CORR-07): USD revaluado muestra los dos equivalentes y en cuánto quedan las unidades según compra o consignación', () => {
    const resCompra = construirAvisosCorreccionCosto({
      camino: 'ingreso',
      tipoIngreso: 'compra',
      unidadesACambiar: 3,
      unidadesVendidas: 0,
      lineasEnIngreso: 1,
      actualizaPrecioDesactualizado: true,
      moneda: 'USD',
      montoNuevo: 8,
      cotizacionAplicada: 1000,
      cotizacionProducto: 1200,
    })

    expect(resCompra.equivalenteArs).toBe(8000)
    expect(resCompra.equivalenteArsProducto).toBe(9600)
    expect(resCompra.avisos[0]).toContain('8.000,00')
    expect(resCompra.avisos[0]).toContain('9.600,00')
    expect(resCompra.avisos.some((a) => a.includes('3 unidades sin vender') && a.includes('9.600,00'))).toBe(true)

    const resConsig = construirAvisosCorreccionCosto({
      camino: 'ingreso',
      tipoIngreso: 'consignacion',
      unidadesACambiar: 3,
      unidadesVendidas: 0,
      lineasEnIngreso: 1,
      actualizaPrecioDesactualizado: true,
      moneda: 'USD',
      montoNuevo: 8,
      cotizacionAplicada: 1000,
      cotizacionProducto: 1200,
    })

    expect(resConsig.equivalenteArs).toBe(8000)
    expect(resConsig.equivalenteArsProducto).toBe(9600)
    expect(resConsig.avisos.some((a) => a.includes('3 unidades sin vender') && a.includes('8.000,00'))).toBe(true)
  })
})
