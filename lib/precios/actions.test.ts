import { beforeEach, describe, expect, it, vi } from 'vitest'
import { previsualizarPreciosAction } from './actions'
import * as guard from '@/lib/dal/guard'
import * as dalCotizacion from '@/lib/dal/precios/cotizacion'
import * as dalProyeccion from '@/lib/dal/precios/proyeccion'
import * as sessionModule from '@/lib/dal/session'
import { AuthorizationError } from '@/lib/dal/errors'

vi.mock('@/lib/dal/session', () => ({ verifySession: vi.fn() }))
vi.mock('@/lib/dal/guard', () => ({ requireModuleRole: vi.fn() }))
vi.mock('@/lib/dal/precios/cotizacion', () => ({ getCotizacionVigente: vi.fn() }))
vi.mock('@/lib/dal/precios/proyeccion', () => ({
  HUELLA_PRECIOS_VACIA: 'd41d8cd98f00b204e9800998ecf8427e',
  calcularPrecioConMargen: vi.fn(),
  previsualizarPrecios: vi.fn(),
}))

describe('previsualizarPreciosAction (REQ-PRE-04)', () => {
  const fakeSession = { tenantId: 't-1', user: { id: 'u-1' } } as never
  const id1 = '123e4567-e89b-12d3-a456-426614174001'
  const id2 = '123e4567-e89b-12d3-a456-426614174002'

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(sessionModule.verifySession).mockResolvedValue(fakeSession)
    vi.mocked(guard.requireModuleRole).mockResolvedValue(undefined)
  })

  it('gate 1: exige precios.editar + inventario.ver_costos + precios.ver_margenes', async () => {
    vi.mocked(guard.requireModuleRole)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new AuthorizationError('no-permission'))

    const res = await previsualizarPreciosAction({ ids: [id1] })
    expect(res).toEqual({ ok: false, reason: 'no-permission' })
    expect(dalProyeccion.previsualizarPrecios).not.toHaveBeenCalled()
  })

  it('gate 2: rechaza tope > 500, campos extra y largos distintos', async () => {
    const muchos = Array.from({ length: 501 }, () => id1)
    expect(await previsualizarPreciosAction({ ids: muchos })).toEqual({
      ok: false,
      reason: 'demasiados-productos-en-un-batch',
    })
    expect(await previsualizarPreciosAction({ ids: [id1], extra: 1 })).toEqual({
      ok: false,
      reason: 'payload-invalido',
    })
    expect(await previsualizarPreciosAction({ ids: [id1, id2], costos: [100] })).toEqual({
      ok: false,
      reason: 'payload-invalido',
    })
    expect(dalProyeccion.previsualizarPrecios).not.toHaveBeenCalled()
  })

  it('gate 3: deduplica ids manteniendo costos emparejados y separa cambios de primeros precios', async () => {
    vi.mocked(dalProyeccion.previsualizarPrecios).mockResolvedValueOnce([
      {
        id_producto: id1,
        nombre: 'A',
        precio_anterior: 30000,
        precio_nuevo: 24000,
        costo_nuevo: 8000,
        id_regla_margen_resuelta: 'r-1',
        estado: 'calculado',
        es_primer_precio: false,
        cambia: true,
        huella: 'abc123',
      },
      {
        id_producto: id2,
        nombre: 'D',
        precio_anterior: null,
        precio_nuevo: 8000,
        costo_nuevo: 4000,
        id_regla_margen_resuelta: 'r-2',
        estado: 'calculado',
        es_primer_precio: true,
        cambia: true,
        huella: 'abc123',
      },
    ])

    const res = await previsualizarPreciosAction({
      ids: [id1, id1, id2],
      costos: [8000, 9999, 4000],
    })
    expect(dalProyeccion.previsualizarPrecios).toHaveBeenCalledWith({
      ids: [id1, id2],
      costos: [8000, 4000],
      costosUsd: undefined,
    })
    expect(res).toEqual({
      ok: true,
      data: {
        filas: expect.any(Array),
        cambios: [expect.objectContaining({ id_producto: id1 })],
        primerosPrecios: [expect.objectContaining({ id_producto: id2 })],
        huella: 'abc123',
      },
    })
  })

  it('con costosUsd sin cotización resuelve la cotización vigente en el servidor igual que el guardado', async () => {
    vi.mocked(dalCotizacion.getCotizacionVigente).mockResolvedValueOnce({
      valor: 1200,
      fechaValor: '2026-12-28',
      desactualizada: false,
      idCotizacion: 'cot-1',
      modo: 'automatica',
      origen: 'bcra',
      fecha: '2026-12-28',
    })
    vi.mocked(dalProyeccion.previsualizarPrecios).mockResolvedValueOnce([
      {
        id_producto: id1,
        nombre: 'A',
        precio_anterior: 20000,
        precio_nuevo: 24000,
        costo_nuevo: 12000,
        id_regla_margen_resuelta: 'r-1',
        estado: 'calculado',
        es_primer_precio: false,
        cambia: true,
        huella: 'h-usd',
      },
    ])

    const res = await previsualizarPreciosAction({
      ids: [id1],
      costosUsd: [10],
    })
    expect(dalCotizacion.getCotizacionVigente).toHaveBeenCalledTimes(1)
    expect(dalProyeccion.previsualizarPrecios).toHaveBeenCalledWith({
      ids: [id1],
      costos: [12000],
      costosUsd: undefined,
      cotizacion: undefined,
    })
    expect(res.ok).toBe(true)
  })
})
