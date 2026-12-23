import { describe, expect, it, vi, beforeEach } from 'vitest'
import {
  crearRevendedora,
  editarRevendedora,
  bajaRevendedora,
  spCrearRevendedoraConComision,
  spDescartarAltaRevendedora,
} from '@/lib/dal/revendedoras/revendedora'
import { inviteRevendedora } from '@/lib/dal/revendedoras/acceso'
import * as guard from '@/lib/dal/guard'
import * as sessionModule from '@/lib/dal/session'
import { AuthorizationError } from '@/lib/dal/errors'
import { revalidatePath } from 'next/cache'

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}))

vi.mock('@/lib/utils/ip', () => ({
  getClientIp: vi.fn(async () => '192.168.1.50'),
}))

vi.mock('@/lib/dal/session', () => ({
  verifySession: vi.fn(),
}))

vi.mock('@/lib/dal/guard', async (importOriginal) => {
  const actual = await importOriginal<typeof guard>()
  return {
    ...actual,
    requireModuleRole: vi.fn(),
  }
})

vi.mock('@/lib/dal/revendedoras/revendedora', () => ({
  crearRevendedora: vi.fn(),
  editarRevendedora: vi.fn(),
  bajaRevendedora: vi.fn(),
  spCrearRevendedoraConComision: vi.fn(),
  spDescartarAltaRevendedora: vi.fn(),
}))

vi.mock('@/lib/dal/revendedoras/acceso', () => ({
  inviteRevendedora: vi.fn(),
}))

import {
  crearRevendedoraAction,
  crearRevendedoraUnificadaAction,
  editarRevendedoraAction,
  bajaRevendedoraAction,
} from './actions'

