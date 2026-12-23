import { beforeEach, describe, expect, it, vi } from 'vitest'
import { crearProducto } from './crear-producto'
import * as dalProducto from '@/lib/dal/inventario/producto'
import * as dalIngreso from '@/lib/dal/inventario/ingreso'
import * as dalProveedor from '@/lib/dal/inventario/proveedor'
import * as conversionCarga from './conversion-carga'

vi.mock('@/lib/dal/inventario/producto', () => ({
  spCreateProducto: vi.fn(),
  spSetCostoProducto: vi.fn(),
  spCrearStockDirecto: vi.fn(),
}))

vi.mock('@/lib/dal/inventario/ingreso', () => ({
  spCrearIngresoConStock: vi.fn(),
}))

vi.mock('@/lib/dal/inventario/proveedor', () => ({
  getProveedor: vi.fn(),
}))

vi.mock('./conversion-carga', () => ({
  resolverConversionCarga: vi.fn(),
}))

describe('crearProducto', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(conversionCarga.resolverConversionCarga).mockResolvedValue({
      ok: true,
      esUsd: false,
      cotizacionValor: null,
      cotizacionFechaValor: null,
      cotizacionDesactualizada: false,
      lineas: [],
    })
  })

  it('con proveedor consignatario y consignación habilitada crea ingreso de tipo consignacion', async () => {
    vi.mocked(dalProveedor.getProveedor).mockResolvedValueOnce({
      id_proveedor: 'prov-1',
      tipo: 'consignatario',
    } as never)
    vi.mocked(dalProducto.spCreateProducto).mockResolvedValueOnce('prod-1')
    vi.mocked(dalIngreso.spCrearIngresoConStock).mockResolvedValueOnce(2)

    const res = await crearProducto({
      idCategoria: 'cat-1',
      nombre: 'Campera',
      idProveedor: 'prov-1',
      consignacionHabilitada: true,
      stock: [{ talle: 'M', cantidad: 2 }],
    })

    expect(res).toEqual({
      ok: true,
      data: {
        id: 'prod-1',
        itemsCreados: 2,
        cotizacionDesactualizada: false,
        entroPorIngreso: true,
      },
    })
    expect(dalIngreso.spCrearIngresoConStock).toHaveBeenCalledWith(
      expect.objectContaining({
        idProveedor: 'prov-1',
        idProducto: 'prod-1',
        tipoIngreso: 'consignacion',
      }),
    )
  })

  it('con proveedor mayorista crea ingreso de tipo compra', async () => {
    vi.mocked(dalProveedor.getProveedor).mockResolvedValueOnce({
      id_proveedor: 'prov-2',
      tipo: 'mayorista',
    } as never)
    vi.mocked(dalProducto.spCreateProducto).mockResolvedValueOnce('prod-2')
    vi.mocked(dalIngreso.spCrearIngresoConStock).mockResolvedValueOnce(3)

    const res = await crearProducto({
      idCategoria: 'cat-1',
      nombre: 'Remera',
      idProveedor: 'prov-2',
      consignacionHabilitada: true,
      stock: [{ talle: 'S', cantidad: 3 }],
    })

    expect(res.ok).toBe(true)
    expect(dalIngreso.spCrearIngresoConStock).toHaveBeenCalledWith(
      expect.objectContaining({
        idProveedor: 'prov-2',
        idProducto: 'prod-2',
        tipoIngreso: 'compra',
      }),
    )
  })

  it('sin proveedor usa spCrearStockDirecto y no consulta getProveedor', async () => {
    vi.mocked(dalProducto.spCreateProducto).mockResolvedValueOnce('prod-3')
    vi.mocked(dalProducto.spCrearStockDirecto).mockResolvedValueOnce(4)

    const res = await crearProducto({
      idCategoria: 'cat-1',
      nombre: 'Buzo',
      idProveedor: null,
      consignacionHabilitada: true,
      stock: [{ talle: 'L', cantidad: 4 }],
    })

    expect(res).toEqual({
      ok: true,
      data: {
        id: 'prod-3',
        itemsCreados: 4,
        cotizacionDesactualizada: false,
        entroPorIngreso: false,
      },
    })
    expect(dalProveedor.getProveedor).not.toHaveBeenCalled()
    expect(dalProducto.spCrearStockDirecto).toHaveBeenCalledOnce()
    expect(dalIngreso.spCrearIngresoConStock).not.toHaveBeenCalled()
  })

  it('si el proveedor no existe devuelve proveedor-not-found sin llamar a spCreateProducto', async () => {
    vi.mocked(dalProveedor.getProveedor).mockResolvedValueOnce(null)

    const res = await crearProducto({
      idCategoria: 'cat-1',
      nombre: 'Pantalon',
      idProveedor: 'prov-inexistente',
      consignacionHabilitada: true,
      stock: [{ talle: 'M', cantidad: 1 }],
    })

    expect(res).toEqual({ ok: false, reason: 'proveedor-not-found' })
    expect(dalProducto.spCreateProducto).not.toHaveBeenCalled()
    expect(dalIngreso.spCrearIngresoConStock).not.toHaveBeenCalled()
  })

  it('si falla la lectura del proveedor devuelve error sin llamar a spCreateProducto', async () => {
    vi.mocked(dalProveedor.getProveedor).mockRejectedValueOnce(new Error('db-error'))

    const res = await crearProducto({
      idCategoria: 'cat-1',
      nombre: 'Pantalon',
      idProveedor: 'prov-1',
      consignacionHabilitada: true,
      stock: [{ talle: 'M', cantidad: 1 }],
    })

    expect(res).toEqual({ ok: false, reason: 'db-error' })
    expect(dalProducto.spCreateProducto).not.toHaveBeenCalled()
  })
})
