import { render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Session } from '@/lib/dal/session'
import { verifySession } from '@/lib/dal/session'
import { hasModuleAccess } from '@/lib/dal/guard'
import FichaProductoPage from './page'

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NOT_FOUND')
  }),
}))

vi.mock('@/lib/dal/session', () => ({ verifySession: vi.fn() }))
vi.mock('@/lib/dal/guard', () => ({
  hasModuleAccess: vi.fn(),
  puedeCorregirCostos: vi.fn().mockReturnValue(false),
  puedeActualizarPrecio: vi.fn().mockReturnValue(false),
}))

vi.mock('@/lib/dal/inventario/producto', () => ({
  getProducto: vi.fn().mockResolvedValue({
    id_producto: 'p-1',
    id_categoria: 'cat-1',
    nombre: 'Remera',
    activo: true,
  }),
}))

vi.mock('@/lib/dal/inventario/categoria', () => ({
  getCategoria: vi.fn().mockResolvedValue(null),
  listCategoriasActivas: vi.fn().mockResolvedValue([]),
}))

vi.mock('@/lib/dal/inventario/item', () => ({
  listItemsByProducto: vi.fn().mockResolvedValue([]),
}))

vi.mock('@/lib/dal/inventario/correccion-costo', () => ({
  getContextoCorreccionProducto: vi.fn().mockResolvedValue(null),
}))

vi.mock('@/lib/dal/revendedoras/consignacion', () => ({
  obtenerStockPorTenencia: vi.fn().mockResolvedValue([]),
}))

vi.mock('@/components/shell/Topbar', () => ({
  Topbar: () => <div data-testid="topbar" />,
}))

const fichaViewSpy = vi.fn()
vi.mock('./_components/FichaProductoView', () => ({
  FichaProductoView: (props: Record<string, unknown>) => {
    fichaViewSpy(props)
    return <div data-testid="ficha-producto-view" />
  },
}))

describe('FichaProductoPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(verifySession).mockResolvedValue({
      user: { id: 'u-1' },
      tenantId: 't-1',
      modulosHabilitados: ['inventario'],
    } as unknown as Session)
  })

  it('habilita Restock con inventario.crear aunque no tenga ver_ingresos', async () => {
    vi.mocked(hasModuleAccess).mockImplementation(
      (_s, mod, acc) => mod === 'inventario' && acc === 'crear',
    )

    const el = await FichaProductoPage({ params: Promise.resolve({ id: 'p-1' }) })
    render(el)

    expect(fichaViewSpy).toHaveBeenCalledWith(
      expect.objectContaining({ puedeCrearIngreso: true }),
    )
  })
})
