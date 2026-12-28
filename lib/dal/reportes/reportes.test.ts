import { beforeEach, describe, expect, it, vi } from 'vitest'

const { pasos, respuesta, query } = vi.hoisted(() => {
  const pasos: unknown[][] = []
  const respuesta = { data: [] as unknown[] | null, count: 0, error: null as unknown }
  const query: Record<string, unknown> = {}
  for (const m of ['select', 'or', 'eq', 'order', 'range']) {
    query[m] = (...args: unknown[]) => (pasos.push([m, ...args]), query)
  }
  query.then = (resolver: (v: unknown) => unknown) => resolver(respuesta)
  return { pasos, respuesta, query }
})

vi.mock('@/lib/dal/supabase', () => ({
  createServerClient: vi.fn(async () => ({ from: () => query })),
}))

import { listGananciaPorProductoPaginado } from './reportes'

const llamadas = (metodo: string) => pasos.filter(([m]) => m === metodo).map((p) => p.slice(1))

describe('listGananciaPorProductoPaginado', () => {
  beforeEach(() => {
    pasos.length = 0
    Object.assign(respuesta, { data: [], count: 0, error: null })
  })

  it('sin precio incluye null y 0, igual que el aviso de Reportes, y se suma a la búsqueda', async () => {
    await listGananciaPorProductoPaginado({
      busqueda: 'remera',
      filtroPrecio: 'sin_precio',
      page: 2,
      pageSize: 20,
    })
    expect(llamadas('or')).toHaveLength(2)
    expect(llamadas('or')[1]).toEqual(['precio_venta.is.null,precio_venta.eq.0'])
    expect(llamadas('range')).toEqual([[20, 39]])
    expect(llamadas('order').at(-1)?.[0]).toBe('id_producto')
  })

  it('desactualizados filtra por la marca del producto', async () => {
    await listGananciaPorProductoPaginado({ filtroPrecio: 'desactualizado', page: 1, pageSize: 20 })
    expect(llamadas('eq')).toEqual([['precio_venta_desactualizado', true]])
    expect(llamadas('or')).toEqual([])
  })

  it('una página pasada del final vuelve vacía en lugar de romper', async () => {
    Object.assign(respuesta, { data: null, error: { code: 'PGRST103', message: 'x' } })
    await expect(
      listGananciaPorProductoPaginado({ filtroPrecio: '', page: 9, pageSize: 20 }),
    ).resolves.toEqual({ rows: [], total: 0 })
  })
})
