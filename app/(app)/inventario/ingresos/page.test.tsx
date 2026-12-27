import type { ReactElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Session } from '@/lib/dal/session'
import { verifySession } from '@/lib/dal/session'
import { contarIngresosBorrador, listIngresosConResumen } from '@/lib/dal/inventario/ingreso'
import { listProveedores } from '@/lib/dal/inventario/proveedor'
import { inicioDelDia, inicioDelDiaSiguiente } from '@/lib/fechas'
import IngresosPage from './page'

vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`)
  }),
}))
vi.mock('@/lib/dal/session', () => ({ verifySession: vi.fn() }))
vi.mock('@/lib/dal/inventario/ingreso', () => ({
  INGRESOS_PAGE_SIZE: 20,
  listIngresosConResumen: vi.fn(),
  contarIngresosBorrador: vi.fn(),
}))
vi.mock('@/lib/dal/inventario/proveedor', () => ({ listProveedores: vi.fn() }))
vi.mock('./_components/IngresosTable', () => ({ IngresosTable: () => null }))
vi.mock('@/components/shell/Topbar', () => ({ Topbar: () => null }))

const PROVEEDOR = '3f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'

function sesion(acciones: string[], modulos = ['inventario', 'consignaciones', 'rendiciones']) {
  vi.mocked(verifySession).mockResolvedValue({
    user: { id: 'u-1', email: 'a@b.com' },
    tenantId: 't-1',
    rolId: 'r-1',
    permisos: { inventario: acciones },
    modulosHabilitados: modulos,
    idRevendedora: null,
  } as unknown as Session)
}

type Params = Awaited<Parameters<typeof IngresosPage>[0]['searchParams']>
const cargar = (params: Params = {}) => IngresosPage({ searchParams: Promise.resolve(params) })
const pedido = () => vi.mocked(listIngresosConResumen).mock.calls[0][0]!

/** Params de los desplegables que la página le pasa al filtro. */
function extras(pagina: ReactElement): string[] {
  const topbar = (pagina.props as { children: ReactElement[] }).children[0]
  const filtros = (topbar.props as { filters: ReactElement }).filters
  const periodo = (filtros.props as { children: ReactElement[] }).children[0]
  return (periodo.props as { extras: Array<{ param: string }> }).extras.map((e) => e.param)
}

describe('IngresosPage: filtros', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sesion(['ver', 'ver_ingresos', 'ver_proveedores'])
    vi.mocked(listIngresosConResumen).mockResolvedValue({ rows: [{ detalle: [] } as never], total: 1 })
    vi.mocked(contarIngresosBorrador).mockResolvedValue(0)
    vi.mocked(listProveedores).mockResolvedValue([])
  })

  it('sin params trae todo el historial', async () => {
    await cargar()
    expect(pedido()).toEqual({
      page: 1,
      pageSize: 20,
      desde: undefined,
      hastaExclusivo: undefined,
      idProveedor: undefined,
      tipoIngreso: undefined,
      confirmado: undefined,
      remito: undefined,
    })
  })

  it('lleva todos los filtros a la consulta, con el día "hasta" incluido', async () => {
    await cargar({
      page: '2',
      desde: '2026-12-01',
      hasta: '2026-12-15',
      proveedor: PROVEEDOR,
      tipo: 'consignacion',
      estado: 'borrador',
      remito: '  R-7 ',
    })
    expect(pedido()).toEqual({
      page: 2,
      pageSize: 20,
      desde: inicioDelDia('2026-12-01'),
      hastaExclusivo: inicioDelDiaSiguiente('2026-12-15'),
      idProveedor: PROVEEDOR,
      tipoIngreso: 'consignacion',
      confirmado: false,
      remito: 'R-7',
    })
  })

  it('ignora los params inválidos en vez de fallar', async () => {
    await cargar({ page: 'x', desde: 'ayer', proveedor: "1' or 1=1", tipo: 'regalo', estado: 'otro' })
    expect(pedido()).toMatchObject({
      page: 1,
      desde: undefined,
      idProveedor: undefined,
      tipoIngreso: undefined,
      confirmado: undefined,
    })
  })

  it('sin permiso de proveedores ni los consulta ni acepta el filtro por URL', async () => {
    sesion(['ver', 'ver_ingresos'], ['inventario'])
    const pagina = await cargar({ proveedor: PROVEEDOR })
    expect(listProveedores).not.toHaveBeenCalled()
    expect(pedido().idProveedor).toBeUndefined()
    // Sin el módulo de consignaciones hay un solo tipo: no se filtra por él.
    expect(extras(pagina)).toEqual(['estado'])
  })

  it('con permiso ofrece proveedor, tipo y estado', async () => {
    expect(extras(await cargar())).toEqual(['proveedor', 'tipo', 'estado'])
  })

  it('una página que ya no existe vuelve a la primera sin perder los filtros', async () => {
    vi.mocked(listIngresosConResumen).mockResolvedValue({ rows: [], total: 0 })
    await expect(cargar({ page: '9', estado: 'borrador', remito: 'R 7' })).rejects.toThrow(
      'REDIRECT:/inventario/ingresos?estado=borrador&remito=R+7',
    )
    await expect(cargar({ page: '9' })).rejects.toThrow(/REDIRECT:\/inventario\/ingresos$/)
  })

  it('los totales de la franja respetan los filtros', async () => {
    vi.mocked(listIngresosConResumen).mockResolvedValue({ rows: [], total: 7 })
    vi.mocked(contarIngresosBorrador).mockResolvedValue(2)
    const pagina = (await cargar({ remito: 'R 7' })) as ReactElement
    const topbar = (pagina.props as { children: ReactElement[] }).children[0]
    const { kpis } = topbar.props as { kpis: Array<{ value: string }> }
    expect(kpis.map((k) => k.value)).toEqual(['7', '5', '2'])
    expect(vi.mocked(contarIngresosBorrador).mock.calls[0][0].remito).toBe('R 7')
  })

  it('sin resultados en la primera página no redirige', async () => {
    vi.mocked(listIngresosConResumen).mockResolvedValue({ rows: [], total: 0 })
    await expect(cargar({ estado: 'borrador' })).resolves.toBeTruthy()
  })
})
