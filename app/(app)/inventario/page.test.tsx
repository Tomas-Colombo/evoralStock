import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import InventarioHome from './page'
import * as guardModule from '@/lib/dal/guard'
import * as sessionModule from '@/lib/dal/session'
import * as productoDal from '@/lib/dal/inventario/producto'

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
  puedeActualizarPrecio: vi.fn().mockReturnValue(false),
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

const nuevoProductoModalSpy = vi.fn()
vi.mock('./_components/NuevoProductoModalButton', () => ({
  NuevoProductoModalButton: (props: Record<string, unknown>) => {
    nuevoProductoModalSpy(props)
    return <button type="button">Nuevo producto</button>
  },
}))

const productosTableSpy = vi.fn()
vi.mock('./_components/ProductosTableClient', () => ({
  ProductosTableClient: (props: Record<string, unknown>) => {
    productosTableSpy(props)
    return <div data-testid="productos-table" />
  },
}))

const topbarPropsSpy = vi.fn()
vi.mock('@/components/shell/Topbar', () => ({
  Topbar: (props: Record<string, unknown>) => {
    topbarPropsSpy(props)
    return (
      <header>
        <h1>{String(props.title)}</h1>
        <div>{props.filters as React.ReactNode}</div>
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

  it('con inventario.crear y sin ver_ingresos muestra "Nuevo ingreso" y habilita Restock en la tabla', async () => {
    vi.mocked(guardModule.hasModuleAccess).mockImplementation(
      (_session, modulo, accion) => modulo === 'inventario' && accion === 'crear',
    )

    const jsx = await InventarioHome({ searchParams: Promise.resolve({}) })
    render(jsx)

    expect(screen.getByText('Nuevo ingreso')).toBeInTheDocument()
    expect(productosTableSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ puedeCrearIngreso: true }),
    )
  })

  it('sin permiso de ingreso oculta "Nuevo ingreso" y deja los otros accesos', async () => {
    vi.mocked(guardModule.hasModuleAccess).mockReturnValue(false)

    const jsx = await InventarioHome({ searchParams: Promise.resolve({}) })
    render(jsx)

    expect(screen.queryByText('Escanear QR')).not.toBeInTheDocument()
    expect(screen.queryByText('Nuevo ingreso')).not.toBeInTheDocument()
    expect(screen.getByText('Nuevo producto')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Categorías' })).toHaveAttribute(
      'href',
      '/inventario/categorias',
    )
  })

  it('por defecto pide estado "activos" y con valor inválido vuelve a "activos"', async () => {
    vi.mocked(guardModule.hasModuleAccess).mockReturnValue(false)

    await InventarioHome({ searchParams: Promise.resolve({}) })
    expect(productoDal.listProductosSinCostoPaginado).toHaveBeenLastCalledWith(
      expect.objectContaining({ estado: 'activos' }),
    )

    await InventarioHome({ searchParams: Promise.resolve({ estado: 'cualquier-cosa' }) })
    expect(productoDal.listProductosSinCostoPaginado).toHaveBeenLastCalledWith(
      expect.objectContaining({ estado: 'activos' }),
    )
  })

  it('traduce el filtro de stock para la base e ignora valores desconocidos', async () => {
    vi.mocked(guardModule.hasModuleAccess).mockReturnValue(false)
    for (const [stock, esperado] of [
      ['sin', { sinStock: true, diasMinimos: null }],
      ['sin_precio', { sinStock: false, sinPrecio: true, diasMinimos: null }],
      ['90', { sinStock: false, diasMinimos: 90 }],
      ['7', { sinStock: false, diasMinimos: null }],
    ] as const) {
      await InventarioHome({ searchParams: Promise.resolve({ stock }) })
      expect(productoDal.listProductosSinCostoPaginado).toHaveBeenLastCalledWith(
        expect.objectContaining(esperado),
      )
    }
  })

  it('pasa estado "baja" o "todos" al DAL y mantiene solo activos para NuevoProductoModalButton', async () => {
    vi.mocked(guardModule.hasModuleAccess).mockReturnValue(false)
    const activos = [{ id_producto: 'a1', nombre: 'Activo', sku: 'A-1' }]
    const bajas = [{ id_producto: 'b1', nombre: 'Baja', sku: 'B-1' }]

    vi.mocked(productoDal.listProductosParaBuscador).mockImplementation(async (estado) =>
      estado === 'baja' ? bajas : activos,
    )

    const jsxBaja = await InventarioHome({ searchParams: Promise.resolve({ estado: 'baja' }) })
    render(jsxBaja)

    expect(productoDal.listProductosSinCostoPaginado).toHaveBeenLastCalledWith(
      expect.objectContaining({ estado: 'baja' }),
    )
    expect(productoDal.listProductosParaBuscador).toHaveBeenCalledWith('activos')
    expect(productoDal.listProductosParaBuscador).toHaveBeenCalledWith('baja')
    expect(nuevoProductoModalSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ productos: activos }),
    )

    await InventarioHome({ searchParams: Promise.resolve({ estado: 'todos' }) })
    expect(productoDal.listProductosSinCostoPaginado).toHaveBeenLastCalledWith(
      expect.objectContaining({ estado: 'todos' }),
    )
  })
})
