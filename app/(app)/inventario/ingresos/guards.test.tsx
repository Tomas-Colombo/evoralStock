import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { Session } from '@/lib/dal/session'

const redirectMock = vi.fn((url: string) => {
  throw new Error(`REDIRECT:${url}`)
})

vi.mock('next/navigation', () => ({
  redirect: (url: string) => redirectMock(url),
  notFound: vi.fn(() => {
    throw new Error('NOT_FOUND')
  }),
}))

const sessionBase: Session = {
  user: { id: 'u-1', email: 'test@example.com' },
  tenantId: 't-1',
  rolId: 'r-1',
  rolNombre: 'Operador',
  permisos: { inventario: ['ver'] },
  modulosHabilitados: ['inventario'],
  subdominioOk: true,
  idRevendedora: null,
  marca: { nombre: 'Tienda', logoUrl: null },
}

let currentSession: Session = sessionBase

vi.mock('@/lib/dal/session', () => ({
  verifySession: vi.fn(async () => currentSession),
}))

const listIngresosMock = vi.fn(async () => ({ rows: [], total: 0 }))
const getIngresoMock = vi.fn(async () => ({
  id_ingreso: 'ing-1',
  fecha: '2026-12-20T00:00:00Z',
  confirmado: true,
  cancelado_at: null,
  numero_remito: null,
  id_proveedor: null,
  detalle: [],
}))

vi.mock('@/lib/dal/inventario/ingreso', () => ({
  INGRESOS_PAGE_SIZE: 25,
  listIngresosConResumen: () => listIngresosMock(),
  contarIngresosBorrador: async () => 0,
  getIngreso: () => getIngresoMock(),
}))

vi.mock('@/lib/dal/inventario/ingreso-partes', () => ({
  getIngresoCabecera: vi.fn(async () => null),
  getMaxParteRemito: vi.fn(async () => 1),
  listPartesDeFactura: vi.fn(async () => []),
}))

vi.mock('@/lib/dal/inventario/correccion-costo', () => ({
  getUltimasCorreccionesIngreso: vi.fn(async () => new Map()),
}))

vi.mock('@/lib/dal/inventario/etiquetas-ingreso', () => ({
  getConteoImprimiblesPorIngreso: vi.fn(async () => ({
    total: 0,
    porProducto: {},
    porProductoTalle: {},
  })),
}))

vi.mock('@/lib/dal/inventario/proveedor', () => ({
  listProveedoresActivos: vi.fn(async () => []),
}))

vi.mock('@/lib/dal/inventario/categoria', () => ({
  listCategoriasActivas: vi.fn(async () => []),
}))

vi.mock('@/lib/dal/inventario/producto', () => ({
  getProducto: vi.fn(async () => null),
  listProductosConDetalle: vi.fn(async () => []),
  listProductosSinCosto: vi.fn(async () => []),
}))

vi.mock('@/lib/dal/inventario/item', () => ({
  getUltimoContextoIngresoProducto: vi.fn(async () => null),
}))

vi.mock('@/lib/dal/precios/cotizacion', () => ({
  leerCotizacionVigente: vi.fn(async () => null),
}))

vi.mock('@/components/shell/Topbar', () => ({
  Topbar: ({ actions }: { actions?: React.ReactNode }) => <div data-testid="topbar">{actions}</div>,
}))

vi.mock('./_components/IngresosTable', () => ({
  IngresosTable: () => <div data-testid="ingresos-table" />,
}))

const nuevoIngresoViewSpy = vi.fn()
vi.mock('./nuevo/_components/NuevoIngresoView', () => ({
  NuevoIngresoView: (props: Record<string, unknown>) => {
    nuevoIngresoViewSpy(props)
    return <div data-testid="nuevo-ingreso-view" />
  },
}))

vi.mock('./[id]/_components/IngresoDetalleView', () => ({
  IngresoDetalleView: () => <div data-testid="ingreso-detalle-view" />,
}))

