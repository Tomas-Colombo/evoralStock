import { describe, expect, it } from 'vitest'
import { criterioStock, parsearFiltroStock } from './filtro-stock'

describe('filtro de stock del inventario', () => {
  it('acepta solo valores de la lista', () => {
    expect(parsearFiltroStock('sin')).toBe('sin')
    expect(parsearFiltroStock('150')).toBe('150')
    expect(parsearFiltroStock('31')).toBe('')
    expect(parsearFiltroStock(undefined)).toBe('')
  })

  it('traduce cada opción a un solo criterio', () => {
    const nada = { sinStock: false, sinPrecio: false, diasMinimos: null }
    expect(criterioStock('')).toEqual(nada)
    expect(criterioStock('sin')).toEqual({ ...nada, sinStock: true })
    expect(criterioStock('sin_precio')).toEqual({ ...nada, sinPrecio: true })
    expect(criterioStock('365')).toEqual({ ...nada, diasMinimos: 365 })
  })
})
