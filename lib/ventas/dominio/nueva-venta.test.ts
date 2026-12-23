import { describe, expect, it } from 'vitest'
import type { LineaCarrito } from '@/lib/types/ventas'
import type { PagoBorrador } from './cobranza'
import {
  agruparLineasCarrito,
  calcularFinanciacion,
  esReasonDeReserva,
  resumirPreciosCarrito,
} from './nueva-venta'

function linea(overrides: Partial<LineaCarrito> & { id_item: string; qr_code: string }): LineaCarrito {
  return {
    id_producto: 'p-1',
    talle: 'M',
    producto_nombre: 'Remera',
    sku: 'REM-1',
    categoria_nombre: 'Remeras',
    precio_lista: 10000,
    precio_final: 10000,
    desactualizado: false,
    advertencia: null,
    desglose: {
      descuentos: [],
      recargo_forma_pago: undefined,
    },
    ...overrides,
  }
}

function pago(overrides: Partial<PagoBorrador> = {}): PagoBorrador {
  return {
    key: 'pago-0',
    medio: 'efectivo',
    idCuenta: 'caja',
    monto: 10000,
    cuotas: null,
    tocado: false,
    recibido: '',
    referencia: '',
    ...overrides,
  }
}

describe('nueva-venta dominio', () => {
  it('agrupa líneas por producto y talle preservando orden', () => {
    const lineas = [
      linea({ id_item: 'i1', qr_code: 'QR1', id_producto: 'p-1', talle: 'M', precio_final: 9000 }),
      linea({ id_item: 'i2', qr_code: 'QR2', id_producto: 'p-1', talle: 'L', precio_final: 9000 }),
      linea({ id_item: 'i3', qr_code: 'QR3', id_producto: 'p-1', talle: 'M', precio_final: 9000 }),
    ]
    const grupos = agruparLineasCarrito(lineas)
    expect(grupos).toHaveLength(2)
    expect(grupos[0].talle).toBe('M')
    expect(grupos[0].cantidad).toBe(2)
    expect(grupos[0].qrs).toEqual(['QR1', 'QR3'])
    expect(grupos[0].subtotal).toBe(18000)
    expect(grupos[1].talle).toBe('L')
    expect(grupos[1].cantidad).toBe(1)
  })

  it('resume descuentos, subtotal de lista y recargo por forma de pago', () => {
    const lineas = [
      linea({
        id_item: 'i1',
        qr_code: 'QR1',
        precio_lista: 10000,
        precio_final: 9500,
        desglose: {
          descuentos: [
            {
              id_regla: 'r1',
              nombre: '10% off',
              alcance: 'global',
              tipo_valor: 'porcentaje',
              valor: 0.1,
              acumulable: true,
              monto: 1000,
            },
          ],
          recargo_forma_pago: {
            forma_pago: 'cuotas_3',
            tipo_valor: 'porcentaje',
            valor: 0.05,
            monto: 500,
          },
        },
      }),
      linea({
        id_item: 'i2',
        qr_code: 'QR2',
        precio_lista: 10000,
        precio_final: 9500,
        desglose: {
          descuentos: [
            {
              id_regla: 'r1',
              nombre: '10% off',
              alcance: 'global',
              tipo_valor: 'porcentaje',
              valor: 0.1,
              acumulable: true,
              monto: 1000,
            },
          ],
          recargo_forma_pago: {
            forma_pago: 'cuotas_3',
            tipo_valor: 'porcentaje',
            valor: 0.05,
            monto: 500,
          },
        },
      }),
    ]
    const grupos = agruparLineasCarrito(lineas)
    const resumen = resumirPreciosCarrito(grupos)
    expect(resumen.subtotalLista).toBe(20000)
    expect(resumen.totalDescuentos).toBe(2000)
    expect(resumen.totalRecargo).toBe(1000)
    expect(resumen.resumenDescuentos).toEqual([{ nombre: '10% off', alcance: 'global', total: 2000 }])
  })

  it('deriva quién financia desde la cobranza y la deuda', () => {
    const conTarjeta = calcularFinanciacion({
      total: 10000,
      hayLineas: true,
      pagosNormalizados: [pago({ medio: 'tarjeta_credito', idCuenta: 'mp', cuotas: 3, monto: 10000 })],
      cuotasLocal: 6,
    })
    expect(conTarjeta.hayDeuda).toBe(false)
    expect(conTarjeta.finPropia).toBe(false)
    expect(conTarjeta.finCuenta).toBe('mp')
    expect(conTarjeta.finMedio).toBe('tarjeta_credito')
    expect(conTarjeta.finCuotas).toBe(3)
    expect(conTarjeta.formaPago).toBe('cuotas_3')

    const conDeudaLocal = calcularFinanciacion({
      total: 10000,
      hayLineas: true,
      pagosNormalizados: [pago({ monto: 4000, tocado: true })],
      cuotasLocal: 6,
    })
    expect(conDeudaLocal.hayDeuda).toBe(true)
    expect(conDeudaLocal.aFinanciar).toBe(6000)
    expect(conDeudaLocal.finPropia).toBe(true)
    expect(conDeudaLocal.finCuenta).toBeNull()
    expect(conDeudaLocal.finCuotas).toBe(6)
    expect(conDeudaLocal.formaPago).toBe('cuotas_6')
  })

  it('esReasonDeReserva identifica los motivos de rechazo por reserva', () => {
    expect(esReasonDeReserva('item-en-reserva')).toBe(true)
    expect(esReasonDeReserva('item-ya-reservado')).toBe(true)
    expect(esReasonDeReserva('sku-sin-stock-libre')).toBe(true)
    expect(esReasonDeReserva('item-no-disponible')).toBe(false)
  })
})
