import { describe, expect, it } from 'vitest'
import {
  calcularFechaVencimiento,
  condicionAGuardar,
  textoCondicionAplicada,
  textoCondicionHabitual,
} from './condicion-pago'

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

  it('guarda la condición habitual solo si cambia lo que ya se propone', () => {
    expect(condicionAGuardar({ condicion: 'contado', plazoDias: null, moneda: 'ARS' })).toBeNull()
    const enDolares = { condicion: 'contado', plazoDias: null, moneda: 'USD' } as const
    expect(condicionAGuardar(enDolares)).toEqual(enDolares)
    const aCuenta = { condicion: 'cuenta_corriente', plazoDias: null, moneda: 'ARS' } as const
    expect(condicionAGuardar(aCuenta)).toEqual(aCuenta)
  })

  it('describe la condición habitual por el plazo, sin una fecha', () => {
    expect(textoCondicionHabitual('contado', null)).toBe(
      'Los ingresos nuevos van a venir como ya pagados.',
    )
    expect(textoCondicionHabitual('cuenta_corriente', null)).toBe(
      'Los ingresos nuevos van a venir a cuenta, sin vencimiento.',
    )
    expect(textoCondicionHabitual('cuenta_corriente', 30)).toBe(
      'Los ingresos nuevos van a venir a cuenta, con vencimiento a 30 días.',
    )
  })
})
