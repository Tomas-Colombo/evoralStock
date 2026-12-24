import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockSession, mockIp } = vi.hoisted(() => ({
  mockSession: vi.fn(),
  mockIp: vi.fn(),
}))

vi.mock('@/lib/dal/session', () => ({ verifySession: mockSession }))
vi.mock('@/lib/utils/ip', () => ({ getClientIp: mockIp }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

vi.mock('@/lib/inventario/aplicacion/crear-ingreso-completo', () => ({
  crearIngresoCompleto: vi.fn(),
}))
vi.mock('@/lib/inventario/aplicacion/crear-producto', () => ({
  crearProducto: vi.fn(),
}))
vi.mock('@/lib/inventario/aplicacion/completar-costo-ingreso', () => ({
  completarCostoIngreso: vi.fn(),
}))

import * as ucIngreso from '@/lib/inventario/aplicacion/crear-ingreso-completo'
import * as ucProducto from '@/lib/inventario/aplicacion/crear-producto'
import * as ucCompletar from '@/lib/inventario/aplicacion/completar-costo-ingreso'
import {
  completarCostoIngresoAction,
  crearIngresoCompletoAction,
} from './ingresos'
import { createProductoAction } from './productos'

const CAT_ID = '11111111-1111-4111-8111-111111111111'
const PROV_ID = '22222222-2222-4222-8222-222222222222'
const ING_ID = '33333333-3333-4333-8333-333333333333'
const DET_ID = '44444444-4444-4444-8444-444444444444'

function sesionCon(opts: {
  modulos?: string[]
  permisos?: Record<string, string[]>
}) {
  return {
    tenantId: 't1',
    rolId: 'r1',
    user: { id: 'u1', email: 'u1@test.com' },
    permisos: opts.permisos ?? {
      inventario: ['ver', 'crear', 'cargar_costos', 'ver_costos'],
    },
    esRevendedora: false,
    revendedoraId: null,
    modulosHabilitados: opts.modulos ?? ['inventario', 'cuenta_corriente'],
  }
}

describe('Actions de inventario — cuenta corriente (REQ-CCP-04 y REQ-CCP-06)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockIp.mockResolvedValue('127.0.0.1')
  })

  it('crearIngresoCompletoAction rechaza condicionPago explícita sin cuenta_corriente.editar', async () => {
    mockSession.mockResolvedValue(sesionCon({}))

    const res = await crearIngresoCompletoAction({
      idProveedor: PROV_ID,
      tipoIngreso: 'compra',
      condicionPago: 'contado',
      lineas: [
        { esNuevo: true, idProducto: null, idCategoria: CAT_ID, nombre: 'A', cantidad: 1, costoUnitario: null },
      ],
    })

    expect(res).toEqual({ ok: false, reason: 'no-permission' })
    expect(ucIngreso.crearIngresoCompleto).not.toHaveBeenCalled()
  })

  it('crearIngresoCompletoAction rechaza cuenta_corriente explícita con módulo apagado', async () => {
    mockSession.mockResolvedValue(
      sesionCon({
        modulos: ['inventario'],
        permisos: {
          inventario: ['ver', 'crear'],
          cuenta_corriente: ['ver', 'editar'],
        },
      }),
    )

    const res = await crearIngresoCompletoAction({
      idProveedor: PROV_ID,
      tipoIngreso: 'compra',
      condicionPago: 'cuenta_corriente',
      lineas: [
        { esNuevo: true, idProducto: null, idCategoria: CAT_ID, nombre: 'A', cantidad: 1, costoUnitario: null },
      ],
    })

    expect(res).toEqual({ ok: false, reason: 'module-disabled' })
    expect(ucIngreso.crearIngresoCompleto).not.toHaveBeenCalled()
  })

  it('crearIngresoCompletoAction pasa moneda null cuando no viene elegida', async () => {
    mockSession.mockResolvedValue(sesionCon({}))
    vi.mocked(ucIngreso.crearIngresoCompleto).mockResolvedValueOnce({
      ok: true,
      data: { id: ING_ID, itemsGenerados: 1 },
    })

    const res = await crearIngresoCompletoAction({
      idProveedor: PROV_ID,
      tipoIngreso: 'compra',
      moneda: null,
      lineas: [
        { esNuevo: true, idProducto: null, idCategoria: CAT_ID, nombre: 'A', cantidad: 1, costoUnitario: null },
      ],
    })

    expect(res.ok).toBe(true)
    expect(ucIngreso.crearIngresoCompleto).toHaveBeenCalledWith(
      expect.objectContaining({ moneda: null, condicionPago: null, plazoDias: null }),
    )
  })

  it('createProductoAction rechaza condicionPago explícita sin cuenta_corriente.editar', async () => {
    mockSession.mockResolvedValue(sesionCon({}))

    const res = await createProductoAction({
      idCategoria: CAT_ID,
      nombre: 'Remera',
      idProveedor: PROV_ID,
      condicionPago: 'cuenta_corriente',
      stock: [{ talle: null, cantidad: 2 }],
    })

    expect(res).toEqual({ ok: false, reason: 'no-permission' })
    expect(ucProducto.crearProducto).not.toHaveBeenCalled()
  })

  it('completarCostoIngresoAction pasa moneda al caso de uso y valida contra MONEDAS', async () => {
    mockSession.mockResolvedValue(sesionCon({}))
    vi.mocked(ucCompletar.completarCostoIngreso).mockResolvedValueOnce({
      ok: true,
      data: { itemsActualizados: 3 },
    })

    const okRes = await completarCostoIngresoAction({
      idIngreso: ING_ID,
      moneda: 'USD',
      lineas: [{ idDetalle: DET_ID, costoUnitario: 20 }],
    })
    expect(okRes).toEqual({ ok: true, data: { itemsActualizados: 3 } })
    expect(ucCompletar.completarCostoIngreso).toHaveBeenCalledWith(
      expect.objectContaining({ idIngreso: ING_ID, moneda: 'USD' }),
    )

    const badRes = await completarCostoIngresoAction({
      idIngreso: ING_ID,
      // @ts-expect-error test validación runtime
      moneda: 'EUR',
      lineas: [{ idDetalle: DET_ID, costoUnitario: 20 }],
    })
    expect(badRes).toEqual({ ok: false, reason: 'moneda-invalida' })
  })
})
