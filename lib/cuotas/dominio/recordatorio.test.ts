import { describe, expect, it } from 'vitest'
import { resumenDeuda } from './agrupar'
import { diasHasta, mensajeRecordatorio, textoAtraso } from './recordatorio'

describe('resumenDeuda', () => {
  it('calcula adeudado y vencido usando hoy por parámetro', () => {
    const cuotas = [
      { estado: 'pendiente', monto: 5000, monto_pagado: 0, fecha_vencimiento: '2026-08-01' },
      { estado: 'parcial', monto: 5000, monto_pagado: 2000, fecha_vencimiento: '2026-08-10' },
      { estado: 'pendiente', monto: 5000, monto_pagado: 0, fecha_vencimiento: '2026-09-01' },
      { estado: 'pagada', monto: 5000, monto_pagado: 5000, fecha_vencimiento: '2026-07-01' },
    ]
    expect(resumenDeuda(cuotas, '2026-08-10')).toEqual({
      adeudado: 13000,
      vencido: 5000,
      pendientes: 3,
    })
  })
})

describe('diasHasta', () => {
  it('devuelve positivo si falta, 0 si es hoy y negativo si ya venció', () => {
    expect(diasHasta('2026-08-10', '2026-08-15')).toBe(5)
    expect(diasHasta('2026-08-10', '2026-08-10')).toBe(0)
    expect(diasHasta('2026-08-10', '2026-08-07')).toBe(-3)
  })
})

describe('textoAtraso', () => {
  it('formatea días, semanas y meses según magnitud', () => {
    expect(textoAtraso(1)).toBe('hace 1 día')
    expect(textoAtraso(6)).toBe('hace 6 días')
    expect(textoAtraso(7)).toBe('hace 1 semana')
    expect(textoAtraso(20)).toBe('hace 2 semanas')
    expect(textoAtraso(60)).toBe('hace 2 meses')
  })
})

describe('mensajeRecordatorio', () => {
  it('arma mensaje de vencido cuando hay deuda vencida', () => {
    const msg = mensajeRecordatorio({
      cliente: { nombre: 'Ana', apellido: 'Pérez' },
      vencido: 5000,
      vencidas: 1,
      proximo_vencimiento: '2026-09-01',
      adeudado: 10000,
    })
    expect(msg).toContain('Ana')
    expect(msg).toContain('1 cuota vencida')
  })

  it('arma mensaje de próximo vencimiento cuando no hay deuda vencida', () => {
    const msg = mensajeRecordatorio({
      cliente: { nombre: 'Ana', apellido: null },
      vencido: 0,
      vencidas: 0,
      proximo_vencimiento: '2026-09-01',
      adeudado: 10000,
    })
    expect(msg).toContain('próxima cuota vence')
  })
})
