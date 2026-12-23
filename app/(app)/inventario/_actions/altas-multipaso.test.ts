import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createProductoAction } from './productos'
import { crearIngresoCompletoAction } from './ingresos'
import * as dalProducto from '@/lib/dal/inventario/producto'
import * as dalIngreso from '@/lib/dal/inventario/ingreso'
import * as dalProveedor from '@/lib/dal/inventario/proveedor'
import * as sessionModule from '@/lib/dal/session'
import * as guardModule from '@/lib/dal/guard'

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}))

vi.mock('@/lib/dal/session', () => ({
  verifySession: vi.fn(),
}))

vi.mock('@/lib/dal/guard', () => ({
  requireModuleRole: vi.fn(),
  hasModuleAccess: vi.fn(),
}))

vi.mock('@/lib/dal/precios/cotizacion', () => ({
  getCotizacionVigente: vi.fn(),
}))

vi.mock('@/lib/dal/inventario/producto', () => ({
  spCreateProducto: vi.fn(),
  spSetCostoProducto: vi.fn(),
  spCrearStockDirecto: vi.fn(),
  updateProducto: vi.fn(),
}))

vi.mock('@/lib/dal/inventario/ingreso', () => ({
  createIngresoBorrador: vi.fn(),
  spCrearIngresoConStock: vi.fn(),
  spConfirmarIngreso: vi.fn(),
  spImportarRemito: vi.fn(),
  spCancelarIngreso: vi.fn(),
  spCompletarCostoIngreso: vi.fn(),
  remitoDuplicado: vi.fn(),
}))

vi.mock('@/lib/dal/inventario/proveedor', () => ({
  getProveedor: vi.fn(),
}))

const VALID_UUID = '3f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
const VALID_PROV_UUID = '4f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'

