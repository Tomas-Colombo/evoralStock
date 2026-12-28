import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { instanteDeDia } from '@/lib/utils/hoy'

const { gte, lt, query, respuesta } = vi.hoisted(() => {
  const gte = vi.fn()
  const lt = vi.fn()
  const query: Record<string, unknown> = {}
  const respuesta = { data: [] as unknown[] }
  for (const metodo of ['select', 'order', 'range', 'eq']) query[metodo] = () => query
  query.gte = (...args: unknown[]) => (gte(...args), query)
  query.lt = (...args: unknown[]) => (lt(...args), query)
  query.then = (resolver: (v: unknown) => unknown) => resolver({ data: respuesta.data, count: 0, error: null })
  return { gte, lt, query, respuesta }
})

vi.mock('@/lib/dal/supabase', () => ({
  createServerClient: vi.fn(async () => ({ from: () => query })),
}))

import { listGastosPaginado, listPresupuestoMes } from './gasto'

describe('listGastosPaginado', () => {
  beforeEach(() => {
    gte.mockClear()
    lt.mockClear()
  })

  it('el rango incluye entero el último día, con los gastos guardados al mediodía', async () => {
    await listGastosPaginado({ desde: '2026-12-01', hasta: '2026-12-31', page: 1, pageSize: 20 })

    expect(gte).toHaveBeenCalledWith('fecha', '2026-12-01T00:00:00-03:00')
    expect(lt).toHaveBeenCalledWith('fecha', '2027-01-01T00:00:00-03:00')

    const guardado = Date.parse(instanteDeDia('2026-12-31'))
    expect(guardado).toBeLessThan(Date.parse(lt.mock.calls[0][1]))
  })
})

describe('listPresupuestoMes', () => {
  beforeEach(() => {
    gte.mockClear()
    respuesta.data = [
      { id_categoria_gasto: 'c1', nombre: 'Alquiler', presupuesto_mensual: 100, monto: 0 },
    ]
  })
  afterEach(() => {
    vi.useRealTimers()
    respuesta.data = []
  })

  it('la noche del último día sigue sumando el mes en curso del comercio', async () => {
    // 22:00 del 31/12 en Argentina: en UTC ya es enero.
    vi.useFakeTimers({ now: new Date('2027-01-01T01:00:00Z'), toFake: ['Date'] })

    await listPresupuestoMes()

    expect(gte).toHaveBeenCalledWith('fecha', '2026-12-01T00:00:00-03:00')
  })
})
