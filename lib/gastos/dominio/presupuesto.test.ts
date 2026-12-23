import { describe, expect, it } from 'vitest'
import { evaluarPresupuesto } from './presupuesto'

describe('evaluarPresupuesto', () => {
  it('devuelve sin_control cuando presupuesto es null', () => {
    expect(evaluarPresupuesto(500, null)).toEqual({
      presupuesto_mensual: null,
      gastado_mes: 500,
      gastado_pct: null,
      restante: null,
      sin_control: true,
      alerta: 'sin_control',
    })
  })

  it('marca ok debajo del 80%, cerca desde 80% y excedido desde 100%', () => {
    expect(evaluarPresupuesto(799, 1000).alerta).toBe('ok')
    expect(evaluarPresupuesto(800, 1000).alerta).toBe('cerca')
    expect(evaluarPresupuesto(1000, 1000).alerta).toBe('excedido')
    expect(evaluarPresupuesto(1200, 1000).alerta).toBe('excedido')
  })

  it('maneja presupuesto 0 con y sin gasto', () => {
    expect(evaluarPresupuesto(0, 0).alerta).toBe('ok')
    expect(evaluarPresupuesto(0, 0).gastado_pct).toBe(0)
    expect(evaluarPresupuesto(10, 0).alerta).toBe('excedido')
    expect(evaluarPresupuesto(10, 0).gastado_pct).toBe(999)
  })
})
