import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthorizationError } from '@/lib/dal/errors'
import {
  corregirCostoIngresoAction,
  corregirCostoProductoAction,
  leerAvisosCorreccionIngresoAction,
  leerAvisosCorreccionProductoAction,
} from './costos'
import * as dalCorreccion from '@/lib/dal/inventario/correccion-costo'
import * as dalProducto from '@/lib/dal/inventario/producto'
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
}))

vi.mock('@/lib/dal/inventario/producto', () => ({
  spSetCostoProducto: vi.fn(),
}))

vi.mock('@/lib/dal/inventario/correccion-costo', () => ({
  getContextoCorreccionProducto: vi.fn(),
  getAvisosCorreccionProducto: vi.fn(),
  getAvisosCorreccionIngresoProducto: vi.fn(),
  spCorregirCostoIngresoProducto: vi.fn(),
}))

const ID_PRODUCTO = '3f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
const ID_PRODUCTO_OTRO_TENANT = '9a1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
const ID_INGRESO = '4f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'

describe('costos actions — REQ-CORR-01 y REQ-CORR-07', () => {
  const fakeSession = {
    tenantId: 'tenant-123',
    user: { id: 'user-456' },
    rol: {
      permisos: {
        inventario: ['ver', 'crear', 'cargar_costos', 'ver_costos'],
      },
    },
    modulosHabilitados: ['inventario'],
  } as unknown as sessionModule.Session

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(sessionModule.verifySession).mockResolvedValue(fakeSession)
    vi.mocked(guardModule.requireModuleRole).mockResolvedValue(undefined)
  })

  describe('corregirCostoProductoAction (REQ-CORR-01)', () => {
    it('Feliz ARS: llama a spSetCostoProducto con motivo "corrección: <motivo>" o "corrección"', async () => {
      vi.mocked(dalCorreccion.getContextoCorreccionProducto).mockResolvedValue({
        idProducto: ID_PRODUCTO,
        vigente: {
          costo: 5000,
          moneda: 'ARS',
          costoOriginalUsd: null,
          cotizacionAplicada: null,
          cotizacionFechaValor: null,
        },
      })
      vi.mocked(dalProducto.spSetCostoProducto).mockResolvedValue('costo-nuevo-id')

      const res = await corregirCostoProductoAction({
        idProducto: ID_PRODUCTO,
        costo: 4000,
        motivo: '  error de carga  ',
      })

      expect(res).toEqual({ ok: true })
      expect(dalProducto.spSetCostoProducto).toHaveBeenCalledWith({
        idProducto: ID_PRODUCTO,
        costo: 4000,
        moneda: 'ARS',
        motivo: 'corrección: error de carga',
      })

      const resSinMotivo = await corregirCostoProductoAction({
        idProducto: ID_PRODUCTO,
        costo: 3500,
        motivo: '   ',
      })
      expect(resSinMotivo).toEqual({ ok: true })
      expect(dalProducto.spSetCostoProducto).toHaveBeenLastCalledWith({
        idProducto: ID_PRODUCTO,
        costo: 3500,
        moneda: 'ARS',
        motivo: 'corrección',
      })
    })

    it('REQ-CORR-07 Feliz USD: convierte con la cotización guardada en costo_producto', async () => {
      vi.mocked(dalCorreccion.getContextoCorreccionProducto).mockResolvedValue({
        idProducto: ID_PRODUCTO,
        vigente: {
          costo: 10000,
          moneda: 'USD',
          costoOriginalUsd: 10,
          cotizacionAplicada: 1000,
          cotizacionFechaValor: '2026-12-10',
        },
      })
      vi.mocked(dalProducto.spSetCostoProducto).mockResolvedValue('costo-usd-id')

      const res = await corregirCostoProductoAction({
        idProducto: ID_PRODUCTO,
        costo: 8,
        motivo: 'ajuste usd',
      })

      expect(res).toEqual({ ok: true })
      expect(dalProducto.spSetCostoProducto).toHaveBeenCalledWith({
        idProducto: ID_PRODUCTO,
        costo: 8000,
        moneda: 'USD',
        motivo: 'corrección: ajuste usd',
        costoOriginalUsd: 8,
        cotizacionAplicada: 1000,
        cotizacionFechaValor: '2026-12-10',
      })
    })

    it('N1: operador sin crear, cargar_costos o ver_costos → no-permission', async () => {
      for (const accionFaltante of ['crear', 'cargar_costos', 'ver_costos']) {
        vi.mocked(guardModule.requireModuleRole).mockImplementation(async (_s, _m, accion) => {
          if (accion === accionFaltante) throw new AuthorizationError('no-permission')
        })

        const res = await corregirCostoProductoAction({
          idProducto: ID_PRODUCTO,
          costo: 4000,
        })
        expect(res).toEqual({ ok: false, reason: 'no-permission' })
      }
      expect(dalProducto.spSetCostoProducto).not.toHaveBeenCalled()
    })

    it('N2: producto de otro tenant (RLS devuelve null) → producto-not-found, no llama a spSetCostoProducto', async () => {
      vi.mocked(dalCorreccion.getContextoCorreccionProducto).mockResolvedValue(null)

      const res = await corregirCostoProductoAction({
        idProducto: ID_PRODUCTO_OTRO_TENANT,
        costo: 4000,
      })

      expect(res).toEqual({ ok: false, reason: 'producto-not-found' })
      expect(dalCorreccion.getContextoCorreccionProducto).toHaveBeenCalledWith(ID_PRODUCTO_OTRO_TENANT)
      expect(dalProducto.spSetCostoProducto).not.toHaveBeenCalled()
    })

    it('N3: costo ≤ 0 o no numérico → costo-invalido; motivo > 200 → motivo-invalido (sin llegar al DAL)', async () => {
      const rZero = await corregirCostoProductoAction({ idProducto: ID_PRODUCTO, costo: 0 })
      expect(rZero).toEqual({ ok: false, reason: 'costo-invalido' })

      const rNeg = await corregirCostoProductoAction({ idProducto: ID_PRODUCTO, costo: -10 })
      expect(rNeg).toEqual({ ok: false, reason: 'costo-invalido' })

      const rRedondeaCero = await corregirCostoProductoAction({ idProducto: ID_PRODUCTO, costo: 0.004 })
      expect(rRedondeaCero).toEqual({ ok: false, reason: 'costo-invalido' })

      const rNan = await corregirCostoProductoAction({
        idProducto: ID_PRODUCTO,
        costo: Number.NaN,
      })
      expect(rNan).toEqual({ ok: false, reason: 'costo-invalido' })

      const rMotivo = await corregirCostoProductoAction({
        idProducto: ID_PRODUCTO,
        costo: 4000,
        motivo: 'x'.repeat(201),
      })
      expect(rMotivo).toEqual({ ok: false, reason: 'motivo-invalido' })

      expect(dalCorreccion.getContextoCorreccionProducto).not.toHaveBeenCalled()
      expect(dalProducto.spSetCostoProducto).not.toHaveBeenCalled()
    })

    it('REQ-CORR-01 N3: costo 0.004 en USD → costo-invalido; si spSetCostoProducto no devuelve id no es éxito', async () => {
      vi.mocked(dalCorreccion.getContextoCorreccionProducto).mockResolvedValue({
        idProducto: ID_PRODUCTO,
        vigente: {
          costo: 10000,
          moneda: 'USD',
          costoOriginalUsd: 10,
          cotizacionAplicada: 1000,
          cotizacionFechaValor: '2026-12-10',
        },
      })

      const rUsdCero = await corregirCostoProductoAction({ idProducto: ID_PRODUCTO, costo: 0.004 })
      expect(rUsdCero).toEqual({ ok: false, reason: 'costo-invalido' })
      expect(dalProducto.spSetCostoProducto).not.toHaveBeenCalled()

      vi.mocked(dalProducto.spSetCostoProducto).mockResolvedValue('')
      const rSinId = await corregirCostoProductoAction({ idProducto: ID_PRODUCTO, costo: 8 })
      expect(rSinId.ok).toBe(false)
    })

    it('N4: mismo costo que el vigente (ARS o USD) → costo-sin-cambios', async () => {
      vi.mocked(dalCorreccion.getContextoCorreccionProducto).mockResolvedValue({
        idProducto: ID_PRODUCTO,
        vigente: {
          costo: 5000,
          moneda: 'ARS',
          costoOriginalUsd: null,
          cotizacionAplicada: null,
          cotizacionFechaValor: null,
        },
      })

      const resArs = await corregirCostoProductoAction({ idProducto: ID_PRODUCTO, costo: 5000 })
      expect(resArs).toEqual({ ok: false, reason: 'costo-sin-cambios' })

      vi.mocked(dalCorreccion.getContextoCorreccionProducto).mockResolvedValue({
        idProducto: ID_PRODUCTO,
        vigente: {
          costo: 10000,
          moneda: 'USD',
          costoOriginalUsd: 10,
          cotizacionAplicada: 1000,
          cotizacionFechaValor: '2026-12-10',
        },
      })

      const resUsd = await corregirCostoProductoAction({ idProducto: ID_PRODUCTO, costo: 10 })
      expect(resUsd).toEqual({ ok: false, reason: 'costo-sin-cambios' })
      expect(dalProducto.spSetCostoProducto).not.toHaveBeenCalled()
    })

    it('N5: producto con moneda USD pero costoOriginalUsd null (dato viejo) se corrige en pesos', async () => {
      vi.mocked(dalCorreccion.getContextoCorreccionProducto).mockResolvedValue({
        idProducto: ID_PRODUCTO,
        vigente: {
          costo: 10000,
          moneda: 'USD',
          costoOriginalUsd: null,
          cotizacionAplicada: null,
          cotizacionFechaValor: null,
        },
      })
      vi.mocked(dalProducto.spSetCostoProducto).mockResolvedValue('costo-ars-id')

      const res = await corregirCostoProductoAction({ idProducto: ID_PRODUCTO, costo: 9500 })
      expect(res).toEqual({ ok: true })
      expect(dalProducto.spSetCostoProducto).toHaveBeenCalledWith({
        idProducto: ID_PRODUCTO,
        costo: 9500,
        moneda: 'ARS',
        motivo: 'corrección',
      })
    })
  })

  describe('corregirCostoIngresoAction', () => {
    it('exige crear + cargar_costos + ver_costos y delega al DAL', async () => {
      vi.mocked(dalCorreccion.spCorregirCostoIngresoProducto).mockResolvedValue({
        lineasCorregidas: 2,
        unidadesActualizadas: 5,
        unidadesVendidas: 1,
        costoProductoActualizado: true,
      })

      const res = await corregirCostoIngresoAction({
        idIngreso: ID_INGRESO,
        idProducto: ID_PRODUCTO,
        costo: 800,
        motivo: '  acordado  ',
      })

      expect(res).toEqual({
        ok: true,
        data: {
          lineasCorregidas: 2,
          unidadesActualizadas: 5,
          unidadesVendidas: 1,
          costoProductoActualizado: true,
        },
      })
      expect(dalCorreccion.spCorregirCostoIngresoProducto).toHaveBeenCalledWith({
        idIngreso: ID_INGRESO,
        idProducto: ID_PRODUCTO,
        costo: 800,
        motivo: 'acordado',
      })
    })

    it('casos negativos: cada permiso faltante, costo 0.004/0/NaN, motivo > 200 y slug del SP propagado', async () => {
      for (const accionFaltante of ['crear', 'cargar_costos', 'ver_costos']) {
        vi.mocked(guardModule.requireModuleRole).mockImplementation(async (_s, _m, accion) => {
          if (accion === accionFaltante) throw new AuthorizationError('no-permission')
        })
        const rPerm = await corregirCostoIngresoAction({
          idIngreso: ID_INGRESO,
          idProducto: ID_PRODUCTO,
          costo: 800,
        })
        expect(rPerm).toEqual({ ok: false, reason: 'no-permission' })
      }
      vi.mocked(guardModule.requireModuleRole).mockResolvedValue(undefined)

      expect(
        await corregirCostoIngresoAction({ idIngreso: ID_INGRESO, idProducto: ID_PRODUCTO, costo: 0.004 }),
      ).toEqual({ ok: false, reason: 'costo-invalido' })
      expect(
        await corregirCostoIngresoAction({ idIngreso: ID_INGRESO, idProducto: ID_PRODUCTO, costo: 0 }),
      ).toEqual({ ok: false, reason: 'costo-invalido' })
      expect(
        await corregirCostoIngresoAction({
          idIngreso: ID_INGRESO,
          idProducto: ID_PRODUCTO,
          costo: 800,
          motivo: 'm'.repeat(201),
        }),
      ).toEqual({ ok: false, reason: 'motivo-invalido' })

      vi.mocked(dalCorreccion.spCorregirCostoIngresoProducto).mockRejectedValue(
        new Error('sp_corregir_costo_ingreso_producto: costo-pendiente'),
      )
      expect(
        await corregirCostoIngresoAction({ idIngreso: ID_INGRESO, idProducto: ID_PRODUCTO, costo: 800 }),
      ).toEqual({ ok: false, reason: 'costo-pendiente' })
    })
  })

  describe('actions de lectura de avisos (REQ-CORR-05)', () => {
    it('leerAvisosCorreccionProductoAction valida permisos, zod y devuelve avisos', async () => {
      vi.mocked(dalCorreccion.getAvisosCorreccionProducto).mockResolvedValue({
        moneda: 'ARS',
        costoActual: 5000,
        cotizacionAplicada: null,
        usdSinOriginal: false,
        unidadesACambiar: 6,
        unidadesVendidas: 2,
        unidadesConsignacion: 1,
      })

      const res = await leerAvisosCorreccionProductoAction({ idProducto: ID_PRODUCTO })
      expect(res.ok).toBe(true)

      vi.mocked(dalCorreccion.getAvisosCorreccionProducto).mockResolvedValue(null)
      expect(await leerAvisosCorreccionProductoAction({ idProducto: ID_PRODUCTO_OTRO_TENANT })).toEqual({
        ok: false,
        reason: 'producto-not-found',
      })

      expect(await leerAvisosCorreccionProductoAction({ idProducto: 'no-uuid' })).toEqual({
        ok: false,
        reason: 'producto-not-found',
      })

      for (const accionFaltante of ['crear', 'cargar_costos', 'ver_costos']) {
        vi.mocked(guardModule.requireModuleRole).mockImplementation(async (_s, _m, accion) => {
          if (accion === accionFaltante) throw new AuthorizationError('no-permission')
        })
        expect(await leerAvisosCorreccionProductoAction({ idProducto: ID_PRODUCTO })).toEqual({
          ok: false,
          reason: 'no-permission',
        })
      }
      vi.mocked(guardModule.requireModuleRole).mockResolvedValue(undefined)
    })

    it('leerAvisosCorreccionIngresoAction valida permisos, zod y devuelve avisos', async () => {
      vi.mocked(dalCorreccion.getAvisosCorreccionIngresoProducto).mockResolvedValue({
        tipoIngreso: 'consignacion',
        unidadesACambiar: 3,
        unidadesVendidas: 2,
        lineasEnIngreso: 1,
        moneda: 'ARS',
        costoActual: 1000,
        cotizacionIngreso: null,
        cotizacionProducto: null,
        actualizaCostoProducto: false,
        usdSinOriginal: false,
      })

      const res = await leerAvisosCorreccionIngresoAction({
        idIngreso: ID_INGRESO,
        idProducto: ID_PRODUCTO,
      })
      expect(res.ok).toBe(true)

      expect(
        await leerAvisosCorreccionIngresoAction({ idIngreso: 'no-uuid', idProducto: ID_PRODUCTO }),
      ).toEqual({ ok: false, reason: 'ingreso-not-found' })

      expect(
        await leerAvisosCorreccionIngresoAction({ idIngreso: ID_INGRESO, idProducto: 'no-uuid' }),
      ).toEqual({ ok: false, reason: 'ingreso-detalle-not-found' })

      for (const accionFaltante of ['crear', 'cargar_costos', 'ver_costos']) {
        vi.mocked(guardModule.requireModuleRole).mockImplementation(async (_s, _m, accion) => {
          if (accion === accionFaltante) throw new AuthorizationError('no-permission')
        })
        expect(
          await leerAvisosCorreccionIngresoAction({ idIngreso: ID_INGRESO, idProducto: ID_PRODUCTO }),
        ).toEqual({ ok: false, reason: 'no-permission' })
      }
    })
  })
})
