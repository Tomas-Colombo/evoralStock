import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import ProveedorPerfilPage from './page'
import * as sessionModule from '@/lib/dal/session'
import * as guardModule from '@/lib/dal/guard'
import * as proveedorDal from '@/lib/dal/inventario/proveedor'
import * as ingresoDal from '@/lib/dal/inventario/ingreso'
import * as consignacionDal from '@/lib/dal/consignaciones/consignacion'
import * as rendicionDal from '@/lib/dal/rendiciones/rendicion'

vi.mock('next/navigation', () => ({
  notFound: vi.fn(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/proveedores/prov-1',
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock('@/components/shell/Topbar', () => ({
  Topbar: ({ title }: { title: string }) => <header><h1>{title}</h1></header>,
}))

vi.mock('./_components/BajaProveedorButton', () => ({
  BajaProveedorButton: () => <button type="button">Dar de baja</button>,
}))

vi.mock('./_components/EditarProveedorButton', () => ({
  EditarProveedorButton: () => <button type="button">Editar</button>,
}))

vi.mock('@/components/shell/FiltroPeriodo', () => ({
  FiltroPeriodo: ({ ariaLabel }: { ariaLabel: string }) => (
    <div role="search" aria-label={ariaLabel}>FiltroPeriodo</div>
  ),
}))

vi.mock('@/lib/dal/session', () => ({
  verifySession: vi.fn(),
}))

vi.mock('@/lib/dal/guard', () => ({
  hasModuleAccess: vi.fn(),
  hasPermission: vi.fn().mockReturnValue(false),
}))

vi.mock('@/lib/dal/inventario/proveedor', () => ({
  getProveedor: vi.fn(),
  getPerfilProveedorPorId: vi.fn(),
}))

vi.mock('@/lib/dal/inventario/ingreso', () => ({
  listIngresosDeProveedor: vi.fn(),
}))

vi.mock('@/lib/dal/consignaciones/consignacion', () => ({
  listConsignaciones: vi.fn(),
}))

vi.mock('@/lib/dal/rendiciones/rendicion', () => ({
  listRendiciones: vi.fn(),
}))

const proveedorMock = {
  id_proveedor: 'prov-1',
  id_tenant: 't-1',
  nombre: 'Textil Norte',
  tipo: 'consignatario',
  telefono: '1122334455',
  email: 'contacto@textil.com',
  cuit: '20-12345678-9',
  dias_rotacion: 30,
  notas: 'Entrega los martes',
  activo: true,
  created_at: '',
  updated_at: '',
}

const perfilMock = {
  items_disponibles: 10,
  consignaciones_activas: 2,
  monto_pendiente_rendicion: 5000,
  lineas_pendientes_rendicion: 3,
  monto_rendido_historico: 12000,
  rendiciones_pendientes_pago: 1,
  valor_stock_consignacion: 8000,
  items_en_stock_consignacion: 4,
  items_costo_pendiente_consignacion: 0,
  deuda_total_consignacion: 13000,
}

describe('ProveedorPerfilPage — Permisos y consultas', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(sessionModule.verifySession).mockResolvedValue({
      tenantId: 't-1',
      user: { id: 'u-1' },
      modulosHabilitados: ['inventario', 'consignaciones', 'rendiciones'],
    } as unknown as sessionModule.Session)
    vi.mocked(proveedorDal.getProveedor).mockResolvedValue(proveedorMock as never)
    vi.mocked(proveedorDal.getPerfilProveedorPorId).mockResolvedValue(perfilMock as never)
    vi.mocked(ingresoDal.listIngresosDeProveedor).mockResolvedValue([])
    vi.mocked(consignacionDal.listConsignaciones).mockResolvedValue([])
    vi.mocked(rendicionDal.listRendiciones).mockResolvedValue([])
  })

  it('solo con inventario.ver_proveedores muestra contacto y notas, oculta tablas/KPIs/filtro y no los consulta', async () => {
    vi.mocked(guardModule.hasModuleAccess).mockReturnValue(false)

    const jsx = await ProveedorPerfilPage({
      params: Promise.resolve({ id: 'prov-1' }),
      searchParams: Promise.resolve({}),
    })
    render(jsx)

    expect(screen.getByText('contacto@textil.com')).toBeInTheDocument()
    expect(screen.getByText('Entrega los martes')).toBeInTheDocument()
    expect(screen.queryByRole('search', { name: 'Filtrar perfil por período' })).toBeNull()
    expect(screen.queryByText('Ingresos de mercadería')).toBeNull()
    expect(screen.queryByText('Consignaciones')).toBeNull()
    expect(screen.queryByText('Rendiciones')).toBeNull()
    expect(screen.queryByText('Consignaciones activas')).toBeNull()

    expect(proveedorDal.getPerfilProveedorPorId).not.toHaveBeenCalled()
    expect(ingresoDal.listIngresosDeProveedor).not.toHaveBeenCalled()
    expect(consignacionDal.listConsignaciones).not.toHaveBeenCalled()
    expect(rendicionDal.listRendiciones).not.toHaveBeenCalled()
  })

  it('con inventario.ver_ingresos muestra filtro y tabla de ingresos y no consulta consignaciones/rendiciones/perfil', async () => {
    vi.mocked(guardModule.hasModuleAccess).mockImplementation(
      (_s, mod, acc) => mod === 'inventario' && acc === 'ver_ingresos',
    )

    const jsx = await ProveedorPerfilPage({
      params: Promise.resolve({ id: 'prov-1' }),
      searchParams: Promise.resolve({}),
    })
    render(jsx)

    expect(screen.getByRole('search', { name: 'Filtrar perfil por período' })).toBeInTheDocument()
    expect(screen.getByText('Ingresos de mercadería')).toBeInTheDocument()
    expect(screen.queryByText('Consignaciones')).toBeNull()
    expect(screen.queryByText('Rendiciones')).toBeNull()

    expect(ingresoDal.listIngresosDeProveedor).toHaveBeenCalledWith('prov-1')
    expect(proveedorDal.getPerfilProveedorPorId).not.toHaveBeenCalled()
    expect(consignacionDal.listConsignaciones).not.toHaveBeenCalled()
    expect(rendicionDal.listRendiciones).not.toHaveBeenCalled()
  })

  it('con consignaciones.ver muestra filtro, tabla de consignaciones y KPI Consignaciones activas, sin consultar ingresos ni rendiciones', async () => {
    vi.mocked(guardModule.hasModuleAccess).mockImplementation(
      (_s, mod, acc) => mod === 'consignaciones' && acc === 'ver',
    )

    const jsx = await ProveedorPerfilPage({
      params: Promise.resolve({ id: 'prov-1' }),
      searchParams: Promise.resolve({}),
    })
    render(jsx)

    expect(screen.getByRole('search', { name: 'Filtrar perfil por período' })).toBeInTheDocument()
    expect(screen.getByText('Consignaciones')).toBeInTheDocument()
    expect(screen.getByText('Consignaciones activas')).toBeInTheDocument()
    expect(screen.queryByText('Ingresos de mercadería')).toBeNull()
    expect(screen.queryByText('Rendiciones')).toBeNull()
    expect(screen.queryByText('Deuda por consignación')).toBeNull()

    expect(proveedorDal.getPerfilProveedorPorId).toHaveBeenCalledWith('prov-1', {
      puedeVerCostos: false,
      puedeVerRendiciones: false,
    })
    expect(consignacionDal.listConsignaciones).toHaveBeenCalledWith({ idProveedor: 'prov-1' })
    expect(ingresoDal.listIngresosDeProveedor).not.toHaveBeenCalled()
    expect(rendicionDal.listRendiciones).not.toHaveBeenCalled()
  })

  it('con rendiciones.ver muestra filtro, tabla de rendiciones y KPIs de deuda, ocultando Consignaciones activas y sin consultar ingresos ni consignaciones', async () => {
    vi.mocked(guardModule.hasModuleAccess).mockImplementation(
      (_s, mod, acc) => mod === 'rendiciones' && acc === 'ver',
    )

    const jsx = await ProveedorPerfilPage({
      params: Promise.resolve({ id: 'prov-1' }),
      searchParams: Promise.resolve({}),
    })
    render(jsx)

    expect(screen.getByRole('search', { name: 'Filtrar perfil por período' })).toBeInTheDocument()
    expect(screen.getByText('Rendiciones')).toBeInTheDocument()
    expect(screen.getByText('Deuda por consignación')).toBeInTheDocument()
    expect(screen.queryByText('Consignaciones activas')).toBeNull()
    expect(screen.queryByText('Consignaciones')).toBeNull()
    expect(screen.queryByText('Ingresos de mercadería')).toBeNull()

    expect(proveedorDal.getPerfilProveedorPorId).toHaveBeenCalledWith('prov-1', {
      puedeVerCostos: false,
      puedeVerRendiciones: true,
    })
    expect(rendicionDal.listRendiciones).toHaveBeenCalledWith({ idProveedor: 'prov-1' })
    expect(ingresoDal.listIngresosDeProveedor).not.toHaveBeenCalled()
    expect(consignacionDal.listConsignaciones).not.toHaveBeenCalled()
  })
})
