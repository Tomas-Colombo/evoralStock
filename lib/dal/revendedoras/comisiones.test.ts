import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn(async () => ({ data: null, error: null }))

vi.mock('../supabase', () => ({
  createServerClient: vi.fn(async () => ({ rpc })),
}))

import { terminarRegla } from './comisiones'

describe('terminarRegla de noche (22:00 ART)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-10T22:00:00-03:00'))
    rpc.mockClear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('sin fecha, termina hoy y no mañana', async () => {
    await terminarRegla({ id_regla: 'regla-1' })
    expect(rpc).toHaveBeenCalledWith('sp_terminar_regla_comision', {
      p_id_regla: 'regla-1',
      p_vigente_hasta: '2026-08-10',
    })
  })
})
