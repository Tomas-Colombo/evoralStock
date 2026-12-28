import { describe, expect, it } from 'vitest'
import { precioConRegla, valorDesdePrecioFinal } from './vistaPreviaRegla'

describe('vistaPreviaRegla — N2', () => {
  it('calcula descuento porcentual y monto fijo', () => {
    expect(
      precioConRegla({
        tipoRegla: 'descuento',
        tipoValor: 'porcentaje',
        valor: 0.15,
        costo: null,
        precio: 10000,
      }),
    ).toBe(8500)
    expect(
      precioConRegla({
        tipoRegla: 'descuento',
        tipoValor: 'monto_fijo',
        valor: 1500,
        costo: null,
        precio: 10000,
      }),
    ).toBe(8500)
  })

  it('no acepta tipoRegla margen en tiempo de compilación', () => {
    // @ts-expect-error N2: precioConRegla deja de aceptar margen
    const res = precioConRegla({ tipoRegla: 'margen', tipoValor: 'porcentaje', valor: 1, costo: 1000, precio: null })
    expect(res).toBeNull()
  })

  it('mantiene valorDesdePrecioFinal hasta slice 3', () => {
    expect(
      valorDesdePrecioFinal({
        tipoRegla: 'margen',
        costo: 10000,
        precio: null,
        precioFinal: 15000,
      }),
    ).toBe(5000)
  })
})
