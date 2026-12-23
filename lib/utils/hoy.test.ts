import { describe, expect, it } from 'vitest'
import { hoyISO, instanteDeDia } from './hoy'

describe('hoyISO', () => {
  it('a las 22:00 de Argentina sigue siendo el mismo día', () => {
    expect(hoyISO(new Date('2026-08-10T22:00:00-03:00'))).toBe('2026-08-10')
  })
})

describe('instanteDeDia', () => {
  it('vuelve al mismo día en el huso del comercio, también en fin de mes', () => {
    for (const dia of ['2026-08-10', '2026-12-01', '2026-12-31']) {
      expect(hoyISO(new Date(instanteDeDia(dia)))).toBe(dia)
    }
  })
})
