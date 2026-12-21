import { afterEach, describe, expect, it, vi } from 'vitest'
import * as bm25 from './bm25'
import { decidirRecuperacion } from './recuperacion'
import type { EntradaGuia } from './tipos'
import type { Permiso } from '@/lib/types/administracion'

const entrada = (id: string, titulo = `Título ${id}`): EntradaGuia => ({
  id,
  titulo,
  pasos: ['Paso 1'],
  ruta: `/${id}`,
  permisos: ['ventas:ver'],
})

const permisos = new Set<Permiso>(['ventas:ver'])

describe('decidirRecuperacion', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('sin resultados devuelve sin_llm con sugerencias vacías', () => {
    vi.spyOn(bm25, 'buscarBM25').mockReturnValueOnce([])

    const res = decidirRecuperacion({
      pregunta: 'algo sin match',
      historial: [],
      permisos,
    })

    expect(res).toEqual({ modo: 'sin_llm', sugerencias: [] })
  })

  it('debajo del umbral y debajo de sugerencias devuelve sin_llm sin sugerencias', () => {
    vi.spyOn(bm25, 'buscarBM25').mockReturnValueOnce([
      { entrada: entrada('a'), score: 1, scoreNormalizado: bm25.UMBRAL_SUGERENCIAS_BM25 - 0.01 },
    ])

    const res = decidirRecuperacion({
      pregunta: 'consulta muy lejana',
      historial: [],
      permisos,
    })

    expect(res).toEqual({ modo: 'sin_llm', sugerencias: [] })
  })

  it('debajo del umbral pero sobre el piso de sugerencias devuelve hasta 3 sugerencias', () => {
    const scoreSug = (bm25.UMBRAL_SUGERENCIAS_BM25 + bm25.UMBRAL_MINIMO_BM25) / 2
    vi.spyOn(bm25, 'buscarBM25').mockReturnValueOnce([
      { entrada: entrada('1'), score: 2, scoreNormalizado: scoreSug },
      { entrada: entrada('2'), score: 1.8, scoreNormalizado: scoreSug },
      { entrada: entrada('3'), score: 1.5, scoreNormalizado: scoreSug },
      { entrada: entrada('4'), score: 1.2, scoreNormalizado: scoreSug },
      { entrada: entrada('5'), score: 0.5, scoreNormalizado: bm25.UMBRAL_SUGERENCIAS_BM25 - 0.02 },
    ])

    const res = decidirRecuperacion({
      pregunta: 'consulta ambigua',
      historial: [],
      permisos,
    })

    expect(res).toEqual({
      modo: 'sin_llm',
      sugerencias: [
        { id: '1', titulo: 'Título 1', ruta: '/1' },
        { id: '2', titulo: 'Título 2', ruta: '/2' },
        { id: '3', titulo: 'Título 3', ruta: '/3' },
      ],
    })
  })

  it('por encima del umbral devuelve con_llm y las top 5 entradas', () => {
    vi.spyOn(bm25, 'buscarBM25').mockReturnValueOnce([
      { entrada: entrada('e1'), score: 5, scoreNormalizado: bm25.UMBRAL_MINIMO_BM25 },
      { entrada: entrada('e2'), score: 4, scoreNormalizado: 0.15 },
      { entrada: entrada('e3'), score: 3, scoreNormalizado: 0.1 },
      { entrada: entrada('e4'), score: 2, scoreNormalizado: 0.08 },
      { entrada: entrada('e5'), score: 1, scoreNormalizado: 0.05 },
      { entrada: entrada('e6'), score: 0.5, scoreNormalizado: 0.02 },
    ])

    const res = decidirRecuperacion({
      pregunta: 'cómo registrar una venta',
      historial: [],
      permisos,
    })

    expect(res.modo).toBe('con_llm')
    if (res.modo === 'con_llm') {
      expect(res.topEntradas.map((e) => e.id)).toEqual(['e1', 'e2', 'e3', 'e4', 'e5'])
    }
  })

  it('usa las citasPrevias del último mensaje del asistente', () => {
    const spy = vi.spyOn(bm25, 'buscarBM25').mockReturnValueOnce([])

    decidirRecuperacion({
      pregunta: 'y cómo la anulo?',
      historial: [
        { rol: 'usuario', texto: 'primera', citasPrevias: ['ignorar'] },
        { rol: 'asistente', texto: 'resp 1', citasPrevias: ['vieja'] },
        { rol: 'usuario', texto: 'segunda' },
        { rol: 'asistente', texto: 'resp 2', citasPrevias: ['ventas-nueva', 'ventas-caja'] },
        { rol: 'usuario', texto: 'tercera', citasPrevias: ['no-es-asistente'] },
      ],
      permisos,
    })

    expect(spy).toHaveBeenCalledWith('y cómo la anulo?', permisos, {
      citasPrevias: ['ventas-nueva', 'ventas-caja'],
      topK: 5,
    })
  })
})
