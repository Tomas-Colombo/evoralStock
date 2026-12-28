import { beforeEach, describe, expect, it, vi } from 'vitest'

const { rangos, ordenes, dataset } = vi.hoisted(() => {
  const rangos: Array<[number, number]> = []
  const ordenes: Array<[string, boolean]> = []
  const dataset = Array.from({ length: 1250 }, (_, i) => ({
    id_producto: `prod-${String(i + 1).padStart(4, '0')}`,
    nombre: i === 1249 ? 'zzz-producto-1250' : `Prod ${String(i + 1).padStart(4, '0')}`,
    sku: `SKU-${i + 1}`,
  }))

  return { rangos, ordenes, dataset }
})

vi.mock('@/lib/dal/supabase', () => ({
  createServerClient: vi.fn(async () => ({
    from: () => {
      const chain: Record<string, unknown> = {}
      chain.select = () => chain
      chain.eq = () => chain
      chain.order = (col: string, opts: { ascending: boolean }) => {
        ordenes.push([col, opts.ascending])
        return chain
      }
      chain.range = (from: number, to: number) => {
        rangos.push([from, to])
        return Promise.resolve({ data: dataset.slice(from, to + 1), error: null })
      }
      return chain
    },
  })),
}))

import { listProductosParaBuscador } from './producto'

describe('listProductosParaBuscador', () => {
  beforeEach(() => {
    rangos.length = 0
    ordenes.length = 0
  })

  it('lee más de 1.000 filas en dos tandas con id_producto como último orden', async () => {
    const res = await listProductosParaBuscador('activos')

    expect(res).toHaveLength(1250)
    expect(res[1249]?.nombre).toBe('zzz-producto-1250')
    expect(rangos).toEqual([
      [0, 999],
      [1000, 1999],
    ])
    expect(ordenes.slice(0, 2)).toEqual([
      ['nombre', true],
      ['id_producto', true],
    ])
  })
})
