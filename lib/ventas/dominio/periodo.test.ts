import { describe, expect, it } from 'vitest'
import { resolverPeriodoVentas } from './periodo'

describe('resolverPeriodoVentas', () => {
  it('sin ver_historial, ignora desde/hasta de la URL y fuerza hoy', () => {
    const r = resolverPeriodoVentas({
      puedeVerHistorial: false,
      desde: '2026-01-01',
      hasta: '2026-01-31',
      hoy: '2026-11-29',
    })

    expect(r.restringidoAHoy).toBe(true)
    expect(r.desde).toBe('2026-11-29')
    expect(r.hasta).toBe('2026-11-29')
    expect(r.desdeIso).toBe('2026-11-29T00:00:00-03:00')
    expect(r.hastaExclusivoIso).toBe('2026-11-30T00:00:00-03:00')
  })

  it('con ver_historial, respeta desde/hasta válidos de la URL', () => {
    const r = resolverPeriodoVentas({
      puedeVerHistorial: true,
      desde: '2026-01-01',
      hasta: '2026-01-31',
      hoy: '2026-11-29',
    })

    expect(r.restringidoAHoy).toBe(false)
    expect(r.desde).toBe('2026-01-01')
    expect(r.hasta).toBe('2026-01-31')
    expect(r.desdeIso).toBe('2026-01-01T00:00:00-03:00')
    expect(r.hastaExclusivoIso).toBe('2026-02-01T00:00:00-03:00')
  })

  it('con ver_historial y hasta menor a desde, ajusta hasta al valor de desde', () => {
    const r = resolverPeriodoVentas({
      puedeVerHistorial: true,
      desde: '2026-05-10',
      hasta: '2026-05-01',
      hoy: '2026-11-29',
    })

    expect(r.desde).toBe('2026-05-10')
    expect(r.hasta).toBe('2026-05-10')
  })
})
