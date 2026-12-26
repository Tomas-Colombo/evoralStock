import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthorizationError } from '@/lib/dal/errors'

const mockVerifySession = vi.fn()
const mockRequireModuleRole = vi.fn()
const mockRegistrarPago = vi.fn()
const mockAnularPago = vi.fn()
const mockRegistrarSaldoInicial = vi.fn()
const mockEliminarSaldoInicial = vi.fn()

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/utils/ip', () => ({ getClientIp: vi.fn().mockResolvedValue('127.0.0.1') }))
vi.mock('@/lib/dal/session', () => ({ verifySession: () => mockVerifySession() }))
vi.mock('@/lib/dal/guard', () => ({
  requireModuleRole: (...args: unknown[]) => mockRequireModuleRole(...args),
}))
vi.mock('@/lib/dal/cuenta-corriente/pago', () => ({
  registrarPagoProveedor: (...args: unknown[]) => mockRegistrarPago(...args),
  anularPagoProveedor: (...args: unknown[]) => mockAnularPago(...args),
}))
vi.mock('@/lib/dal/cuenta-corriente/cargo', () => ({
  registrarSaldoInicialProveedor: (...args: unknown[]) =>
    mockRegistrarSaldoInicial(...args),
  eliminarSaldoInicialProveedor: (...args: unknown[]) =>
    mockEliminarSaldoInicial(...args),
}))

import {
  anularPagoProveedorAction,
  eliminarSaldoInicialProveedorAction,
  registrarPagoProveedorAction,
  registrarSaldoInicialProveedorAction,
} from './actions'

const UUID_1 = '00000000-0000-4000-8000-000000000001'
const UUID_2 = '00000000-0000-4000-8000-000000000002'

describe('cuenta-corriente actions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockVerifySession.mockResolvedValue({ tenantId: 't-1', user: { id: 'u-1' } })
    mockRequireModuleRole.mockResolvedValue(undefined)
  })

  describe('registrarPagoProveedorAction', () => {
    const validInput = {
      idProveedor: UUID_1,
      fecha: '2026-03-25',
      monedaDeuda: 'ARS',
      monedaEntrega: 'ARS',
      montoEntrega: 1000,
      cotizacion: null,
      medioPago: 'efectivo',
      idCuentaDestino: null,
      referencia: null,
      idCargo: null,
      idOperacion: UUID_2,
    }

    it('rechaza sin permiso', async () => {
      mockRequireModuleRole.mockRejectedValueOnce(new AuthorizationError('no-permission'))
      const res = await registrarPagoProveedorAction(validInput)
      expect(res).toEqual({ ok: false, reason: 'no-permission' })
      expect(mockRegistrarPago).not.toHaveBeenCalled()
    })

    it('rechaza con módulo apagado', async () => {
      mockRequireModuleRole.mockRejectedValueOnce(new AuthorizationError('module-disabled'))
      const res = await registrarPagoProveedorAction(validInput)
      expect(res).toEqual({ ok: false, reason: 'module-disabled' })
      expect(mockRegistrarPago).not.toHaveBeenCalled()
    })

    it('rechaza payload inválido', async () => {
      const res = await registrarPagoProveedorAction({ ...validInput, montoEntrega: -10 })
      expect(res).toEqual({ ok: false, reason: 'monto-invalido' })
      expect(mockRegistrarPago).not.toHaveBeenCalled()
    })

    it('registra pago feliz', async () => {
      mockRegistrarPago.mockResolvedValueOnce({ ok: true, idPago: UUID_1 })
      const res = await registrarPagoProveedorAction(validInput)
      expect(res).toEqual({ ok: true, data: { idPago: UUID_1 } })
      expect(mockRegistrarPago).toHaveBeenCalledTimes(1)
    })
  })

  describe('anularPagoProveedorAction', () => {
    const validInput = { idPago: UUID_1, motivo: 'Error de monto' }

    it('rechaza sin permiso', async () => {
      mockRequireModuleRole.mockRejectedValueOnce(new AuthorizationError('no-permission'))
      expect(await anularPagoProveedorAction(validInput)).toEqual({
        ok: false,
        reason: 'no-permission',
      })
    })

    it('rechaza con módulo apagado', async () => {
      mockRequireModuleRole.mockRejectedValueOnce(new AuthorizationError('module-disabled'))
      expect(await anularPagoProveedorAction(validInput)).toEqual({
        ok: false,
        reason: 'module-disabled',
      })
    })

    it('rechaza payload inválido', async () => {
      expect(await anularPagoProveedorAction({ idPago: UUID_1, motivo: '   ' })).toEqual({
        ok: false,
        reason: 'motivo-invalido',
      })
    })

    it('anula pago feliz', async () => {
      mockAnularPago.mockResolvedValueOnce({ ok: true })
      expect(await anularPagoProveedorAction(validInput)).toEqual({ ok: true })
    })
  })

  describe('registrarSaldoInicialProveedorAction', () => {
    const validInput = {
      idProveedor: UUID_1,
      moneda: 'ARS',
      monto: 5000,
      fecha: '2026-03-01',
      fechaVencimiento: null,
    }

    it('rechaza sin permiso', async () => {
      mockRequireModuleRole.mockRejectedValueOnce(new AuthorizationError('no-permission'))
      expect(await registrarSaldoInicialProveedorAction(validInput)).toEqual({
        ok: false,
        reason: 'no-permission',
      })
    })

    it('rechaza con módulo apagado', async () => {
      mockRequireModuleRole.mockRejectedValueOnce(new AuthorizationError('module-disabled'))
      expect(await registrarSaldoInicialProveedorAction(validInput)).toEqual({
        ok: false,
        reason: 'module-disabled',
      })
    })

    it('rechaza payload inválido', async () => {
      expect(
        await registrarSaldoInicialProveedorAction({ ...validInput, monto: 0 }),
      ).toEqual({ ok: false, reason: 'monto-invalido' })
    })

    it('registra saldo inicial feliz', async () => {
      mockRegistrarSaldoInicial.mockResolvedValueOnce({ ok: true, idCargo: UUID_2 })
      expect(await registrarSaldoInicialProveedorAction(validInput)).toEqual({
        ok: true,
        data: { idCargo: UUID_2 },
      })
    })
  })

  describe('eliminarSaldoInicialProveedorAction', () => {
    const validInput = { idCargo: UUID_1 }

    it('rechaza sin permiso', async () => {
      mockRequireModuleRole.mockRejectedValueOnce(new AuthorizationError('no-permission'))
      expect(await eliminarSaldoInicialProveedorAction(validInput)).toEqual({
        ok: false,
        reason: 'no-permission',
      })
    })

    it('rechaza con módulo apagado', async () => {
      mockRequireModuleRole.mockRejectedValueOnce(new AuthorizationError('module-disabled'))
      expect(await eliminarSaldoInicialProveedorAction(validInput)).toEqual({
        ok: false,
        reason: 'module-disabled',
      })
    })

    it('rechaza payload inválido', async () => {
      expect(await eliminarSaldoInicialProveedorAction({ idCargo: 'bad' })).toEqual({
        ok: false,
        reason: 'cargo-not-found',
      })
    })

    it('elimina saldo inicial feliz', async () => {
      mockEliminarSaldoInicial.mockResolvedValueOnce({ ok: true })
      expect(await eliminarSaldoInicialProveedorAction(validInput)).toEqual({ ok: true })
    })
  })
})
