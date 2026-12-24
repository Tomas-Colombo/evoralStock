import { describe, expect, it } from 'vitest'
import { calcularAplicacionPago } from './pago'

describe('calcularAplicacionPago (dominio)', () => {
  it('cubre las cuatro combinaciones de REQ-CCP-07', () => {
    expect(
      calcularAplicacionPago({
        monedaDeuda: 'ARS',
        monedaEntrega: 'ARS',
        montoEntrega: 20000,
        cotizacion: null,
      }),
    ).toEqual({ montoAplicado: 20000, montoArs: 20000 })

    expect(
      calcularAplicacionPago({
        monedaDeuda: 'USD',
        monedaEntrega: 'ARS',
        montoEntrega: 150000,
        cotizacion: 1500,
      }),
    ).toEqual({ montoAplicado: 100, montoArs: 150000 })

    expect(
      calcularAplicacionPago({
        monedaDeuda: 'USD',
        monedaEntrega: 'USD',
        montoEntrega: 60,
        cotizacion: 1600,
      }),
    ).toEqual({ montoAplicado: 60, montoArs: 96000 })

    expect(
      calcularAplicacionPago({
        monedaDeuda: 'ARS',
        monedaEntrega: 'USD',
        montoEntrega: 50.55,
        cotizacion: 1350.25,
      }),
    ).toEqual({ montoAplicado: 68255.14, montoArs: 68255.14 })
  })

  it('devuelve ceros si falta cotización o monto inválido', () => {
    expect(
      calcularAplicacionPago({
        monedaDeuda: 'USD',
        monedaEntrega: 'ARS',
        montoEntrega: 1000,
        cotizacion: null,
      }),
    ).toEqual({ montoAplicado: 0, montoArs: 0 })

    expect(
      calcularAplicacionPago({
        monedaDeuda: 'ARS',
        monedaEntrega: 'ARS',
        montoEntrega: 0,
        cotizacion: null,
      }),
    ).toEqual({ montoAplicado: 0, montoArs: 0 })
  })
})
