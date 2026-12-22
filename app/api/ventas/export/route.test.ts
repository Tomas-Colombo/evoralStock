import { NextRequest } from 'next/server'
import { describe, expect, it, vi } from 'vitest'

const { construirLibroExcelMock } = vi.hoisted(() => ({
  construirLibroExcelMock: vi.fn(async (_opts: unknown) => new ArrayBuffer(8)),
}))

vi.mock('@/lib/dal/session', () => ({
  verifySession: vi.fn(async () => ({
    userId: 'u-1',
    tenantId: 't-1',
    idRevendedora: null,
    permisos: { ventas: ['ver', 'ver_historial'] },
  })),
}))

vi.mock('@/lib/dal/guard', () => ({
  requireModuleRole: vi.fn(async () => {}),
  puedeVerHistorialVentas: vi.fn(() => true),
}))

vi.mock('@/lib/dal/ventas/venta', () => ({
  listVentasPeriodo: vi.fn(async () => [
    {
      id_venta: 'v-1',
      id_tenant: 't-1',
      numero: 42,
      id_cliente: null,
      id_usuario_alta: null,
      fecha: '2026-12-22T12:00:00Z',
      forma_pago: 'efectivo',
      canal: 'local',
      id_revendedora: null,
      total: 1000,
      observaciones: null,
      estado_venta: 'registrada',
      fecha_anulacion: null,
      motivo_anulacion: null,
      created_at: '2026-12-22T12:00:00Z',
      updated_at: '2026-12-22T12:00:00Z',
      cliente: null,
      lineas_count: 2,
    },
  ]),
}))

vi.mock('@/lib/export/excel', () => ({
  construirLibroExcel: construirLibroExcelMock,
}))

import { GET } from './route'

describe('GET /api/ventas/export', () => {
  it('incluye N° como primera columna y conserva Líneas', async () => {
    const req = new NextRequest('http://localhost/api/ventas/export?desde=2026-12-01&hasta=2026-12-31')
    const res = await GET(req)

    expect(res.status).toBe(200)
    expect(construirLibroExcelMock).toHaveBeenCalledTimes(1)
    const arg = construirLibroExcelMock.mock.calls[0]?.[0] as {
      hojas: Array<{
        columnas: Array<{ clave: string; titulo: string }>
        filas: Array<Record<string, unknown>>
      }>
    }
    const hoja = arg.hojas[0]
    expect(hoja.columnas.map((c) => c.titulo)).toEqual([
      'N°',
      'Fecha',
      'Cliente',
      'Forma de pago',
      'Líneas',
      'Total',
      'Estado',
    ])
    expect(hoja.filas[0]).toMatchObject({ numero: 'N° 42', lineas: 2 })
  })
})
