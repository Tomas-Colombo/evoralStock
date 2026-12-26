import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthorizationError } from '@/lib/dal/errors'

const mockVerifySession = vi.fn()
const mockRequireModuleRole = vi.fn()
const mockCambiarCondicionIngreso = vi.fn()
const mockSetCondicionProveedor = vi.fn()

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/utils/ip', () => ({ getClientIp: vi.fn().mockResolvedValue('127.0.0.1') }))
vi.mock('@/lib/dal/session', () => ({ verifySession: () => mockVerifySession() }))
vi.mock('@/lib/dal/guard', () => ({
  requireModuleRole: (...args: unknown[]) => mockRequireModuleRole(...args),
}))
vi.mock('@/lib/dal/cuenta-corriente/condicion', () => ({
  cambiarCondicionIngreso: (...args: unknown[]) => mockCambiarCondicionIngreso(...args),
  setCondicionProveedor: (...args: unknown[]) => mockSetCondicionProveedor(...args),
}))

import {
  cambiarCondicionIngresoAction,
  setCondicionProveedorAction,
} from './actions'

const UUID_1 = '00000000-0000-4000-8000-000000000001'

describe('lib/cuenta-corriente/actions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockVerifySession.mockResolvedValue({ tenantId: 't-1', user: { id: 'u-1' } })
    mockRequireModuleRole.mockResolvedValue(undefined)
  })

  describe('cambiarCondicionIngresoAction', () => {
    const valid = { idIngreso: UUID_1, condicion: 'cuenta_corriente', plazoDias: 30 }

    it('rechaza sin permiso', async () => {
      mockRequireModuleRole.mockRejectedValueOnce(new AuthorizationError('no-permission'))
      expect(await cambiarCondicionIngresoAction(valid)).toEqual({
        ok: false,
        reason: 'no-permission',
      })
    })

    it('rechaza con módulo apagado', async () => {
      mockRequireModuleRole.mockRejectedValueOnce(new AuthorizationError('module-disabled'))
      expect(await cambiarCondicionIngresoAction(valid)).toEqual({
        ok: false,
        reason: 'module-disabled',
      })
    })

    it('rechaza payload inválido', async () => {
      expect(
        await cambiarCondicionIngresoAction({
          idIngreso: UUID_1,
          condicion: 'contado',
          plazoDias: 15,
        }),
      ).toEqual({ ok: false, reason: 'plazo-invalido' })
    })

    it('cambia condición feliz', async () => {
      mockCambiarCondicionIngreso.mockResolvedValueOnce({ ok: true })
      expect(await cambiarCondicionIngresoAction(valid)).toEqual({ ok: true })
    })
  })

  describe('setCondicionProveedorAction', () => {
    const valid = {
      idProveedor: UUID_1,
      condicion: 'cuenta_corriente',
      plazoDias: 30,
      moneda: 'USD',
    }

    it('rechaza sin permiso', async () => {
      mockRequireModuleRole.mockRejectedValueOnce(new AuthorizationError('no-permission'))
      expect(await setCondicionProveedorAction(valid)).toEqual({
        ok: false,
        reason: 'no-permission',
      })
    })

    it('rechaza con módulo apagado', async () => {
      mockRequireModuleRole.mockRejectedValueOnce(new AuthorizationError('module-disabled'))
      expect(await setCondicionProveedorAction(valid)).toEqual({
        ok: false,
        reason: 'module-disabled',
      })
    })

    it('rechaza payload inválido', async () => {
      expect(
        await setCondicionProveedorAction({ ...valid, plazoDias: 999 }),
      ).toEqual({ ok: false, reason: 'plazo-invalido' })
    })

    it('guarda condición feliz', async () => {
      mockSetCondicionProveedor.mockResolvedValueOnce({ ok: true })
      expect(await setCondicionProveedorAction(valid)).toEqual({ ok: true })
    })
  })
})
