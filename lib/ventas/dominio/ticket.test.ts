import { describe, expect, it } from 'vitest'
import type { CuotaFinanciadaRow } from '@/lib/types/cuotas'
import type { VentaConDetalle } from '@/lib/types/ventas'
import { armarTicket, montoTicket } from './ticket'
import { resolverAnchoTicket } from './ancho-ticket'

function linea(cambios: Record<string, unknown> = {}) {
  return {
    id_producto: 'p-1',
    precio_venta: 1000,
    producto: { id_producto: 'p-1', nombre: 'Remera', sku: 'REM' },
    item: { qr_code: 'QR', talle: 'M' },
    // Datos internos que la venta trae y el papel no puede mostrar.
    costo_snapshot: 987654,
    monto_proveedor: 876543,
    monto_ganancia: 765432,
    monto_comision: 654321,
    ...cambios,
  }
}

function venta(cambios: Record<string, unknown> = {}): VentaConDetalle {
  return {
    numero: 125,
    // 01:30 UTC del 22 = 22:30 del 21 en Argentina.
    fecha: '2026-12-22T01:30:00Z',
    total: 1000,
    cliente: null,
    contacto_nombre: null,
    observaciones: 'NOTA-INTERNA',
    comprobantes: [],
    lineas: [linea()],
    pagos: [],
    ...cambios,
  } as unknown as VentaConDetalle
}

const pago = (cambios: Record<string, unknown>) => ({
  medio: 'efectivo', monto: 1000, cuotas: null, monto_recibido: null, vuelto: null, neto: 543210, ...cambios,
})

describe('armarTicket', () => {
  it('no deja salir costos, comisiones, netos ni notas internas', () => {
    const impreso = JSON.stringify(armarTicket(venta({ pagos: [pago({})] }), []))
    for (const interno of ['987654', '876543', '765432', '654321', '543210', 'NOTA-INTERNA']) {
      expect(impreso).not.toContain(interno)
    }
  })

  it('usa la fecha y hora de Argentina, no la del servidor', () => {
    expect(armarTicket(venta(), [])).toMatchObject({ numero: 'N° 125', fecha: '21/12/2026', hora: '22:30' })
  })

  it('junta prendas iguales y separa por talle, precio o devolución', () => {
    const t = armarTicket(
      venta({
        lineas: [
          linea(),
          linea(),
          linea({ item: { qr_code: 'Q3', talle: 'L' } }),
          linea({ precio_venta: 900 }),
          linea({ devolucion: { id_devolucion: 'd' } }),
          linea({ cambio: { id_cambio: 'c', diferencia: 0 } }),
        ],
      }),
      [],
    )
    expect(t.lineas.map((l) => [l.talle, l.cantidad, l.subtotal, l.estado])).toEqual([
      ['M', 2, 2000, null],
      ['L', 1, 1000, null],
      ['M', 1, 900, null],
      ['M', 1, 1000, 'Devuelto'],
      ['M', 1, 1000, 'Cambiado'],
    ])
    expect(t.articulos).toBe(6)
  })

  it('nombra al cliente, si no al contacto, y si no "Consumidor final"', () => {
    const cliente = { id_cliente: 'c', nombre: 'Ana', nombre_completo: 'Ana Paz', telefono: null }
    expect(armarTicket(venta({ cliente, contacto_nombre: 'Otro' }), []).cliente).toBe('Ana Paz')
    expect(armarTicket(venta({ contacto_nombre: 'Luis' }), []).cliente).toBe('Luis')
    expect(armarTicket(venta(), []).cliente).toBe('Consumidor final')
  })

  it('muestra recibido y vuelto solo cuando hubo vuelto, y las cuotas de la tarjeta', () => {
    const { pagos } = armarTicket(
      venta({
        pagos: [
          pago({ monto_recibido: 1500, vuelto: 500 }),
          pago({ monto_recibido: 1000, vuelto: 0 }),
          pago({ medio: 'tarjeta_credito', cuotas: 3 }),
          pago({ medio: 'tarjeta_credito', cuotas: 1 }),
        ],
      }),
      [],
    )
    expect(pagos).toEqual([
      { medio: 'Efectivo', monto: 1000, recibido: 1500, vuelto: 500 },
      { medio: 'Efectivo', monto: 1000, recibido: null, vuelto: null },
      { medio: 'Tarjeta de crédito · 3 cuotas', monto: 1000, recibido: null, vuelto: null },
      { medio: 'Tarjeta de crédito', monto: 1000, recibido: null, vuelto: null },
    ])
  })

  it('lista las cuotas sin las anuladas y sin correr el día del vencimiento', () => {
    const cuotas = [
      { numero: 1, monto: 500, fecha_vencimiento: '2027-01-01', estado: 'pendiente' },
      { numero: 2, monto: 500, fecha_vencimiento: '2027-02-01', estado: 'anulada' },
    ] as CuotaFinanciadaRow[]
    expect(armarTicket(venta(), cuotas).cuotas).toEqual([{ numero: 1, vence: '01/01/2027', monto: 500 }])
  })
})

describe('montoTicket', () => {
  it('muestra centavos solo si los hay', () => {
    expect(montoTicket(292301)).toBe('$ 292.301')
    expect(montoTicket(1234.5)).toBe('$ 1.234,50')
  })
})

describe('resolverAnchoTicket', () => {
  it.each([[58, 58], [80, 80], [undefined, 80], [null, 80], ['58', 80], [70, 80]])(
    'con %j usa el rollo de %d mm',
    (valor, esperado) => expect(resolverAnchoTicket(valor)).toBe(esperado),
  )
})
