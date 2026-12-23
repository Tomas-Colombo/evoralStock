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

vi.mock('@/lib/utils/ip', () => ({
  getClientIp: vi.fn(async () => '192.168.1.50'),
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
  spCrearProductoCompleto: vi.fn(),
  updateProducto: vi.fn(),
}))

vi.mock('@/lib/dal/inventario/ingreso', () => ({
  spCrearIngresoCompleto: vi.fn(),
  spConfirmarIngreso: vi.fn(),
  spImportarRemito: vi.fn(),
  spCancelarIngreso: vi.fn(),
  spCompletarCostoIngreso: vi.fn(),
}))

vi.mock('@/lib/dal/inventario/proveedor', () => ({
  getProveedor: vi.fn(),
}))

const VALID_UUID = '3f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
const VALID_PROV_UUID = '4f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'

describe('Altas atómicas (REQ-ALTA-01 y REQ-ALTA-02)', () => {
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

    // REQ-ALTA-01: la verificación de duplicados y el rollback ocurren en sp_crear_ingreso_completo.
    it('remito duplicado en el SP devuelve remito-duplicado sin crear nada', async () => {
      vi.mocked(dalIngreso.spCrearIngresoCompleto).mockRejectedValueOnce(
        new Error('remito-duplicado: R-001'),
      )

      const res = await crearIngresoCompletoAction(baseInput)

      expect(res).toEqual({ ok: false, reason: 'remito-duplicado: R-001' })
    })

    it('si falla spCrearIngresoCompleto, devuelve el error sin necesitar compensación TS', async () => {
      vi.mocked(dalIngreso.spCrearIngresoCompleto).mockRejectedValueOnce(new Error('fallo-importar'))

      const res = await crearIngresoCompletoAction(baseInput)

      expect(dalIngreso.spCancelarIngreso).not.toHaveBeenCalled()
      expect(res).toEqual({ ok: false, reason: 'fallo-importar' })
    })

    it('alta exitosa devuelve id e itemsGenerados del SP', async () => {
      vi.mocked(dalIngreso.spCrearIngresoCompleto).mockResolvedValueOnce({
        idIngreso: 'ing-1',
        itemsGenerados: 2,
      })

      const res = await crearIngresoCompletoAction(baseInput)

      expect(res).toEqual({
        ok: true,
        data: { id: 'ing-1', itemsGenerados: 2, cotizacionDesactualizada: false },
      })
    })
  })

  describe('createProductoAction', () => {
    // REQ-ALTA-02: todo el alta ocurre en sp_crear_producto_completo.
    it('con proveedor y stock llama a spCrearProductoCompleto con idProveedor', async () => {
      vi.mocked(dalProveedor.getProveedor).mockResolvedValueOnce({
        id_proveedor: VALID_PROV_UUID,
        tipo: 'mayorista',
      } as never)
      vi.mocked(dalProducto.spCrearProductoCompleto).mockResolvedValueOnce({
        idProducto: 'prod-1',
        itemsCreados: 3,
      })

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
      expect(dalProducto.spCrearProductoCompleto).toHaveBeenCalledWith(
        expect.objectContaining({
          idProveedor: VALID_PROV_UUID,
          tipoIngreso: 'compra',
          costoInicial: 1500,
          ip: '192.168.1.50',
        }),
      )
    })

    it('sin proveedor llama a spCrearProductoCompleto con idProveedor null', async () => {
      vi.mocked(dalProducto.spCrearProductoCompleto).mockResolvedValueOnce({
        idProducto: 'prod-2',
        itemsCreados: 4,
      })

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
      expect(dalProducto.spCrearProductoCompleto).toHaveBeenCalledWith(
        expect.objectContaining({
          idProveedor: null,
          costoInicial: 2000,
        }),
      )
    })

    it('si falla el SP, devuelve el error', async () => {
      vi.mocked(dalProducto.spCrearProductoCompleto).mockRejectedValueOnce(new Error('error-stock'))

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