import IngresosPage from './page'
import IngresoDetallePage from './[id]/page'
import NuevoIngresoPage from './nuevo/page'

describe('Guards de /inventario/ingresos', () => {
  beforeEach(() => {
    redirectMock.mockClear()
    listIngresosMock.mockClear()
    getIngresoMock.mockClear()
    nuevoIngresoViewSpy.mockClear()
  })

  it('IngresosPage redirige a /no-autorizado sin inventario.ver_ingresos y no consulta datos', async () => {
    currentSession = { ...sessionBase, permisos: { inventario: ['ver', 'crear'] } }
    await expect(IngresosPage({ searchParams: Promise.resolve({}) })).rejects.toThrow(
      'REDIRECT:/no-autorizado?e=no-permission',
    )
    expect(listIngresosMock).not.toHaveBeenCalled()
  })

  it('IngresosPage permite acceso con inventario.ver_ingresos', async () => {
    currentSession = { ...sessionBase, permisos: { inventario: ['ver', 'ver_ingresos'] } }
    const res = await IngresosPage({ searchParams: Promise.resolve({}) })
    expect(res).toBeTruthy()
    expect(redirectMock).not.toHaveBeenCalled()
  })

  it('IngresoDetallePage redirige a /no-autorizado sin inventario.ver_ingresos y no consulta datos', async () => {
    currentSession = { ...sessionBase, permisos: { inventario: ['ver', 'crear'] } }
    await expect(
      IngresoDetallePage({
        params: Promise.resolve({ id: 'ing-1' }),
        searchParams: Promise.resolve({}),
      }),
    ).rejects.toThrow('REDIRECT:/no-autorizado?e=no-permission')
    expect(getIngresoMock).not.toHaveBeenCalled()
  })

  it('IngresoDetallePage permite acceso con inventario.ver_ingresos', async () => {
    currentSession = { ...sessionBase, permisos: { inventario: ['ver', 'ver_ingresos'] } }
    const res = await IngresoDetallePage({
      params: Promise.resolve({ id: 'ing-1' }),
      searchParams: Promise.resolve({}),
    })
    expect(res).toBeTruthy()
    expect(redirectMock).not.toHaveBeenCalled()
  })

  it('NuevoIngresoPage abre con inventario.ver + inventario.crear sin ver_ingresos y pasa puedeVerIngresos=false', async () => {
    currentSession = { ...sessionBase, permisos: { inventario: ['ver', 'crear'] } }
    const el = await NuevoIngresoPage({
      searchParams: Promise.resolve({ from: '/inventario/productos/p-1/ficha' }),
    })
    render(el)
    expect(redirectMock).not.toHaveBeenCalled()
    expect(nuevoIngresoViewSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        puedeVerIngresos: false,
        backHref: '/inventario/productos/p-1/ficha',
      }),
    )
  })

  it('NuevoIngresoPage redirige a /no-autorizado sin inventario.crear', async () => {
    currentSession = { ...sessionBase, permisos: { inventario: ['ver', 'ver_ingresos'] } }
    await expect(
      NuevoIngresoPage({ searchParams: Promise.resolve({}) }),
    ).rejects.toThrow('REDIRECT:/no-autorizado?e=no-permission')
  })

  it('IngresosPage oculta el botón Nuevo ingreso si no tiene inventario.crear', async () => {
    currentSession = { ...sessionBase, permisos: { inventario: ['ver', 'ver_ingresos'] } }
    const el = await IngresosPage({ searchParams: Promise.resolve({}) })
    render(el)
    expect(screen.queryByText('Nuevo ingreso')).toBeNull()
  })

  it('IngresosPage muestra el botón Nuevo ingreso cuando tiene inventario.crear', async () => {
    currentSession = {
      ...sessionBase,
      permisos: { inventario: ['ver', 'ver_ingresos', 'crear'] },
    }
    const el = await IngresosPage({ searchParams: Promise.resolve({}) })
    render(el)
    expect(screen.getByText('Nuevo ingreso')).toBeDefined()
  })
})
