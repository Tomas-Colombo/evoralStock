import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import ClientesPage from './page'
import * as sessionModule from '@/lib/dal/session'
import * as clienteDal from '@/lib/dal/clientes/cliente'
import type { ClienteRow } from '@/lib/types/clientes'

const { clientesTableSpy } = vi.hoisted(() => ({
  clientesTableSpy: vi.fn(),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/clientes',
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock('@/lib/dal/session', () => ({
  verifySession: vi.fn(),
}))

vi.mock('@/lib/dal/clientes/cliente', () => ({
  listClientesPaginado: vi.fn(),
}))

vi.mock('@/components/shell/Topbar', () => ({
  Topbar: ({ title }: { title: string }) => <header><h1>{title}</h1></header>,
}))

vi.mock('./_components/NuevoClienteModalButton', () => ({
  NuevoClienteModalButton: () => <button type="button">Nuevo cliente</button>,
}))

vi.mock('./_components/ClientesTable', () => ({
  ClientesTable: (props: Record<string, unknown>) => {
    clientesTableSpy(props)
    return <div data-testid="clientes-table" />
  },
}))

function clienteRow(override: Partial<ClienteRow> = {}): ClienteRow {
  return {
    id_cliente: 'cli-1',
    id_tenant: 't-1',
    nombre: 'Ana',
    apellido: 'Pérez',
    nombre_completo: 'Ana Pérez',
    telefono: null,
    email: null,
    notas: null,
    activo: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...override,
  }
}

describe('ClientesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(sessionModule.verifySession).mockResolvedValue({
      tenantId: 'tenant-1',
      user: { id: 'user-1' },
    } as never)
    vi.mocked(clienteDal.listClientesPaginado).mockResolvedValue({ rows: [], total: 0 })
  })

  it('por defecto pide estado "activos" y con valor inválido vuelve a "activos"', async () => {
    await ClientesPage({ searchParams: Promise.resolve({}) })
    expect(clienteDal.listClientesPaginado).toHaveBeenLastCalledWith(
      expect.objectContaining({ estado: 'activos', page: 1 }),
    )

    await ClientesPage({ searchParams: Promise.resolve({ estado: 'cualquiera' }) })
    expect(clienteDal.listClientesPaginado).toHaveBeenLastCalledWith(
      expect.objectContaining({ estado: 'activos' }),
    )
  })

  it('pasa "baja" y "todos" al DAL junto con búsqueda y orden', async () => {
    await ClientesPage({
      searchParams: Promise.resolve({ estado: 'baja', q: 'Pérez', orden: 'nombre_asc' }),
    })
    expect(clienteDal.listClientesPaginado).toHaveBeenLastCalledWith(
      expect.objectContaining({
        estado: 'baja',
        search: 'Pérez',
        orden: 'nombre_asc',
      }),
    )

    await ClientesPage({
      searchParams: Promise.resolve({ estado: 'todos', q: 'Ana', orden: 'apellido_desc' }),
    })
    expect(clienteDal.listClientesPaginado).toHaveBeenLastCalledWith(
      expect.objectContaining({
        estado: 'todos',
        search: 'Ana',
        orden: 'apellido_desc',
      }),
    )
  })

  it('si la página queda fuera de rango, reconsulta y muestra la última página existente', async () => {
    const ultimo = clienteRow({ id_cliente: 'cli-25', nombre: 'Zoe' })
    vi.mocked(clienteDal.listClientesPaginado)
      .mockResolvedValueOnce({ rows: [], total: 25 })
      .mockResolvedValueOnce({ rows: [ultimo], total: 25 })

    const jsx = await ClientesPage({
      searchParams: Promise.resolve({ page: '2', estado: 'activos' }),
    })
    render(jsx)

    expect(screen.getByTestId('clientes-table')).toBeInTheDocument()
    expect(clienteDal.listClientesPaginado).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ page: 2, estado: 'activos' }),
    )
    expect(clienteDal.listClientesPaginado).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ page: 1, estado: 'activos' }),
    )
    expect(clientesTableSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        page: 1,
        total: 25,
        rows: [ultimo],
      }),
    )
  })
})
