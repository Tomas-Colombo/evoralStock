import { beforeEach, describe, expect, it, vi } from 'vitest'
import { crearClienteAction } from './actions'
import { createCliente } from '@/lib/dal/clientes/cliente'
import { verifySession } from '@/lib/dal/session'
import { requireModuleRole } from '@/lib/dal/guard'

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}))

vi.mock('@/lib/dal/session', () => ({
  verifySession: vi.fn(),
}))

vi.mock('@/lib/dal/guard', () => ({
  requireModuleRole: vi.fn(),
}))

vi.mock('@/lib/dal/clientes/cliente', () => ({
  createCliente: vi.fn(),
}))

describe('crearClienteAction', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(verifySession).mockResolvedValue({
      tenantId: 'tenant-1',
      user: { id: 'user-1' },
    } as never)
    vi.mocked(requireModuleRole).mockResolvedValue(undefined as never)
    vi.mocked(createCliente).mockResolvedValue({ id_cliente: 'cli-1' } as never)
  })

  it('normaliza nombre y apellido con nombrePropio antes de enviar al DAL y en la respuesta', async () => {
    const res = await crearClienteAction({
      nombre: '  maría   josé ',
      apellido: "o'connor-pérez",
      telefono: null,
      email: null,
      notas: null,
    })

    expect(createCliente).toHaveBeenCalledWith(
      expect.objectContaining({
        nombre: 'María José',
        apellido: "O'Connor-Pérez",
      }),
    )
    expect(res).toEqual({
      ok: true,
      data: { id: 'cli-1', nombre: 'María José', apellido: "O'Connor-Pérez" },
    })
  })
})
