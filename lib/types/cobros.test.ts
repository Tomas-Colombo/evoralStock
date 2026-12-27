import { describe, expect, it } from 'vitest'
import { desgloseCosto, type DesgloseCostoGuardado } from './cobros'

describe('desgloseCosto', () => {
  it('un pago anterior a 00057 (`{}`) no tiene desglose', () => {
    expect(desgloseCosto({} as DesgloseCostoGuardado)).toBeNull()
  })

  it('reconoce el desglose sin tarifario', () => {
    const d: DesgloseCostoGuardado = {
      sin_tarifario: true,
      costo_total: 0,
      neto: 100,
      dias_acreditacion: 0,
    }
    expect(desgloseCosto(d)).toBe(d)
  })

  it('reconoce el desglose completo', () => {
    const d: DesgloseCostoGuardado = {
      sin_tarifario: false,
      id_arancel_cobro: 'ar-1',
      arancel_pct: 6.29,
      arancel_monto: 6.29,
      iva_arancel_pct: 21,
      iva_arancel_monto: 1.32,
      retenciones: [],
      costo_total: 7.61,
      neto: 92.39,
      dias_acreditacion: 18,
    }
    expect(desgloseCosto(d)).toBe(d)
  })
})
