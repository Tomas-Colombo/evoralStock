import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const guardarComisionPropiaMock = vi.fn()

vi.mock('@/lib/dal/revendedoras/revendedora', () => ({
  crearRevendedora: vi.fn(async () => ({ ok: true, data: 'rev-1' })),
  bajaRevendedora: vi.fn(),
}))

vi.mock('@/lib/dal/revendedoras/acceso', () => ({
  inviteRevendedora: vi.fn(),
}))

vi.mock('@/lib/dal/revendedoras/comisiones', () => ({
  guardarComisionPropia: (...args: unknown[]) => guardarComisionPropiaMock(...args),
}))

import { crearRevendedoraConAccesoYComision } from './crear-revendedora'

describe('crearRevendedoraConAccesoYComision vigencia nocturna', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-10T22:00:00-03:00'))
    guardarComisionPropiaMock.mockResolvedValue({ ok: true, id_regla: 'regla-1' })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('usa hoyISO() (2026-08-10 a las 22:00 ART) para vigente_desde', async () => {
    await crearRevendedoraConAccesoYComision({
      session: {} as never,
      nombre: 'Ana',
      apellido: 'Pérez',
      comisionPropia: 15,
    })

    expect(guardarComisionPropiaMock).toHaveBeenCalledWith(
      expect.objectContaining({ vigente_desde: '2026-08-10' }),
    )
  })
})
