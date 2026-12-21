import { describe, expect, it } from 'vitest'
import {
  construirAvisosCorreccionCosto,
  costoVigenteDeLinea,
  esUsdConOriginal,
  redondearCosto,
  resolverCorreccionProducto,
  ultimaCorreccion,
} from './correccion-costo'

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

describe('resolverCorreccionProducto (REQ-CORR-01, REQ-CORR-07)', () => {
  it('ARS: devuelve payload sin claves USD y redondea a 2 decimales', () => {
    const res = resolverCorreccionProducto(
      {
        costo: 5000,
        moneda: 'ARS',
        costoOriginalUsd: null,
        cotizacionAplicada: null,
        cotizacionFechaValor: null,
      },
      4000.456,
    )

    expect(res).toEqual({
      ok: true,
      costo: {
        costo: 4000.46,
        moneda: 'ARS',
      },
    })
    if (res.ok) {
      expect('costoOriginalUsd' in res.costo).toBe(false)
      expect('cotizacionAplicada' in res.costo).toBe(false)
      expect('cotizacionFechaValor' in res.costo).toBe(false)
    }
  })

  it('USD con original: convierte a ARS con la cotización guardada y conserva campos USD', () => {
    const res = resolverCorreccionProducto(
      {
        costo: 10000,
        moneda: 'USD',
        costoOriginalUsd: 10,
        cotizacionAplicada: 1000,
        cotizacionFechaValor: '2026-12-10',
      },
      8,
    )

    expect(res).toEqual({
      ok: true,
      costo: {
        costo: 8000,
        moneda: 'USD',
        costoOriginalUsd: 8,
        cotizacionAplicada: 1000,
        cotizacionFechaValor: '2026-12-10',
      },
    })
  })

  it('USD sin original: se corrige en pesos sin claves USD', () => {
    const vigente = {
      costo: 10000,
      moneda: 'USD' as const,
      costoOriginalUsd: null,
      cotizacionAplicada: null,
      cotizacionFechaValor: null,
    }
    expect(esUsdConOriginal(vigente)).toBe(false)

    const res = resolverCorreccionProducto(vigente, 9500)
    expect(res).toEqual({
      ok: true,
      costo: {
        costo: 9500,
        moneda: 'ARS',
      },
    })
  })

  it('sin cambios en ARS y en USD: devuelve costo-sin-cambios', () => {
    expect(
      resolverCorreccionProducto(
        {
          costo: 5000,
          moneda: 'ARS',
          costoOriginalUsd: null,
          cotizacionAplicada: null,
          cotizacionFechaValor: null,
        },
        5000.004,
      ),
    ).toEqual({ ok: false, reason: 'costo-sin-cambios' })

    expect(
      resolverCorreccionProducto(
        {
          costo: 10000,
          moneda: 'USD',
          costoOriginalUsd: 10,
          cotizacionAplicada: 1000,
          cotizacionFechaValor: '2026-12-10',
        },
        10,
      ),
    ).toEqual({ ok: false, reason: 'costo-sin-cambios' })
  })

  it('sin costo vigente: resuelve en ARS sin claves USD', () => {
    expect(resolverCorreccionProducto(null, 3500)).toEqual({
      ok: true,
      costo: {
        costo: 3500,
        moneda: 'ARS',
      },
    })
  })

  it('USD que convierte a 0 en ARS o monto <= 0: devuelve costo-invalido', () => {
    expect(
      resolverCorreccionProducto(
        {
          costo: 10,
          moneda: 'USD',
          costoOriginalUsd: 10,
          cotizacionAplicada: 0.1,
          cotizacionFechaValor: '2026-12-10',
        },
        0.01,
      ),
    ).toEqual({ ok: false, reason: 'costo-invalido' })

    expect(redondearCosto(0.004)).toBe(0)
    expect(resolverCorreccionProducto(null, 0.004)).toEqual({
      ok: false,
      reason: 'costo-invalido',
    })
  })
})

describe('ultimaCorreccion y costoVigenteDeLinea (REQ-CORR-04)', () => {
  it('original null: siempre devuelve null incluso si hubiera un corregido', () => {
    expect(costoVigenteDeLinea(null, 800)).toBeNull()
    expect(costoVigenteDeLinea(null, null)).toBeNull()
    expect(costoVigenteDeLinea(undefined, 800)).toBeNull()
  })

  it('sin corrección: devuelve el costo original', () => {
    expect(costoVigenteDeLinea(1000, null)).toBe(1000)
    expect(costoVigenteDeLinea(1000, undefined)).toBe(1000)
  })

  it('con corrección: devuelve el costo corregido', () => {
    expect(costoVigenteDeLinea(1000, 800)).toBe(800)
  })

  it('varias correcciones desordenadas: elige la de mayor created_at sin mutar el array', () => {
    expect(ultimaCorreccion([])).toBeNull()
    expect(ultimaCorreccion(null)).toBeNull()

    const lista = [
      { id: '1', costo_nuevo: 900, created_at: '2026-12-10T10:00:00Z' },
      { id: '3', costo_nuevo: 750, created_at: '2026-12-12T08:00:00Z' },
      { id: '2', costo_nuevo: 800, created_at: '2026-12-11T15:00:00Z' },
    ]
    const snapshot = [...lista]

    const ultima = ultimaCorreccion(lista)
    expect(ultima).toEqual({ id: '3', costo_nuevo: 750, created_at: '2026-12-12T08:00:00Z' })
    expect(lista).toEqual(snapshot)
  })
})
