import { describe, expect, it } from 'vitest'
import { ESTADO_CARGO_LABEL, estadoCargoProveedor } from './estado-cargo'

describe('estadoCargoProveedor (dominio)', () => {
  it('clasifica pagado, vencido, parcial, sin_vencimiento y pendiente', () => {
    expect(
      estadoCargoProveedor({ resta: 0, pagado: 100, vencido: false, fecha_vencimiento: '2026-04-09' }),
    ).toBe('pagado')
    expect(
      estadoCargoProveedor({ resta: 40, pagado: 60, vencido: true, fecha_vencimiento: '2026-04-09' }),
    ).toBe('vencido')
    expect(
      estadoCargoProveedor({ resta: 40, pagado: 60, vencido: false, fecha_vencimiento: '2026-04-09' }),
    ).toBe('parcial')
    expect(
      estadoCargoProveedor({ resta: 100, pagado: 0, vencido: false, fecha_vencimiento: null }),
    ).toBe('sin_vencimiento')
    expect(
      estadoCargoProveedor({ resta: 100, pagado: 0, vencido: false, fecha_vencimiento: '2026-04-09' }),
    ).toBe('pendiente')
    expect(ESTADO_CARGO_LABEL.vencido).toBe('Vencido')
  })
})
