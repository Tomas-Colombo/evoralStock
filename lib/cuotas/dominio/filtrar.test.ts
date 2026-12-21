import { describe, expect, it } from 'vitest'
import { coincide, type CuotaFiltrable } from './filtrar'
import type { EstadoCuota } from '@/lib/types/ventas'

const HOY = '2026-12-21'

function cuota(estado: EstadoCuota, fecha_vencimiento = '2026-12-25'): CuotaFiltrable {
  return { estado, fecha_vencimiento }
}

describe('coincide (filtro de cuotas en ficha del cliente)', () => {
  it('con filtro "todas" excluye las anuladas e incluye el resto', () => {
    expect(coincide(cuota('pendiente'), 'todas', HOY)).toBe(true)
    expect(coincide(cuota('parcial'), 'todas', HOY)).toBe(true)
    expect(coincide(cuota('pagada'), 'todas', HOY)).toBe(true)
    expect(coincide(cuota('incobrable'), 'todas', HOY)).toBe(true)
    expect(coincide(cuota('anulada'), 'todas', HOY)).toBe(false)
  })

  it('mantiene el comportamiento del resto de los filtros', () => {
    expect(coincide(cuota('pendiente'), 'con_deuda', HOY)).toBe(true)
    expect(coincide(cuota('parcial'), 'con_deuda', HOY)).toBe(true)
    expect(coincide(cuota('pagada'), 'con_deuda', HOY)).toBe(false)
    expect(coincide(cuota('anulada'), 'con_deuda', HOY)).toBe(false)

    expect(coincide(cuota('pendiente', '2026-12-20'), 'vencidas', HOY)).toBe(true)
    expect(coincide(cuota('pendiente', '2026-12-21'), 'vencidas', HOY)).toBe(false)

    expect(coincide(cuota('parcial', '2026-12-30'), 'vence_este_mes', HOY)).toBe(true)
    expect(coincide(cuota('parcial', '2027-01-05'), 'vence_este_mes', HOY)).toBe(false)

    expect(coincide(cuota('parcial'), 'parciales', HOY)).toBe(true)
    expect(coincide(cuota('pendiente'), 'parciales', HOY)).toBe(false)

    expect(coincide(cuota('pagada'), 'pagadas', HOY)).toBe(true)
    expect(coincide(cuota('incobrable'), 'incobrables', HOY)).toBe(true)
    expect(coincide(cuota('anulada'), 'incobrables', HOY)).toBe(false)
  })
})
