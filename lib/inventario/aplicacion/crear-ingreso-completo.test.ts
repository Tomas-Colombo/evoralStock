import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/dal/inventario/ingreso', () => ({
  createIngresoBorrador: vi.fn(),
  remitoDuplicado: vi.fn(),
  spCancelarIngreso: vi.fn(),
  spConfirmarIngreso: vi.fn(),
  spImportarRemito: vi.fn(),
}))

vi.mock('@/lib/dal/inventario/ingreso-partes', () => ({
  getIngresoCabecera: vi.fn(),
  getMaxParteRemito: vi.fn(),
}))

vi.mock('./conversion-carga', () => ({
  resolverConversionCarga: vi.fn(async (_moneda, lineas) => ({
    ok: true,
    cotizacionValor: null,
    cotizacionFechaValor: null,
    cotizacionDesactualizada: false,
    lineas,
  })),
}))

import {
  createIngresoBorrador,
  remitoDuplicado,
  spConfirmarIngreso,
  spImportarRemito,
} from '@/lib/dal/inventario/ingreso'
import {
  getIngresoCabecera,
  getMaxParteRemito,
} from '@/lib/dal/inventario/ingreso-partes'
import { crearIngresoCompleto } from './crear-ingreso-completo'

const BASE_INPUT = {
  tenantId: 'ten-1',
  userId: 'user-1',
  idProveedor: 'prov-cliente',
  tipoIngreso: 'compra' as const,
  numeroRemito: 'REM-CLIENTE',
  lineas: [
    {
      esNuevo: true,
      idProducto: null,
      idCategoria: 'cat-1',
      nombre: 'Remera',
      cantidad: 3,
      costoUnitario: 1000,
    },
  ],
}

