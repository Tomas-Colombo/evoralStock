import { beforeEach, describe, expect, it, vi } from 'vitest'

const { llamadas, respuesta } = vi.hoisted(() => {
  const llamadas: Array<{ fn: string; params: Record<string, unknown> }> = []
  const respuesta = { data: [] as unknown[] | null, error: null as unknown }
  return { llamadas, respuesta }
})

vi.mock('@/lib/dal/supabase', () => ({
  createServerClient: vi.fn(async () => ({
    rpc: (fn: string, params: Record<string, unknown>) => {
      llamadas.push({ fn, params })
      return Promise.resolve(respuesta)
    },
  })),
}))

import { listGananciaPorProductoPaginado } from './reportes'

describe('listGananciaPorProductoPaginado', () => {
  beforeEach(() => {
    llamadas.length = 0
    Object.assign(respuesta, { data: [], error: null })
  })

  it('envía búsqueda, filtro y paginado a rf_ganancia_por_producto', async () => {
    await listGananciaPorProductoPaginado({
      busqueda: 'remera',
      filtroPrecio: 'sin_precio',
      page: 2,
      pageSize: 20,
    })
    expect(llamadas).toEqual([
      {
        fn: 'rf_ganancia_por_producto',
        params: {
          p_busqueda: 'remera',
          p_id_producto: null,
          p_id_categoria: null,
          p_filtro: 'sin_precio',
          p_pagina: 2,
          p_tamano: 20,
        },
      },
    ])
  })

  it('desactualizados delega el filtro de pendientes a la RPC', async () => {
    await listGananciaPorProductoPaginado({ filtroPrecio: 'desactualizado', page: 1, pageSize: 20 })
    expect(llamadas[0]?.params.p_filtro).toBe('desactualizado')
  })

  it('una página pasada del final vuelve vacía sin romper', async () => {
    Object.assign(respuesta, { data: [], error: null })
    await expect(
      listGananciaPorProductoPaginado({ filtroPrecio: '', page: 9, pageSize: 20 }),
    ).resolves.toEqual({ rows: [], total: 0 })
  })
})
