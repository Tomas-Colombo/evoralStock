import { describe, expect, it } from 'vitest'
import type { ArancelCobroRow, CuentaDestinoRow } from '@/lib/types/ventas'
import {
  cobranzaCuadra,
  normalizarPagos,
  nuevoPago,
  sumaPagos,
} from './cobranza'

function cuenta(overrides: Partial<CuentaDestinoRow> & { id_cuenta_destino: string; tipo: CuentaDestinoRow['tipo'] }): CuentaDestinoRow {
  return {
    id_tenant: 't-1',
    nombre: overrides.id_cuenta_destino,
    titular: null,
    identificador: null,
    activo: true,
    es_predeterminada: false,
    ret_iva_pct: 0,
    ret_ganancias_pct: 0,
    ret_iibb_pct: 0,
    imp_deb_cred_pct: 0,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

function arancel(overrides: Partial<ArancelCobroRow> & { id_cuenta_destino: string; medio: ArancelCobroRow['medio'] }): ArancelCobroRow {
  return {
    id_arancel_cobro: 'ar-1',
    id_tenant: 't-1',
    cuotas: null,
    arancel_pct: 3,
    iva_arancel_pct: 21,
    dias_acreditacion: 14,
    vigente_desde: '2026-01-01',
    vigente_hasta: null,
    notas: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

const cuentas = [
  cuenta({ id_cuenta_destino: 'caja', tipo: 'efectivo', nombre: 'Caja' }),
  cuenta({ id_cuenta_destino: 'mp', tipo: 'billetera_virtual', nombre: 'Mercado Pago' }),
  cuenta({ id_cuenta_destino: 'banco', tipo: 'banco', nombre: 'Banco' }),
]

const aranceles = [
  arancel({ id_arancel_cobro: 'ar-mp-cred', id_cuenta_destino: 'mp', medio: 'tarjeta_credito', cuotas: 6 }),
  arancel({ id_arancel_cobro: 'ar-banco-deb', id_cuenta_destino: 'banco', medio: 'tarjeta_debito' }),
]

describe('cobranza', () => {
  it('un pago sin tocar sigue al total', () => {
    const pagos = [nuevoPago(cuentas, 0, 'efectivo', aranceles)]
    const norm = normalizarPagos(pagos, 15000, cuentas, aranceles)
    expect(norm[0].monto).toBe(15000)
    expect(cobranzaCuadra(norm, 15000)).toBe(true)
  })

  it('bajar un pago tocado deja deuda (no vuelve a estirarse al total)', () => {
    const pago = { ...nuevoPago(cuentas, 15000, 'efectivo', aranceles), monto: 5000, tocado: true }
    const norm = normalizarPagos([pago], 15000, cuentas, aranceles)
    expect(norm[0].monto).toBe(5000)
    expect(sumaPagos(norm)).toBe(5000)
    expect(cobranzaCuadra(norm, 15000)).toBe(false)
  })

  it('cambiar de medio cambia la cuenta y vuelve las cuotas a 1', () => {
    const pagoEnMp = {
      ...nuevoPago(cuentas, 10000, 'tarjeta_credito', aranceles),
      idCuenta: 'mp',
      cuotas: 6,
    }
    const cambiadoAEfectivo = { ...pagoEnMp, medio: 'efectivo' as const }
    const normEfectivo = normalizarPagos([cambiadoAEfectivo], 10000, cuentas, aranceles)
    expect(normEfectivo[0].idCuenta).toBe('caja')
    expect(normEfectivo[0].cuotas).toBeNull()

    // Si vuelve a tarjeta_credito desde una cuenta inválida (caja), cambia cuenta y pone cuotas en 1.
    const cambiadoACredito = { ...normEfectivo[0], medio: 'tarjeta_credito' as const, cuotas: 6 }
    const normCredito = normalizarPagos([cambiadoACredito], 10000, cuentas, aranceles)
    expect(normCredito[0].idCuenta).toBe('mp')
    expect(normCredito[0].cuotas).toBe(1)
  })

  it('las cuotas solo existen en tarjeta_credito', () => {
    const debitoConCuotas = {
      ...nuevoPago(cuentas, 10000, 'tarjeta_debito', aranceles),
      cuotas: 3,
    }
    const normDebito = normalizarPagos([debitoConCuotas], 10000, cuentas, aranceles)
    expect(normDebito[0].cuotas).toBeNull()

    const creditoSinCuotas = {
      ...nuevoPago(cuentas, 10000, 'tarjeta_credito', aranceles),
      cuotas: null,
    }
    const normCredito = normalizarPagos([creditoSinCuotas], 10000, cuentas, aranceles)
    expect(normCredito[0].cuotas).toBe(1)
  })
})
