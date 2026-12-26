import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { AuthorizationError } from '@/lib/dal/errors'

const mockVerifySession = vi.fn()
const mockRequireModuleRole = vi.fn()
const mockGetProveedor = vi.fn()
const mockListProveedoresPaginado = vi.fn()
const mockListCargos = vi.fn()
const mockListSinValorizar = vi.fn()
const mockListPagos = vi.fn()

vi.mock('@/lib/dal/session', () => ({ verifySession: () => mockVerifySession() }))
vi.mock('@/lib/dal/guard', () => ({
  requireModuleRole: (...args: unknown[]) => mockRequireModuleRole(...args),
}))
vi.mock('@/lib/dal/inventario/proveedor', () => ({
  getProveedor: (...args: unknown[]) => mockGetProveedor(...args),
}))
vi.mock('@/lib/dal/cuenta-corriente/resumen', () => ({
  listProveedoresCuentaCorrientePaginado: (...args: unknown[]) =>
    mockListProveedoresPaginado(...args),
}))
vi.mock('@/lib/dal/cuenta-corriente/cargo', () => ({
  listCargosImputadosProveedor: (...args: unknown[]) => mockListCargos(...args),
  listIngresosSinValorizarProveedor: (...args: unknown[]) =>
    mockListSinValorizar(...args),
}))
vi.mock('@/lib/dal/cuenta-corriente/pago', () => ({
  listPagosProveedor: (...args: unknown[]) => mockListPagos(...args),
}))

import { GET } from './route'

const UUID_PROV = '00000000-0000-4000-8000-000000000001'

describe('GET /api/cuenta-corriente/export', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockVerifySession.mockResolvedValue({
      tenantId: 't-1',
      idRevendedora: null,
      user: { id: 'u-1' },
    })
    mockRequireModuleRole.mockResolvedValue(undefined)
  })

  it('rechaza sin permiso', async () => {
    mockRequireModuleRole.mockRejectedValueOnce(new AuthorizationError('no-permission'))
    const req = new NextRequest('http://localhost/api/cuenta-corriente/export')
    const res = await GET(req)
    expect(res.status).toBe(403)
  })

  it('rechaza proveedor de otro tenant (404)', async () => {
    mockGetProveedor.mockResolvedValueOnce(null)
    const req = new NextRequest(
      `http://localhost/api/cuenta-corriente/export?idProveedor=${UUID_PROV}`,
    )
    const res = await GET(req)
    expect(res.status).toBe(404)
  })

  it('exporta lista de proveedores filtrada', async () => {
    mockListProveedoresPaginado.mockResolvedValueOnce({
      items: [
        {
          id_proveedor: UUID_PROV,
          nombre: 'Prov Test',
          activo: true,
          saldos: [{ moneda: 'ARS', saldo: 1000, vencido: 0, sin_valorizar: 0 }],
        },
      ],
      total: 1,
    })
    const req = new NextRequest('http://localhost/api/cuenta-corriente/export')
    const res = await GET(req)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('spreadsheetml.sheet')
  })

  it('exporta cargos y pagos de un proveedor con etiquetas de medio, fechas, decimales y sin valorizar', async () => {
    mockGetProveedor.mockResolvedValueOnce({
      id_proveedor: UUID_PROV,
      nombre: 'Prov Test',
      activo: true,
    })
    mockListSinValorizar.mockResolvedValueOnce([
      {
        id_ingreso: 'ing-sv',
        numero_remito: 'REM-SV',
        numero_parte: null,
        fecha: '2026-03-12',
        fecha_vencimiento: null,
        moneda: 'USD',
      },
    ])
    mockListCargos.mockResolvedValueOnce([
      {
        id_cargo: 'c-1',
        id_proveedor: UUID_PROV,
        origen: 'ingreso',
        id_ingreso: 'ing-1',
        numero_remito: 'REM-1',
        numero_parte: 1,
        fecha: '2026-03-10',
        fecha_vencimiento: '2026-04-09',
        moneda: 'USD',
        total: 200.5,
        dirigido: 0,
        a_cuenta: 100.25,
        pagado: 100.25,
        resta: 100.25,
        vencido: false,
      },
    ])
    mockListPagos.mockResolvedValueOnce([
      {
        id_pago: 'p-1',
        id_tenant: 't-1',
        id_proveedor: UUID_PROV,
        fecha: '2026-03-25',
        moneda_deuda: 'USD',
        moneda_entrega: 'ARS',
        monto_entrega: 150000.5,
        cotizacion: 1500.25,
        monto_aplicado: 100.25,
        monto_ars: 150000.5,
        medio_pago: 'tarjeta_debito',
        id_cuenta_destino: null,
        referencia: 'COMP-1',
        id_cargo: null,
        id_operacion: 'op-1',
        id_usuario: null,
        created_at: '2026-03-25T15:00:00Z',
        anulado: false,
        motivo_anulacion: null,
      },
    ])

    const req = new NextRequest(
      `http://localhost/api/cuenta-corriente/export?idProveedor=${UUID_PROV}`,
    )
    const res = await GET(req)
    expect(res.status).toBe(200)

    const buf = await res.arrayBuffer()
    const ExcelJS = (await import('exceljs')).default
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(buf)

    const wsCargos = wb.getWorksheet('Cargos')
    expect(wsCargos).toBeDefined()
    expect(wsCargos!.getRow(4).getCell(1).value).toBe('Remito REM-SV')
    expect(wsCargos!.getRow(4).getCell(8).value).toBe('Falta cargar el costo')
    expect(wsCargos!.getRow(5).getCell(1).value).toBe('Remito REM-1 · Parte 1')
    expect(wsCargos!.getRow(5).getCell(5).value).toBe(200.5)
    expect(wsCargos!.getRow(5).getCell(5).numFmt).toBe('#,##0.00')
    expect(wsCargos!.getRow(5).getCell(2).value).toBeInstanceOf(Date)

    const wsPagos = wb.getWorksheet('Pagos')
    expect(wsPagos).toBeDefined()
    expect(wsPagos!.getRow(4).getCell(1).value).toBeInstanceOf(Date)
    expect(wsPagos!.getRow(4).getCell(4).value).toBe(150000.5)
    expect(wsPagos!.getRow(4).getCell(5).value).toBe(1500.25)
    expect(wsPagos!.getRow(4).getCell(8).value).toBe('Tarjeta de débito')
    expect(wsPagos!.getRow(4).getCell(10).value).toBe('Vigente')
  })
})
