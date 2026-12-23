import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const insertArancelMock = vi.fn()
const insertRecargoMock = vi.fn()

vi.mock('@/lib/dal/supabase', () => ({
  createServerClient: vi.fn(async () => ({
    from: (tabla: string) => ({
      insert: (payload: Record<string, unknown>) => {
        if (tabla === 'arancel_cobro') insertArancelMock(payload)
        if (tabla === 'recargo_cuotas') insertRecargoMock(payload)
        return {
          select: () => ({
            single: async () => ({ data: payload, error: null }),
          }),
        }
      },
    }),
  })),
}))

import { createArancelCobro } from './arancel'
import { createRecargoCuotas } from '../precios/recargo'

describe('vigencia_desde nocturna (22:00 ART)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    // 22:00 en Argentina = 01:00 UTC del día siguiente (2026-08-11)
    vi.setSystemTime(new Date('2026-08-10T22:00:00-03:00'))
    insertArancelMock.mockClear()
    insertRecargoMock.mockClear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('createArancelCobro manda vigente_desde en fecha de Argentina cuando no viene en el input', async () => {
    await createArancelCobro('tenant-1', {
      id_cuenta_destino: 'cta-1',
      medio: 'tarjeta_credito',
      arancel_pct: 3,
    })

    expect(insertArancelMock).toHaveBeenCalledWith(
      expect.objectContaining({ vigente_desde: '2026-08-10' }),
    )
  })

  it('createRecargoCuotas manda vigente_desde en fecha de Argentina cuando no viene en el input', async () => {
    await createRecargoCuotas('tenant-1', {
      cuotas: 3,
      valor: 10,
    })

    expect(insertRecargoMock).toHaveBeenCalledWith(
      expect.objectContaining({ vigente_desde: '2026-08-10' }),
    )
  })
})
