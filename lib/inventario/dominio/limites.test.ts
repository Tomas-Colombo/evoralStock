import { describe, expect, it } from 'vitest'
import {
  avisoCupoUnidades,
  CARGA_EXCEDE_MAXIMO,
  excedeMaximoOperacion,
  unidadesInvalidas,
} from './limites'
import { normalizarLineasRemito } from './lineas-remito'

const linea = (nombre: string, cantidad: number) => ({
  esNuevo: true,
  idProducto: null,
  idCategoria: 'cat-1',
  nombre,
  cantidad,
})

describe('máximo de 500 unidades por carga', () => {
  it('avisa recién cuando quedan 50 o menos', () => {
    expect(avisoCupoUnidades(0)).toBeNull()
    expect(avisoCupoUnidades(449)).toBeNull()
    expect(avisoCupoUnidades(450)).toBe('Te quedan 50 unidades para llegar al máximo de 500 por carga.')
    expect(avisoCupoUnidades(499)).toBe('Te queda 1 unidad para llegar al máximo de 500 por carga.')
  })

  it('distingue llegar al máximo de pasarse', () => {
    expect(avisoCupoUnidades(500)).toBe('Llegaste al máximo de 500 unidades por carga.')
    expect(excedeMaximoOperacion(500)).toBe(false)
    expect(avisoCupoUnidades(520)).toBe(
      'Te pasaste por 20 del máximo de 500 unidades por carga. Dividila en varias.',
    )
    expect(excedeMaximoOperacion(501)).toBe(true)
  })

  it('el servidor acepta 500 y rechaza 501, en una línea o sumando varias', () => {
    expect(unidadesInvalidas(500, 'Remera')).toBeNull()
    expect(unidadesInvalidas(501, 'Remera')).toBe(CARGA_EXCEDE_MAXIMO)
    expect(normalizarLineasRemito([linea('A', 300), linea('B', 200)]).ok).toBe(true)
    expect(normalizarLineasRemito([linea('A', 300), linea('B', 201)])).toEqual({
      ok: false,
      reason: CARGA_EXCEDE_MAXIMO,
    })
  })
})
