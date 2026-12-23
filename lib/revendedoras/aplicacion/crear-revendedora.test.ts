import { beforeEach, describe, expect, it, vi } from 'vitest'

const spCrearRevendedoraConComisionMock = vi.fn()
const spDescartarAltaRevendedoraMock = vi.fn()
const inviteRevendedoraMock = vi.fn()

vi.mock('@/lib/dal/revendedoras/revendedora', () => ({
  spCrearRevendedoraConComision: (...args: unknown[]) => spCrearRevendedoraConComisionMock(...args),
  spDescartarAltaRevendedora: (...args: unknown[]) => spDescartarAltaRevendedoraMock(...args),
}))

vi.mock('@/lib/dal/revendedoras/acceso', () => ({
  inviteRevendedora: (...args: unknown[]) => inviteRevendedoraMock(...args),
}))

import { crearRevendedoraConAccesoYComision } from './crear-revendedora'

describe('crearRevendedoraConAccesoYComision', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    spCrearRevendedoraConComisionMock.mockResolvedValue({ ok: true, data: 'rev-1' })
    spDescartarAltaRevendedoraMock.mockResolvedValue({ ok: true })
    inviteRevendedoraMock.mockResolvedValue({ ok: true, data: { id: 'user-1' } })
  })

  // REQ-ALTA-05: la comisión propia se crea dentro de sp_crear_revendedora_con_comision
  // usando fn_hoy_tenant() en SQL; el caso de uso delega en un único llamado.
  it('envía comisionPropia a spCrearRevendedoraConComision', async () => {
    const res = await crearRevendedoraConAccesoYComision({
      session: {} as never,
      nombre: 'Ana',
      apellido: 'Pérez',
      comisionPropia: 15,
    })

    expect(res).toEqual({ ok: true, data: 'rev-1' })
    expect(spCrearRevendedoraConComisionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        nombre: 'Ana',
        apellido: 'Pérez',
        comisionPropia: 15,
      }),
    )
  })

  it('si la invitación devuelve error, descarta el alta y devuelve el error original', async () => {
    inviteRevendedoraMock.mockResolvedValueOnce({ ok: false, reason: 'email-duplicado' })

    const res = await crearRevendedoraConAccesoYComision({
      session: {} as never,
      nombre: 'Ana',
      apellido: 'Pérez',
      email: 'ana@test.com',
      crearAcceso: true,
      passwordAcceso: 'Password123!',
    })

    expect(spDescartarAltaRevendedoraMock).toHaveBeenCalledWith('rev-1', undefined)
    expect(res).toEqual({ ok: false, reason: 'email-duplicado' })
  })

  it('si la invitación lanza una excepción, descarta el alta y relanza la excepción', async () => {
    const boom = new Error('auth-network-error')
    inviteRevendedoraMock.mockRejectedValueOnce(boom)

    await expect(
      crearRevendedoraConAccesoYComision({
        session: {} as never,
        nombre: 'Ana',
        apellido: 'Pérez',
        email: 'ana@test.com',
        crearAcceso: true,
        passwordAcceso: 'Password123!',
      }),
    ).rejects.toThrow(boom)

    expect(spDescartarAltaRevendedoraMock).toHaveBeenCalledWith('rev-1', undefined)
  })

  it('si falla el descarte cuando la invitación devuelve error, lo registra y sobrevive el error original', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    inviteRevendedoraMock.mockResolvedValueOnce({ ok: false, reason: 'error-invitacion' })
    spDescartarAltaRevendedoraMock.mockRejectedValueOnce(new Error('db-down'))

    const res = await crearRevendedoraConAccesoYComision({
      session: {} as never,
      nombre: 'Ana',
      apellido: 'Pérez',
      email: 'ana@test.com',
      crearAcceso: true,
      passwordAcceso: 'Password123!',
    })

    expect(res).toEqual({ ok: false, reason: 'error-invitacion' })
    expect(errorSpy).toHaveBeenCalled()
    errorSpy.mockRestore()
  })

  it('si falla el descarte cuando la invitación lanza excepción, lo registra y sobrevive la excepción original', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const boom = new Error('auth-timeout')
    inviteRevendedoraMock.mockRejectedValueOnce(boom)
    spDescartarAltaRevendedoraMock.mockResolvedValueOnce({
      ok: false,
      reason: 'revendedora-con-movimientos',
    })

    await expect(
      crearRevendedoraConAccesoYComision({
        session: {} as never,
        nombre: 'Ana',
        apellido: 'Pérez',
        email: 'ana@test.com',
        crearAcceso: true,
        passwordAcceso: 'Password123!',
      }),
    ).rejects.toThrow(boom)

    expect(errorSpy).toHaveBeenCalled()
    errorSpy.mockRestore()
  })
})
