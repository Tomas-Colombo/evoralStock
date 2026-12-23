import { beforeEach, describe, expect, it, vi } from 'vitest'
import { crearProducto } from './crear-producto'
import * as dalProducto from '@/lib/dal/inventario/producto'
import * as dalProveedor from '@/lib/dal/inventario/proveedor'
import * as conversionCarga from './conversion-carga'

vi.mock('@/lib/dal/inventario/producto', () => ({
  spCrearProductoCompleto: vi.fn(),
}))

vi.mock('@/lib/dal/inventario/proveedor', () => ({
  getProveedor: vi.fn(),
}))

vi.mock('./conversion-carga', () => ({
  resolverConversionCarga: vi.fn(),
}))

// REQ-ALTA-02: la creación del producto, su costo inicial y su stock inicial
// se ejecutan atómicamente en sp_crear_producto_completo.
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

  it('con proveedor consignatario y consignación habilitada envía tipoIngreso consignacion al SP', async () => {
    vi.mocked(dalProveedor.getProveedor).mockResolvedValueOnce({
      id_proveedor: 'prov-1',
      tipo: 'consignatario',
    } as never)
    vi.mocked(dalProducto.spCrearProductoCompleto).mockResolvedValueOnce({
      idProducto: 'prod-1',
      itemsCreados: 2,
    })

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
    expect(dalProducto.spCrearProductoCompleto).toHaveBeenCalledWith(
      expect.objectContaining({
        idProveedor: 'prov-1',
        tipoIngreso: 'consignacion',
        stock: [{ talle: 'M', cantidad: 2 }],
      }),
    )
  })

  it('con proveedor mayorista envía tipoIngreso compra al SP', async () => {
    vi.mocked(dalProveedor.getProveedor).mockResolvedValueOnce({
      id_proveedor: 'prov-2',
      tipo: 'mayorista',
    } as never)
    vi.mocked(dalProducto.spCrearProductoCompleto).mockResolvedValueOnce({
      idProducto: 'prod-2',
      itemsCreados: 3,
    })

    const res = await crearProducto({
      idCategoria: 'cat-1',
      nombre: 'Remera',
      idProveedor: 'prov-2',
      consignacionHabilitada: true,
      stock: [{ talle: 'S', cantidad: 3 }],
    })

    expect(res.ok).toBe(true)
    expect(dalProducto.spCrearProductoCompleto).toHaveBeenCalledWith(
      expect.objectContaining({
        idProveedor: 'prov-2',
        tipoIngreso: 'compra',
      }),
    )
  })

  it('sin proveedor no consulta getProveedor y marca entroPorIngreso: false', async () => {
    vi.mocked(dalProducto.spCrearProductoCompleto).mockResolvedValueOnce({
      idProducto: 'prod-3',
      itemsCreados: 4,
    })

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
    expect(dalProducto.spCrearProductoCompleto).toHaveBeenCalledWith(
      expect.objectContaining({
        idProveedor: null,
        stock: [{ talle: 'L', cantidad: 4 }],
      }),
    )
  })

  it('si el proveedor no existe devuelve proveedor-not-found sin llamar a spCrearProductoCompleto', async () => {
    vi.mocked(dalProveedor.getProveedor).mockResolvedValueOnce(null)

    const res = await crearProducto({
      idCategoria: 'cat-1',
      nombre: 'Pantalon',
      idProveedor: 'prov-inexistente',
      consignacionHabilitada: true,
      stock: [{ talle: 'M', cantidad: 1 }],
    })

    expect(res).toEqual({ ok: false, reason: 'proveedor-not-found' })
    expect(dalProducto.spCrearProductoCompleto).not.toHaveBeenCalled()
  })

  it('si falla la lectura del proveedor devuelve error sin llamar a spCrearProductoCompleto', async () => {
    vi.mocked(dalProveedor.getProveedor).mockRejectedValueOnce(new Error('db-error'))

    const res = await crearProducto({
      idCategoria: 'cat-1',
      nombre: 'Pantalon',
      idProveedor: 'prov-1',
      consignacionHabilitada: true,
      stock: [{ talle: 'M', cantidad: 1 }],
    })

    expect(res).toEqual({ ok: false, reason: 'db-error' })
    expect(dalProducto.spCrearProductoCompleto).not.toHaveBeenCalled()
  })
})
