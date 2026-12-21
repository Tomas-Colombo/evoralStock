import { describe, expect, it } from 'vitest'
import { crearFinanzasFlujo } from '@/tests/factories/reportes'
import { flujoAntesDeGastos } from './flujo'

describe('flujoAntesDeGastos', () => {
  it('suma los gastos al flujo neto en el caso normal', () => {
    const flujo = crearFinanzasFlujo({ flujo_neto: 350, gastos: 200 })
    expect(flujoAntesDeGastos(flujo)).toBe(550)
  })

  it('devuelve el mismo flujo neto cuando los gastos son 0', () => {
    const flujo = crearFinanzasFlujo({ flujo_neto: 350, gastos: 0 })
    expect(flujoAntesDeGastos(flujo)).toBe(350)
  })

  it('devuelve null cuando flujo_neto es null (sin permiso de costos)', () => {
    const flujo = crearFinanzasFlujo({ flujo_neto: null, gastos: 200 })
    expect(flujoAntesDeGastos(flujo)).toBeNull()
  })
})