describe('Altas de varios pasos cuando fallan a mitad de camino', () => {
  const fakeSession = {
    tenantId: 'tenant-123',
    user: { id: 'user-456' },
    rol: {
      permisos: {
        inventario: ['ver', 'crear', 'editar', 'cargar_costos'],
      },
    },
    modulosHabilitados: ['inventario', 'proveedores'],
  } as unknown as sessionModule.Session

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(sessionModule.verifySession).mockResolvedValue(fakeSession)
    vi.mocked(guardModule.requireModuleRole).mockResolvedValue(undefined)
    vi.mocked(guardModule.hasModuleAccess).mockReturnValue(true)
  })

  describe('crearIngresoCompletoAction', () => {
    const baseInput = {
      idProveedor: VALID_PROV_UUID,
      tipoIngreso: 'compra' as const,
      numeroRemito: 'R-001',
      lineas: [
        {
          esNuevo: false,
          idProducto: VALID_UUID,
          idCategoria: null,
          nombre: 'Remera',
          cantidad: 2,
          costoUnitario: 1000,
          talles: [{ talle: 'M', cantidad: 2 }],
        },
      ],
    }

    it('remito duplicado no crea nada', async () => {
      vi.mocked(dalIngreso.remitoDuplicado).mockResolvedValueOnce(true)

      const res = await crearIngresoCompletoAction(baseInput)

      expect(res).toEqual({ ok: false, reason: 'remito-duplicado: R-001' })
      expect(dalIngreso.createIngresoBorrador).not.toHaveBeenCalled()
      expect(dalIngreso.spImportarRemito).not.toHaveBeenCalled()
      expect(dalIngreso.spConfirmarIngreso).not.toHaveBeenCalled()
    })

    it('"duplicate key" al crear devuelve remito-duplicado', async () => {
      vi.mocked(dalIngreso.remitoDuplicado).mockResolvedValueOnce(false)
      vi.mocked(dalIngreso.createIngresoBorrador).mockRejectedValueOnce(
        new Error('duplicate key value violates unique constraint'),
      )

      const res = await crearIngresoCompletoAction(baseInput)

      expect(res).toEqual({ ok: false, reason: 'remito-duplicado: R-001' })
      expect(dalIngreso.spImportarRemito).not.toHaveBeenCalled()
    })

    it('si falla importar, llama a spCancelarIngreso y devuelve el error original', async () => {
      vi.mocked(dalIngreso.remitoDuplicado).mockResolvedValueOnce(false)
      vi.mocked(dalIngreso.createIngresoBorrador).mockResolvedValueOnce('ing-1')
      vi.mocked(dalIngreso.spImportarRemito).mockRejectedValueOnce(new Error('fallo-importar'))
      vi.mocked(dalIngreso.spCancelarIngreso).mockResolvedValueOnce(undefined as never)

      const res = await crearIngresoCompletoAction(baseInput)

      expect(dalIngreso.spCancelarIngreso).toHaveBeenCalledWith({
        idIngreso: 'ing-1',
        motivo: 'alta fallida',
      })
      expect(res).toEqual({ ok: false, reason: 'fallo-importar' })
    })

    it('si falla confirmar, llama a spCancelarIngreso y devuelve el error original aunque la cancelación falle', async () => {
      vi.mocked(dalIngreso.remitoDuplicado).mockResolvedValueOnce(false)
      vi.mocked(dalIngreso.createIngresoBorrador).mockResolvedValueOnce('ing-2')
      vi.mocked(dalIngreso.spImportarRemito).mockResolvedValueOnce(undefined as never)
      vi.mocked(dalIngreso.spConfirmarIngreso).mockRejectedValueOnce(new Error('fallo-confirmar'))
      vi.mocked(dalIngreso.spCancelarIngreso).mockRejectedValueOnce(new Error('fallo-cancelar'))

      const res = await crearIngresoCompletoAction(baseInput)

      expect(dalIngreso.spCancelarIngreso).toHaveBeenCalledWith({
        idIngreso: 'ing-2',
        motivo: 'alta fallida',
      })
      expect(res).toEqual({ ok: false, reason: 'fallo-confirmar' })
    })
  })

  describe('createProductoAction', () => {
    it('con proveedor y stock usa spCrearIngresoConStock y no spSetCostoProducto', async () => {
      vi.mocked(dalProveedor.getProveedor).mockResolvedValueOnce({
        id_proveedor: VALID_PROV_UUID,
        tipo: 'mayorista',
      } as never)
      vi.mocked(dalProducto.spCreateProducto).mockResolvedValueOnce('prod-1')
      vi.mocked(dalIngreso.spCrearIngresoConStock).mockResolvedValueOnce(3)

      const res = await createProductoAction({
        idCategoria: VALID_UUID,
        nombre: 'Remera',
        costoInicial: 1500,
        idProveedor: VALID_PROV_UUID,
        stock: [{ talle: 'M', cantidad: 3 }],
      })

      expect(res).toEqual({
        ok: true,
        data: { id: 'prod-1', itemsCreados: 3, cotizacionDesactualizada: false },
      })
      expect(dalIngreso.spCrearIngresoConStock).toHaveBeenCalledOnce()
      expect(dalProducto.spSetCostoProducto).not.toHaveBeenCalled()
      expect(dalProducto.spCrearStockDirecto).not.toHaveBeenCalled()
    })

    it('sin proveedor usa spSetCostoProducto y spCrearStockDirecto', async () => {
      vi.mocked(dalProducto.spCreateProducto).mockResolvedValueOnce('prod-2')
      vi.mocked(dalProducto.spSetCostoProducto).mockResolvedValueOnce('costo-1')
      vi.mocked(dalProducto.spCrearStockDirecto).mockResolvedValueOnce(4)

      const res = await createProductoAction({
        idCategoria: VALID_UUID,
        nombre: 'Buzo',
        costoInicial: 2000,
        stock: [{ talle: 'L', cantidad: 4 }],
      })

      expect(res).toEqual({
        ok: true,
        data: { id: 'prod-2', itemsCreados: 4, cotizacionDesactualizada: false },
      })
      expect(dalProducto.spSetCostoProducto).toHaveBeenCalledOnce()
      expect(dalProducto.spCrearStockDirecto).toHaveBeenCalledOnce()
      expect(dalIngreso.spCrearIngresoConStock).not.toHaveBeenCalled()
    })

    it('si falla el stock, devuelve el error', async () => {
      vi.mocked(dalProducto.spCreateProducto).mockResolvedValueOnce('prod-3')
      vi.mocked(dalProducto.spSetCostoProducto).mockResolvedValueOnce('costo-2')
      vi.mocked(dalProducto.spCrearStockDirecto).mockRejectedValueOnce(new Error('error-stock'))

      const res = await createProductoAction({
        idCategoria: VALID_UUID,
        nombre: 'Pantalon',
        costoInicial: 2500,
        stock: [{ talle: 'S', cantidad: 2 }],
      })

      expect(res).toEqual({ ok: false, reason: 'error-stock' })
    })
  })
})