describe('crearIngresoCompleto — facturas por partes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(spImportarRemito).mockResolvedValue({
      creados: 1,
      vinculados: 0,
      detalles: [],
    })
    vi.mocked(spConfirmarIngreso).mockResolvedValue(3)
  })

  it('calcula numero_parte = maxParte + 1 y toma proveedor, remito y tipo del servidor', async () => {
    vi.mocked(getIngresoCabecera).mockResolvedValue({
      id_ingreso: 'ing-origen',
      id_proveedor: 'prov-servidor',
      tipo_ingreso: 'consignacion',
      numero_remito: 'FAC-001',
      numero_parte: 1,
      confirmado: true,
      cancelado_at: null,
    })
    vi.mocked(getMaxParteRemito).mockResolvedValue(2)
    vi.mocked(createIngresoBorrador).mockResolvedValue('ing-nuevo')

    const res = await crearIngresoCompleto({
      ...BASE_INPUT,
      agregarAIngreso: 'ing-origen',
      tiposPermitidos: ['compra', 'consignacion'],
    })

    expect(res).toEqual({
      ok: true,
      data: { id: 'ing-nuevo', itemsGenerados: 3, cotizacionDesactualizada: false },
    })
    expect(remitoDuplicado).not.toHaveBeenCalled()
    expect(getMaxParteRemito).toHaveBeenCalledWith({
      idProveedor: 'prov-servidor',
      numeroRemito: 'FAC-001',
    })
    expect(createIngresoBorrador).toHaveBeenCalledWith(
      expect.objectContaining({
        idProveedor: 'prov-servidor',
        tipoIngreso: 'consignacion',
        numeroRemito: 'FAC-001',
        numeroParte: 3,
      }),
    )
  })

  it('rechaza si el ingreso de origen es borrador, cancelado, inexistente o sin remito', async () => {
    vi.mocked(getIngresoCabecera).mockResolvedValueOnce(null)
    await expect(
      crearIngresoCompleto({ ...BASE_INPUT, agregarAIngreso: 'ing-1' }),
    ).resolves.toEqual({ ok: false, reason: 'ingreso-not-found' })

    vi.mocked(getIngresoCabecera).mockResolvedValueOnce({
      id_ingreso: 'ing-1',
      id_proveedor: 'prov-1',
      tipo_ingreso: 'compra',
      numero_remito: 'FAC-1',
      numero_parte: 1,
      confirmado: false,
      cancelado_at: null,
    })
    await expect(
      crearIngresoCompleto({ ...BASE_INPUT, agregarAIngreso: 'ing-1' }),
    ).resolves.toEqual({ ok: false, reason: 'ingreso-no-confirmado' })

    vi.mocked(getIngresoCabecera).mockResolvedValueOnce({
      id_ingreso: 'ing-1',
      id_proveedor: 'prov-1',
      tipo_ingreso: 'compra',
      numero_remito: 'FAC-1',
      numero_parte: 1,
      confirmado: true,
      cancelado_at: '2026-12-20T00:00:00Z',
    })
    await expect(
      crearIngresoCompleto({ ...BASE_INPUT, agregarAIngreso: 'ing-1' }),
    ).resolves.toEqual({ ok: false, reason: 'ingreso-ya-cancelado' })

    vi.mocked(getIngresoCabecera).mockResolvedValueOnce({
      id_ingreso: 'ing-1',
      id_proveedor: 'prov-1',
      tipo_ingreso: 'compra',
      numero_remito: null,
      numero_parte: 1,
      confirmado: true,
      cancelado_at: null,
    })
    await expect(
      crearIngresoCompleto({ ...BASE_INPUT, agregarAIngreso: 'ing-1' }),
    ).resolves.toEqual({ ok: false, reason: 'ingreso-sin-remito' })
  })

  it('devuelve parte-remito-conflicto (no remito-duplicado) si compiten dos cargas al agregar parte', async () => {
    vi.mocked(getIngresoCabecera).mockResolvedValue({
      id_ingreso: 'ing-origen',
      id_proveedor: 'prov-1',
      tipo_ingreso: 'compra',
      numero_remito: 'FAC-1',
      numero_parte: 1,
      confirmado: true,
      cancelado_at: null,
    })
    vi.mocked(getMaxParteRemito).mockResolvedValue(1)
    vi.mocked(createIngresoBorrador).mockRejectedValue(
      new Error(
        'createIngresoBorrador: duplicate key value violates unique constraint "ingreso_mercaderia_remito_uniq"',
      ),
    )

    const res = await crearIngresoCompleto({
      ...BASE_INPUT,
      agregarAIngreso: 'ing-origen',
    })
    expect(res).toEqual({ ok: false, reason: 'parte-remito-conflicto' })
  })

  it('sin agregarAIngreso sigue devolviendo remito-duplicado ante colisión', async () => {
    vi.mocked(remitoDuplicado).mockResolvedValue(false)
    vi.mocked(createIngresoBorrador).mockRejectedValue(
      new Error(
        'createIngresoBorrador: duplicate key value violates unique constraint "ingreso_mercaderia_remito_uniq"',
      ),
    )

    const res = await crearIngresoCompleto(BASE_INPUT)
    expect(res).toEqual({ ok: false, reason: 'remito-duplicado: REM-CLIENTE' })
  })

  it('rechaza consignación sin proveedor con proveedor-requerido (alta normal y agregarAIngreso)', async () => {
    const resNormal = await crearIngresoCompleto({
      ...BASE_INPUT,
      idProveedor: null,
      tipoIngreso: 'consignacion',
    })
    expect(resNormal).toEqual({ ok: false, reason: 'proveedor-requerido' })
    expect(createIngresoBorrador).not.toHaveBeenCalled()

    vi.mocked(getIngresoCabecera).mockResolvedValueOnce({
      id_ingreso: 'ing-origen',
      id_proveedor: null,
      tipo_ingreso: 'consignacion',
      numero_remito: 'FAC-1',
      numero_parte: 1,
      confirmado: true,
      cancelado_at: null,
    })
    const resAgregar = await crearIngresoCompleto({
      ...BASE_INPUT,
      idProveedor: 'prov-cliente',
      tipoIngreso: 'compra',
      agregarAIngreso: 'ing-origen',
      tiposPermitidos: ['compra', 'consignacion'],
    })
    expect(resAgregar).toEqual({ ok: false, reason: 'proveedor-requerido' })
    expect(createIngresoBorrador).not.toHaveBeenCalled()
  })

  it('permite compra sin proveedor', async () => {
    vi.mocked(remitoDuplicado).mockResolvedValue(false)
    vi.mocked(createIngresoBorrador).mockResolvedValue('ing-compra')

    const res = await crearIngresoCompleto({
      ...BASE_INPUT,
      idProveedor: null,
      tipoIngreso: 'compra',
    })
    expect(res).toEqual({
      ok: true,
      data: { id: 'ing-compra', itemsGenerados: 3, cotizacionDesactualizada: false },
    })
  })
})
