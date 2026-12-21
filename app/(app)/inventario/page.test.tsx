import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import InventarioHome from './page'
import * as guardModule from '@/lib/dal/guard'
import * as sessionModule from '@/lib/dal/session'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/inventario',
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock('@/components/ui/Toast', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}))

vi.mock('@/lib/dal/session', () => ({
  verifySession: vi.fn(),
}))

vi.mock('@/lib/dal/guard', () => ({
  hasModuleAccess: vi.fn(),
  puedeCorregirCostos: vi.fn().mockReturnValue(false),
  puedeVerProveedores: vi.fn().mockReturnValue(false),
}))

vi.mock('@/lib/dal/inventario/producto', () => ({
  PRODUCTOS_PAGE_SIZE: 25,
  getInventarioResumen: vi.fn().mockResolvedValue({
    stockDisponibleTotal: 10,
    productosActivos: 2,
    productosBajoMinimo: 0,
  }),
  listProductosSinCostoPaginado: vi.fn().mockResolvedValue({ rows: [], total: 0 }),
  listProductosParaBuscador: vi.fn().mockResolvedValue([]),
}))

vi.mock('@/lib/dal/inventario/proveedor', () => ({
  countProveedoresActivos: vi.fn().mockResolvedValue(0),
  listProveedoresActivos: vi.fn().mockResolvedValue([]),
}))

vi.mock('@/lib/dal/inventario/categoria', () => ({
  listCategoriasActivas: vi.fn().mockResolvedValue([]),
}))

vi.mock('@/lib/dal/reportes/reportes', () => ({
  listAlertaReposicion: vi.fn().mockResolvedValue([]),
  listAlertaRotacionVencida: vi.fn().mockResolvedValue([]),
}))

vi.mock('@/lib/dal/revendedoras/consignacion', () => ({
  obtenerStockPorTenencia: vi.fn().mockResolvedValue([]),
}))

const topbarPropsSpy = vi.fn()
vi.mock('@/components/shell/Topbar', () => ({
  Topbar: (props: Record<string, unknown>) => {
    topbarPropsSpy(props)
    return (
      <header>
        <h1>{String(props.title)}</h1>
        <div>{props.actions as React.ReactNode}</div>
      </header>
    )
  },
}))

describe('InventarioHome', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(sessionModule.verifySession).mockResolvedValue({
      tenantId: 'tenant-1',
      user: { id: 'user-1' },
      modulosHabilitados: ['inventario'],
    } as unknown as sessionModule.Session)
  })

  it('no muestra "Escanear QR" y con permiso de ingreso mantiene "Nuevo ingreso"', async () => {
    vi.mocked(guardModule.hasModuleAccess).mockImplementation(
      (_session, modulo, accion) => modulo === 'inventario' && (accion === 'ver_ingresos' || accion === 'crear'),
    )

    const jsx = await InventarioHome({ searchParams: Promise.resolve({}) })
    render(jsx)

    expect(screen.queryByText('Escanear QR')).not.toBeInTheDocument()
    expect(screen.getByText('Nuevo ingreso')).toBeInTheDocument()
    expect(topbarPropsSpy.mock.calls[0][0].actions).toBeDefined()
  })

  it('sin permiso de ingreso pasa actions como undefined', async () => {
    vi.mocked(guardModule.hasModuleAccess).mockReturnValue(false)

    const jsx = await InventarioHome({ searchParams: Promise.resolve({}) })
    render(jsx)

    expect(screen.queryByText('Escanear QR')).not.toBeInTheDocument()
    expect(screen.queryByText('Nuevo ingreso')).not.toBeInTheDocument()
    expect(topbarPropsSpy.mock.calls[0][0].actions).toBeUndefined()
  })
})
