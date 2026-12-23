import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  actualizarArancelCobroAction,
  crearArancelCobroAction,
  crearCuentaDestinoAction,
} from './cuentas'
import * as dalArancel from '@/lib/dal/ventas/arancel'
import * as dalCuenta from '@/lib/dal/ventas/cuenta-destino'
import * as sessionModule from '@/lib/dal/session'
import * as guardModule from '@/lib/dal/guard'

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}))

vi.mock('@/lib/dal/session', () => ({
  verifySession: vi.fn(),
}))

vi.mock('@/lib/dal/guard', () => ({
  requireModuleRole: vi.fn(),
}))

vi.mock('@/lib/dal/ventas/cuenta-destino', () => ({
  spCrearCuentaDestino: vi.fn(),
  spMarcarCuentaPredeterminada: vi.fn(),
  updateCuentaDestino: vi.fn(),
}))

vi.mock('@/lib/dal/ventas/arancel', () => ({
  cerrarVigenciaArancel: vi.fn(),
  createArancelCobro: vi.fn(),
  updateArancelCobro: vi.fn(),
}))

describe('precios cuentas actions', () => {
  const fakeSession = {
    tenantId: 'tenant-123',
    user: { id: 'user-456' },
  } as unknown as sessionModule.Session

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(sessionModule.verifySession).mockResolvedValue(fakeSession)
    vi.mocked(guardModule.requireModuleRole).mockResolvedValue(undefined)
  })

  // REQ-ALTA-03: cuenta + retenciones + aranceles se crean atómicamente en sp_crear_cuenta_destino
  // (antes devolvía arancelesFallidos y dejaba la cuenta creada a medias).
  it('crea cuenta y aranceles atómicamente vía spCrearCuentaDestino sin arancelesFallidos', async () => {
    vi.mocked(dalCuenta.spCrearCuentaDestino).mockResolvedValueOnce('cta-1')

    const res = await crearCuentaDestinoAction({
      nombre: 'Cuenta MP',
      tipo: 'billetera_virtual',
      aranceles: [
        { medio: 'tarjeta_debito', arancelPct: 2.5, ivaArancelPct: 21, diasAcreditacion: 1 },
        { medio: 'tarjeta_credito', arancelPct: 5, ivaArancelPct: 21, diasAcreditacion: 14 },
      ],
    })

    expect(res).toEqual({
      ok: true,
      data: { id: 'cta-1' },
    })
    expect(dalCuenta.spCrearCuentaDestino).toHaveBeenCalledWith(
      expect.objectContaining({
        nombre: 'Cuenta MP',
        tipo: 'billetera_virtual',
        aranceles: [
          { medio: 'tarjeta_debito', arancelPct: 2.5, ivaArancelPct: 21, diasAcreditacion: 1 },
          { medio: 'tarjeta_credito', arancelPct: 5, ivaArancelPct: 21, diasAcreditacion: 14 },
        ],
      }),
    )
  })

  // REQ-ALTA-03: si spCrearCuentaDestino falla por arancel duplicado, falla toda la alta.
  it('si spCrearCuentaDestino falla (ej. arancel duplicado), devuelve ok: false', async () => {
    vi.mocked(dalCuenta.spCrearCuentaDestino).mockRejectedValueOnce(
      new Error('sp_crear_cuenta_destino: duplicate key value violates unique constraint "arancel_cobro_vigente_uk"'),
    )

    const res = await crearCuentaDestinoAction({
      nombre: 'Cuenta MP',
      tipo: 'billetera_virtual',
      aranceles: [
        { medio: 'tarjeta_debito', arancelPct: 2.5, ivaArancelPct: 21, diasAcreditacion: 1 },
        { medio: 'tarjeta_debito', arancelPct: 3, ivaArancelPct: 21, diasAcreditacion: 1 },
      ],
    })

    expect(res.ok).toBe(false)
  })

  it('valida con Zod strictObject: rechaza nombre-invalido, porcentaje-invalido y dias-invalidos', async () => {
    await expect(
      crearCuentaDestinoAction({ nombre: 'A', tipo: 'efectivo' }),
    ).resolves.toEqual({ ok: false, reason: 'nombre-invalido' })

    await expect(
      crearCuentaDestinoAction({
        nombre: 'Caja',
        tipo: 'efectivo',
        aranceles: [{ medio: 'efectivo', arancelPct: 120, ivaArancelPct: 21, diasAcreditacion: 0 }],
      }),
    ).resolves.toEqual({ ok: false, reason: 'porcentaje-invalido' })

    await expect(
      crearCuentaDestinoAction({
        nombre: 'Caja',
        tipo: 'efectivo',
        aranceles: [{ medio: 'efectivo', arancelPct: 1, ivaArancelPct: 21, diasAcreditacion: -1 }],
      }),
    ).resolves.toEqual({ ok: false, reason: 'dias-invalidos' })

    expect(dalCuenta.spCrearCuentaDestino).not.toHaveBeenCalled()
  })

  // dias_acreditacion es smallint: 1.5 llegaba a la base y volvía como error genérico.
  it('rechaza días de acreditación con decimales en las tres entradas', async () => {
    const esperado = { ok: false, reason: 'dias-invalidos' }

    await expect(
      crearCuentaDestinoAction({
        nombre: 'Caja',
        tipo: 'efectivo',
        aranceles: [{ medio: 'efectivo', arancelPct: 1, ivaArancelPct: 21, diasAcreditacion: 1.5 }],
      }),
    ).resolves.toEqual(esperado)
    await expect(
      crearArancelCobroAction({
        idCuentaDestino: 'cta-1',
        medio: 'tarjeta_debito',
        arancelPct: 1,
        diasAcreditacion: 1.5,
      }),
    ).resolves.toEqual(esperado)
    await expect(
      actualizarArancelCobroAction({ id: 'ar-1', patch: { dias_acreditacion: 1.5 } }),
    ).resolves.toEqual(esperado)

    expect(dalCuenta.spCrearCuentaDestino).not.toHaveBeenCalled()
    expect(dalArancel.createArancelCobro).not.toHaveBeenCalled()
    expect(dalArancel.updateArancelCobro).not.toHaveBeenCalled()
  })
})
