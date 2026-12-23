import { describe, expect, it } from 'vitest'
import {
  costoRealProcesadorPct,
  margenRecargoContraCosto,
  redondearPorcentaje,
} from './costo-procesador'

describe('costo-procesador', () => {
  it('calcula el costo real del procesador incluyendo IVA sobre el arancel', () => {
    expect(redondearPorcentaje(costoRealProcesadorPct(3, 21))).toBe(3.63)
    expect(redondearPorcentaje(costoRealProcesadorPct(0, 21))).toBe(0)
  })

  it('calcula el margen del recargo contra el costo y devuelve null si no aplica', () => {
    expect(margenRecargoContraCosto({ tipo_valor: 'porcentaje', valor: 10 }, 3.63)).toBeCloseTo(
      6.37,
    )
    expect(margenRecargoContraCosto({ tipo_valor: 'porcentaje', valor: 2 }, 3.63)).toBeCloseTo(
      -1.63,
    )
    expect(margenRecargoContraCosto({ tipo_valor: 'porcentaje', valor: 10 }, null)).toBeNull()
    expect(margenRecargoContraCosto({ tipo_valor: 'monto_fijo', valor: 500 }, 3.63)).toBeNull()
  })
})
