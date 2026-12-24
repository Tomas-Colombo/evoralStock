import { describe, expect, it } from 'vitest'
import { calcularFechaVencimiento, textoCondicionAplicada } from './condicion-pago'

describe('condicion-pago (dominio)', () => {
  it('calcula vencimiento en fecha calendario local sin corrimiento UTC', () => {
    expect(calcularFechaVencimiento('cuenta_corriente', '2026-03-10', 30)).toBe('2026-04-09')
    expect(calcularFechaVencimiento('cuenta_corriente', '2026-03-10', null)).toBeNull()
    expect(calcularFechaVencimiento('contado', '2026-03-10', 30)).toBeNull()
  })

  it('rechaza plazos fuera de rango o fechas inválidas', () => {
    expect(calcularFechaVencimiento('cuenta_corriente', '2026-03-10', 0)).toBeNull()
    expect(calcularFechaVencimiento('cuenta_corriente', '2026-03-10', 366)).toBeNull()
    expect(calcularFechaVencimiento('cuenta_corriente', 'invalida', 10)).toBeNull()
  })

  it('formatea texto de condición aplicada según REQ-CCP-12', () => {
    expect(textoCondicionAplicada('cuenta_corriente', '2026-04-09')).toBe(
      'Entra en cuenta corriente: vence el 09/04.',
    )
    expect(textoCondicionAplicada('cuenta_corriente', null)).toBe(
      'Entra en cuenta corriente, sin vencimiento.',
    )
    expect(textoCondicionAplicada('contado', null)).toBe('Entra de contado.')
  })
})
