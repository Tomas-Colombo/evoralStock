import { beforeEach, describe, expect, it, vi } from 'vitest'
import { crearCuentaDestinoAction } from './cuentas'
import * as dalCuenta from '@/lib/dal/ventas/cuenta-destino'
import * as dalArancel from '@/lib/dal/ventas/arancel'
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

vi.mock('@/lib/dal/ventas/cuenta-destino', () => ({
  createCuentaDestino: vi.fn(),
  setCuentaPredeterminada: vi.fn(),
  updateCuentaDestino: vi.fn(),
}))

vi.mock('@/lib/dal/ventas/arancel', () => ({
  cerrarVigenciaArancel: vi.fn(),
  createArancelCobro: vi.fn(),
  updateArancelCobro: vi.fn(),
}))

describe('precios cuentas actions', () => {
  const fakeSession = {
    tenantId: 'tenant-123',
    user: { id: 'user-456' },
  } as unknown as sessionModule.Session

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(sessionModule.verifySession).mockResolvedValue(fakeSession)
    vi.mocked(guardModule.requireModuleRole).mockResolvedValue(undefined)
  })

  it('un arancel que falla suma en arancelesFallidos y sigue con el resto', async () => {
    vi.mocked(dalCuenta.createCuentaDestino).mockResolvedValueOnce({
      id_cuenta_destino: 'cta-1',
    } as never)
    vi.mocked(dalArancel.createArancelCobro)
      .mockRejectedValueOnce(new Error('arancel-duplicado'))
      .mockResolvedValueOnce({} as never)

    const res = await crearCuentaDestinoAction({
      nombre: 'Cuenta MP',
      tipo: 'billetera_virtual',
      aranceles: [
        { medio: 'tarjeta_debito', arancelPct: 2.5, ivaArancelPct: 21, diasAcreditacion: 1 },
        { medio: 'tarjeta_credito', arancelPct: 5, ivaArancelPct: 21, diasAcreditacion: 14 },
      ],
    })

    expect(res).toEqual({
      ok: true,
      data: { id: 'cta-1', arancelesFallidos: 1 },
    })
    expect(dalArancel.createArancelCobro).toHaveBeenCalledTimes(2)
  })
})