describe('revendedoras actions', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(sessionModule.verifySession).mockResolvedValue({} as unknown as sessionModule.Session)
  })

  describe('crearRevendedoraUnificadaAction', () => {
    it('falla con no-permission si el usuario no tiene permiso revendedoras/crear', async () => {
      vi.mocked(guard.requireModuleRole).mockRejectedValueOnce(new AuthorizationError('no-permission'))

      const res = await crearRevendedoraUnificadaAction({
        nombre: 'Lucia',
        apellido: 'Vera',
      })

      expect(res).toEqual({ ok: false, reason: 'no-permission' })
      expect(crearRevendedora).not.toHaveBeenCalled()
    })

    it('falla con module-disabled si el módulo revendedoras está apagado', async () => {
      vi.mocked(guard.requireModuleRole).mockRejectedValueOnce(new AuthorizationError('module-disabled'))

      const res = await crearRevendedoraUnificadaAction({
        nombre: 'Lucia',
        apellido: 'Vera',
      })

      expect(res).toEqual({ ok: false, reason: 'module-disabled' })
      expect(crearRevendedora).not.toHaveBeenCalled()
    })

    it('falla con no-permission si quiere crear acceso y no tiene administracion/crear', async () => {
      vi.mocked(guard.requireModuleRole).mockImplementation(async (_session, modulo, accion) => {
        if (modulo === 'administracion' && accion === 'crear') {
          throw new AuthorizationError('no-permission')
        }
      })

      const res = await crearRevendedoraUnificadaAction({
        nombre: 'Lucia',
        apellido: 'Vera',
        email: 'lucia@test.com',
        crear_acceso: true,
        password_acceso: 'Password123!',
      })

      expect(res).toEqual({ ok: false, reason: 'no-permission' })
      expect(crearRevendedora).not.toHaveBeenCalled()
    })

    // REQ-ALTA-05: el alta unificada delega en spCrearRevendedoraConComision.
    it('alta simple: exige revendedoras/crear y crea la revendedora', async () => {
      vi.mocked(spCrearRevendedoraConComision).mockResolvedValue({ ok: true, data: 'rev-uuid-1' })

      const res = await crearRevendedoraUnificadaAction({
        nombre: 'Lucia',
        apellido: 'Vera',
        email: 'lucia@test.com',
      })

      expect(guard.requireModuleRole).toHaveBeenCalledWith(expect.anything(), 'revendedoras', 'crear')
      expect(spCrearRevendedoraConComision).toHaveBeenCalledWith({
        nombre: 'Lucia',
        apellido: 'Vera',
        email: 'lucia@test.com',
        ip: '192.168.1.50',
      })
      expect(res).toEqual({ ok: true, data: 'rev-uuid-1' })
      expect(revalidatePath).toHaveBeenCalledWith('/revendedores')
    })

    it('alta con acceso: exige administracion/crear y revendedoras/editar, e invoca inviteRevendedora', async () => {
      vi.mocked(spCrearRevendedoraConComision).mockResolvedValue({ ok: true, data: 'rev-uuid-2' })
      vi.mocked(inviteRevendedora).mockResolvedValue({ ok: true, data: { id: 'user-uuid-2' } })

      const res = await crearRevendedoraUnificadaAction({
        nombre: 'Lucia',
        apellido: 'Vera',
        email: 'lucia@test.com',
        crear_acceso: true,
        password_acceso: 'Password123!',
      })

      expect(guard.requireModuleRole).toHaveBeenCalledWith(expect.anything(), 'revendedoras', 'crear')
      expect(guard.requireModuleRole).toHaveBeenCalledWith(expect.anything(), 'administracion', 'crear')
      expect(guard.requireModuleRole).toHaveBeenCalledWith(expect.anything(), 'revendedoras', 'editar')
      expect(inviteRevendedora).toHaveBeenCalledWith(expect.anything(), {
        idRevendedora: 'rev-uuid-2',
        email: 'lucia@test.com',
        nombreCompleto: 'Lucia Vera',
        password: 'Password123!',
      })
      expect(res).toEqual({ ok: true, data: 'rev-uuid-2' })
    })

    it('alta con comision propia: exige revendedoras/editar y envía comisionPropia al SP', async () => {
      vi.mocked(spCrearRevendedoraConComision).mockResolvedValue({ ok: true, data: 'rev-uuid-3' })

      const res = await crearRevendedoraUnificadaAction({
        nombre: 'Lucia',
        apellido: 'Vera',
        email: 'lucia@test.com',
        comision_propia: 15,
      })

      expect(guard.requireModuleRole).toHaveBeenCalledWith(expect.anything(), 'revendedoras', 'crear')
      expect(guard.requireModuleRole).toHaveBeenCalledWith(expect.anything(), 'revendedoras', 'editar')
      expect(spCrearRevendedoraConComision).toHaveBeenCalledWith(
        expect.objectContaining({
          nombre: 'Lucia',
          apellido: 'Vera',
          email: 'lucia@test.com',
          comisionPropia: 15,
        }),
      )
      expect(res).toEqual({ ok: true, data: 'rev-uuid-3' })
    })

    // REQ-ALTA-05: si falla el invite, descarta con spDescartarAltaRevendedora (antes bajaRevendedora).
    it('si falla el acceso, llama a spDescartarAltaRevendedora y devuelve ese error', async () => {
      vi.mocked(spCrearRevendedoraConComision).mockResolvedValue({ ok: true, data: 'rev-uuid-4' })
      vi.mocked(inviteRevendedora).mockResolvedValue({ ok: false, reason: 'email-ya-registrado' })
      vi.mocked(spDescartarAltaRevendedora).mockResolvedValue({ ok: true })

      const res = await crearRevendedoraUnificadaAction({
        nombre: 'Lucia',
        apellido: 'Vera',
        email: 'lucia@test.com',
        crear_acceso: true,
        password_acceso: 'Password123!',
      })

      expect(spDescartarAltaRevendedora).toHaveBeenCalledWith('rev-uuid-4', '192.168.1.50')
      expect(res).toEqual({ ok: false, reason: 'email-ya-registrado' })
    })

    it('si falla la comisión en el SP, devuelve ese error y NO descarta', async () => {
      vi.mocked(spCrearRevendedoraConComision).mockResolvedValue({
        ok: false,
        reason: 'regla-superpuesta',
      })

      const res = await crearRevendedoraUnificadaAction({
        nombre: 'Lucia',
        apellido: 'Vera',
        email: 'lucia@test.com',
        comision_propia: 15,
      })

      expect(spDescartarAltaRevendedora).not.toHaveBeenCalled()
      expect(res).toEqual({ ok: false, reason: 'regla-superpuesta' })
    })
  })

  describe('crearRevendedoraAction', () => {
    it('falla con no-permission si el usuario no tiene revendedoras/crear', async () => {
      vi.mocked(guard.requireModuleRole).mockRejectedValueOnce(new AuthorizationError('no-permission'))

      const res = await crearRevendedoraAction({ nombre: 'A', apellido: 'B' })

      expect(res).toEqual({ ok: false, reason: 'no-permission' })
      expect(crearRevendedora).not.toHaveBeenCalled()
    })

    it('falla con module-disabled si el módulo revendedoras está apagado', async () => {
      vi.mocked(guard.requireModuleRole).mockRejectedValueOnce(new AuthorizationError('module-disabled'))

      const res = await crearRevendedoraAction({ nombre: 'A', apellido: 'B' })

      expect(res).toEqual({ ok: false, reason: 'module-disabled' })
      expect(crearRevendedora).not.toHaveBeenCalled()
    })

    it('pasa por las 3 puertas: requireModuleRole -> safeParse -> DAL', async () => {
      vi.mocked(crearRevendedora).mockResolvedValue({ ok: true, data: 'uuid-1' })
      
      const payload = { nombre: 'A', apellido: 'B' }
      const res = await crearRevendedoraAction(payload)
      
      expect(guard.requireModuleRole).toHaveBeenCalledWith(expect.anything(), 'revendedoras', 'crear')
      expect(crearRevendedora).toHaveBeenCalledWith(payload)
      expect(res.ok).toBe(true)
      expect(revalidatePath).toHaveBeenCalledWith('/revendedores')
    })

    it('falla con payload-invalido si Zod rechaza', async () => {
      const payload = { nombre: 123 }
      const res = await crearRevendedoraAction(payload)
      
      expect(guard.requireModuleRole).toHaveBeenCalled()
      expect(crearRevendedora).not.toHaveBeenCalled()
      expect(res).toEqual({ ok: false, reason: 'payload-invalido' })
    })
  })

  describe('editarRevendedoraAction', () => {
    it('falla con no-permission si el usuario no tiene revendedoras/editar', async () => {
      vi.mocked(guard.requireModuleRole).mockRejectedValueOnce(new AuthorizationError('no-permission'))

      const id = '123e4567-e89b-12d3-a456-426614174000'
      const res = await editarRevendedoraAction(id, { nombre: 'A', apellido: 'B' })

      expect(res).toEqual({ ok: false, reason: 'no-permission' })
      expect(editarRevendedora).not.toHaveBeenCalled()
    })

    it('falla con module-disabled si el módulo está apagado', async () => {
      vi.mocked(guard.requireModuleRole).mockRejectedValueOnce(new AuthorizationError('module-disabled'))

      const id = '123e4567-e89b-12d3-a456-426614174000'
      const res = await editarRevendedoraAction(id, { nombre: 'A', apellido: 'B' })

      expect(res).toEqual({ ok: false, reason: 'module-disabled' })
      expect(editarRevendedora).not.toHaveBeenCalled()
    })

    it('pasa por las 3 puertas', async () => {
      vi.mocked(editarRevendedora).mockResolvedValue({ ok: true })
      
      const id = '123e4567-e89b-12d3-a456-426614174000'
      const payload = { nombre: 'A', apellido: 'B' }
      const res = await editarRevendedoraAction(id, payload)
      
      expect(guard.requireModuleRole).toHaveBeenCalledWith(expect.anything(), 'revendedoras', 'editar')
      expect(editarRevendedora).toHaveBeenCalledWith(id, payload)
      expect(res.ok).toBe(true)
      expect(revalidatePath).toHaveBeenCalledWith('/revendedores')
      expect(revalidatePath).toHaveBeenCalledWith(`/revendedores/${id}`)
    })

    it('falla si el id no es UUID', async () => {
      const res = await editarRevendedoraAction('no-uuid', { nombre: 'A', apellido: 'B' })
      expect(editarRevendedora).not.toHaveBeenCalled()
      expect(res).toEqual({ ok: false, reason: 'payload-invalido' })
    })
  })

  describe('bajaRevendedoraAction', () => {
    it('falla con no-permission si el usuario no tiene revendedoras/eliminar', async () => {
      vi.mocked(guard.requireModuleRole).mockRejectedValueOnce(new AuthorizationError('no-permission'))

      const id = '123e4567-e89b-12d3-a456-426614174000'
      const res = await bajaRevendedoraAction(id)

      expect(res).toEqual({ ok: false, reason: 'no-permission' })
      expect(bajaRevendedora).not.toHaveBeenCalled()
    })

    it('falla con module-disabled si el módulo está apagado', async () => {
      vi.mocked(guard.requireModuleRole).mockRejectedValueOnce(new AuthorizationError('module-disabled'))

      const id = '123e4567-e89b-12d3-a456-426614174000'
      const res = await bajaRevendedoraAction(id)

      expect(res).toEqual({ ok: false, reason: 'module-disabled' })
      expect(bajaRevendedora).not.toHaveBeenCalled()
    })

    it('pasa por las 3 puertas', async () => {
      vi.mocked(bajaRevendedora).mockResolvedValue({ ok: true })
      
      const id = '123e4567-e89b-12d3-a456-426614174000'
      const res = await bajaRevendedoraAction(id)
      
      expect(guard.requireModuleRole).toHaveBeenCalledWith(expect.anything(), 'revendedoras', 'eliminar')
      expect(bajaRevendedora).toHaveBeenCalledWith(id)
      expect(res.ok).toBe(true)
    })

    it('falla si el id no es UUID', async () => {
      const res = await bajaRevendedoraAction('no-uuid')
      expect(bajaRevendedora).not.toHaveBeenCalled()
      expect(res).toEqual({ ok: false, reason: 'payload-invalido' })
    })
  })

  describe('REQ-RV-ACC-42: rechazo de sesión de revendedora en acciones administrativas', () => {
    const revendedoraSession = {
      user: { id: 'user-rev-1', email: 'rev@test.com' },
      tenantId: 'tenant-1',
      rolId: 'rol-rev',
      rolNombre: 'Revendedora',
      permisos: { revendedoras: ['ver_propio', 'vender'] },
      modulosHabilitados: ['revendedoras'],
      subdominioOk: true,
      idRevendedora: 'rev-uuid-1',
      marca: { nombre: 'Test', logoUrl: null },
    } as sessionModule.Session

    beforeEach(() => {
      vi.mocked(sessionModule.verifySession).mockResolvedValue(revendedoraSession)
      vi.mocked(guard.requireModuleRole).mockRejectedValue(new AuthorizationError('no-permission'))
    })

    it('crearRevendedoraUnificadaAction rechaza sesión de revendedora', async () => {
      const res = await crearRevendedoraUnificadaAction({ nombre: 'X', apellido: 'Y' })
      expect(res).toEqual({ ok: false, reason: 'no-permission' })
    })

    it('crearRevendedoraAction rechaza sesión de revendedora', async () => {
      const res = await crearRevendedoraAction({ nombre: 'X', apellido: 'Y' })
      expect(res).toEqual({ ok: false, reason: 'no-permission' })
    })

    it('editarRevendedoraAction rechaza sesión de revendedora', async () => {
      const res = await editarRevendedoraAction('123e4567-e89b-12d3-a456-426614174000', {
        nombre: 'X',
        apellido: 'Y',
      })
      expect(res).toEqual({ ok: false, reason: 'no-permission' })
    })

    it('bajaRevendedoraAction rechaza sesión de revendedora', async () => {
      const res = await bajaRevendedoraAction('123e4567-e89b-12d3-a456-426614174000')
      expect(res).toEqual({ ok: false, reason: 'no-permission' })
    })
  })

  describe('normalización de nombre propio en altas (y no en edición)', () => {
    it('crearRevendedoraUnificadaAction normaliza nombre y apellido antes de crear y armar nombreCompleto', async () => {
      vi.mocked(spCrearRevendedoraConComision).mockResolvedValue({ ok: true, data: 'rev-10' })
      vi.mocked(inviteRevendedora).mockResolvedValue({ ok: true, data: { idUsuario: 'u-10' } } as never)

      const res = await crearRevendedoraUnificadaAction({
        nombre: '  ANA   lucía ',
        apellido: "o'connor-gil",
        crear_acceso: true,
        email: 'ana@test.com',
        password_acceso: 'secret123',
      })

      expect(res).toEqual({ ok: true, data: 'rev-10' })
      expect(spCrearRevendedoraConComision).toHaveBeenCalledWith(
        expect.objectContaining({
          nombre: 'Ana Lucía',
          apellido: "O'Connor-Gil",
        }),
      )
      expect(inviteRevendedora).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          nombreCompleto: "Ana Lucía O'Connor-Gil",
        }),
      )
    })

    it('crearRevendedoraAction normaliza nombre y apellido antes de enviar al DAL', async () => {
      vi.mocked(crearRevendedora).mockResolvedValue({ ok: true, data: 'rev-11' })

      const res = await crearRevendedoraAction({
        nombre: 'JUAN pablo',
        apellido: 'ñáñez',
      })

      expect(res).toEqual({ ok: true, data: 'rev-11' })
      expect(crearRevendedora).toHaveBeenCalledWith(
        expect.objectContaining({
          nombre: 'Juan Pablo',
          apellido: 'Ñáñez',
        }),
      )
    })

    it('editarRevendedoraAction NO normaliza nombre ni apellido', async () => {
      vi.mocked(editarRevendedora).mockResolvedValue({ ok: true })
      const id = '123e4567-e89b-12d3-a456-426614174000'

      await editarRevendedoraAction(id, {
        nombre: 'JUAN pablo',
        apellido: 'de la cruz',
      })

      expect(editarRevendedora).toHaveBeenCalledWith(
        id,
        expect.objectContaining({
          nombre: 'JUAN pablo',
          apellido: 'de la cruz',
        }),
      )
    })
  })
})
