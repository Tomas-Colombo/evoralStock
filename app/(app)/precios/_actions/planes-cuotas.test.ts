import { describe, expect, it, vi, beforeEach } from 'vitest'
import { actualizarRecargoCuotasAction, crearRecargoCuotasAction } from './planes-cuotas'
import * as guard from '@/lib/dal/guard'
import * as sessionModule from '@/lib/dal/session'
import * as dalRecargo from '@/lib/dal/precios/recargo'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/dal/session', () => ({ verifySession: vi.fn() }))
vi.mock('@/lib/dal/guard', () => ({ requireModuleRole: vi.fn() }))
vi.mock('@/lib/dal/precios/recargo', () => ({
  createRecargoCuotas: vi.fn(),
  updateRecargoCuotas: vi.fn(),
  closeRecargoCuotas: vi.fn(),
}))
vi.mock('@/lib/dal/precios/cuotas', () => ({
  upsertPlanCuotas: vi.fn(),
  setPlanCuotasActivo: vi.fn(),
}))

describe('planes-cuotas Actions (REQ-PRE-03 N3)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(sessionModule.verifySession).mockResolvedValue({
      tenantId: 't-1',
      user: { id: 'u-1' },
    } as never)
    vi.mocked(guard.requireModuleRole).mockResolvedValue(undefined)
  })

  it('rechaza recargo_cuotas con tipoValor precio_fijo en crear y actualizar sin llegar al DAL', async () => {
    const resCrear = await crearRecargoCuotasAction({
      cuotas: 3,
      tipoValor: 'precio_fijo' as never,
      valor: 1000,
    })
    expect(resCrear).toEqual({ ok: false, reason: 'payload-invalido' })
    expect(dalRecargo.createRecargoCuotas).not.toHaveBeenCalled()

    const resAct = await actualizarRecargoCuotasAction({
      id: '123e4567-e89b-12d3-a456-426614174000',
      tipoValor: 'precio_fijo' as never,
      valor: 1000,
    })
    expect(resAct).toEqual({ ok: false, reason: 'payload-invalido' })
    expect(dalRecargo.updateRecargoCuotas).not.toHaveBeenCalled()
  })
})
