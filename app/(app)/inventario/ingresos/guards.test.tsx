import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { Session } from '@/lib/dal/session'

const redirectMock = vi.fn((url: string) => {
  throw new Error(`REDIRECT:${url}`)
})

vi.mock('next/navigation', () => ({
  redirect: (url: string) => redirectMock(url),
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

vi.mock('@/lib/dal/inventario/ingreso', () => ({
  INGRESOS_PAGE_SIZE: 25,
  listIngresosConResumen: vi.fn(async () => ({ rows: [], total: 0 })),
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

vi.mock('./nuevo/_components/NuevoIngresoView', () => ({
  NuevoIngresoView: () => <div data-testid="nuevo-ingreso-view" />,
}))

import IngresosLayout from './layout'
import IngresosPage from './page'
import NuevoIngresoPage from './nuevo/page'

describe('Guards de /inventario/ingresos', () => {
  beforeEach(() => {
    redirectMock.mockClear()
  })

  it('IngresosLayout redirige a /no-autorizado sin inventario.ver_ingresos', async () => {
    currentSession = { ...sessionBase, permisos: { inventario: ['ver'] } }
    await expect(IngresosLayout({ children: <div>ok</div> })).rejects.toThrow(
      'REDIRECT:/no-autorizado?e=no-permission',
    )
  })

  it('IngresosLayout permite acceso con inventario.ver_ingresos', async () => {
    currentSession = { ...sessionBase, permisos: { inventario: ['ver', 'ver_ingresos'] } }
    const res = await IngresosLayout({ children: <div>ok</div> })
    expect(res).toBeTruthy()
    expect(redirectMock).not.toHaveBeenCalled()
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
