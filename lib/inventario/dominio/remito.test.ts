import { describe, expect, it } from 'vitest'
import { formatearRemitoConParte } from './remito'

describe('formatearRemitoConParte', () => {
  it('devuelve null si no hay número de remito', () => {
    expect(formatearRemitoConParte(null, 1)).toBeNull()
    expect(formatearRemitoConParte(undefined, 2)).toBeNull()
    expect(formatearRemitoConParte('', 2)).toBeNull()
  })

  it('muestra solo el remito cuando parte es 1 o no viene', () => {
    expect(formatearRemitoConParte('123')).toBe('123')
    expect(formatearRemitoConParte('123', 1)).toBe('123')
    expect(formatearRemitoConParte('123', null)).toBe('123')
  })

  it('agrega "· parte N" cuando la parte es mayor a 1', () => {
    expect(formatearRemitoConParte('123', 2)).toBe('123 · parte 2')
    expect(formatearRemitoConParte('A-0045', 3)).toBe('A-0045 · parte 3')
  })
})
