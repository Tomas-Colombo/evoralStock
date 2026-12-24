import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/dal/inventario/ingreso', () => ({
  spCompletarCostoIngreso: vi.fn(),
}))

vi.mock('@/lib/dal/precios/cotizacion', () => ({
  getCotizacionVigente: vi.fn(),
}))

import * as dalIngreso from '@/lib/dal/inventario/ingreso'
import * as dalCotizacion from '@/lib/dal/precios/cotizacion'
import { completarCostoIngreso } from './completar-costo-ingreso'

describe('completarCostoIngreso', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('en ARS delega directo al DAL sin consultar cotización', async () => {
    vi.mocked(dalIngreso.spCompletarCostoIngreso).mockResolvedValueOnce(5)

    const res = await completarCostoIngreso({
      idIngreso: '11111111-1111-4111-8111-111111111111',
      moneda: 'ARS',
      lineas: [{ idDetalle: '22222222-2222-4222-8222-222222222222', costoUnitario: 1500 }],
    })

    expect(res).toEqual({
      ok: true,
      data: { itemsActualizados: 5 },
    })
    expect(dalCotizacion.getCotizacionVigente).not.toHaveBeenCalled()
    expect(dalIngreso.spCompletarCostoIngreso).toHaveBeenCalledWith(
      expect.objectContaining({
        moneda: 'ARS',
        cotizacionAplicada: null,
        cotizacionFechaValor: null,
      }),
    )
  })

  it('en USD resuelve cotización en servidor y pasa costoOriginalUsd + cotización', async () => {
    vi.mocked(dalCotizacion.getCotizacionVigente).mockResolvedValueOnce({
      valor: 1400,
      fecha: '2026-03-10',
      fechaValor: '2026-03-10',
      desactualizada: true,
      modo: 'automatica',
      origen: 'bcra',
    })
    vi.mocked(dalIngreso.spCompletarCostoIngreso).mockResolvedValueOnce(10)

    const res = await completarCostoIngreso({
      idIngreso: '11111111-1111-4111-8111-111111111111',
      moneda: 'USD',
      lineas: [{ idDetalle: '22222222-2222-4222-8222-222222222222', costoUnitario: 20 }],
    })

    expect(res).toEqual({
      ok: true,
      data: {
        itemsActualizados: 10,
        cotizacionDesactualizada: true,
        detalles: [
          {
            idDetalle: '22222222-2222-4222-8222-222222222222',
            costoUnitario: 28000,
            costoOriginalUsd: 20,
          },
        ],
      },
    })
    expect(dalIngreso.spCompletarCostoIngreso).toHaveBeenCalledWith(
      expect.objectContaining({
        moneda: 'USD',
        cotizacionAplicada: 1400,
        cotizacionFechaValor: '2026-03-10',
        lineas: [
          {
            idDetalle: '22222222-2222-4222-8222-222222222222',
            costoUnitario: 28000,
            costoOriginalUsd: 20,
          },
        ],
      }),
    )
  })

  it('en USD sin cotización disponible retorna sin-cotizacion-dolar', async () => {
    vi.mocked(dalCotizacion.getCotizacionVigente).mockRejectedValueOnce(
      new Error('sin-cotizacion-dolar'),
    )

    const res = await completarCostoIngreso({
      idIngreso: '11111111-1111-4111-8111-111111111111',
      moneda: 'USD',
      lineas: [{ idDetalle: '22222222-2222-4222-8222-222222222222', costoUnitario: 20 }],
    })

    expect(res).toEqual({ ok: false, reason: 'sin-cotizacion-dolar' })
    expect(dalIngreso.spCompletarCostoIngreso).not.toHaveBeenCalled()
  })
})
