import { describe, expect, it } from 'vitest'
import {
  anularPagoProveedorSchema,
  cambiarCondicionIngresoSchema,
  registrarPagoProveedorSchema,
  registrarSaldoInicialSchema,
  setCondicionProveedorSchema,
} from './cuenta-corriente'

const UUID = '11111111-1111-4111-8111-111111111111'

describe('validation/cuenta-corriente', () => {
  it('rechaza campos extra con strictObject', () => {
    const res = setCondicionProveedorSchema.safeParse({
      idProveedor: UUID,
      condicion: 'contado',
      plazoDias: null,
      moneda: 'ARS',
      extra: 123,
    })
    expect(res.success).toBe(false)
  })

  it('rechaza plazo en contado y fuera de rango 1..365', () => {
    expect(
      setCondicionProveedorSchema.safeParse({
        idProveedor: UUID,
        condicion: 'contado',
        plazoDias: 30,
        moneda: 'ARS',
      }).success,
    ).toBe(false)

    expect(
      cambiarCondicionIngresoSchema.safeParse({
        idIngreso: UUID,
        condicion: 'cuenta_corriente',
        plazoDias: 366,
      }).success,
    ).toBe(false)
  })

  it('exige cotización si deuda o entrega es USD', () => {
    expect(
      registrarPagoProveedorSchema.safeParse({
        idProveedor: UUID,
        fecha: '2026-03-10',
        monedaDeuda: 'USD',
        monedaEntrega: 'ARS',
        montoEntrega: 150000,
        cotizacion: null,
        medioPago: 'transferencia',
        idCuentaDestino: null,
        referencia: null,
        idCargo: null,
        idOperacion: UUID,
      }).success,
    ).toBe(false)

    expect(
      registrarPagoProveedorSchema.safeParse({
        idProveedor: UUID,
        fecha: '2026-03-10',
        monedaDeuda: 'ARS',
        monedaEntrega: 'ARS',
        montoEntrega: 15000,
        cotizacion: null,
        medioPago: 'efectivo',
        idCuentaDestino: null,
        referencia: null,
        idCargo: null,
        idOperacion: UUID,
      }).success,
    ).toBe(true)
  })

  it('valida saldo inicial y anulación de pago', () => {
    expect(
      registrarSaldoInicialSchema.safeParse({
        idProveedor: UUID,
        moneda: 'USD',
        monto: 200,
        fecha: '2026-02-28',
        fechaVencimiento: null,
      }).success,
    ).toBe(true)

    expect(
      anularPagoProveedorSchema.safeParse({
        idPago: UUID,
        motivo: '   ',
      }).success,
    ).toBe(false)
  })
})
