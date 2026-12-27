import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ClientesTable } from './ClientesTable'
import type { ClienteRow } from '@/lib/types/clientes'

const pushMock = vi.fn()
const refreshMock = vi.fn()
const toastSuccessMock = vi.fn()
const toastErrorMock = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: pushMock,
    refresh: refreshMock,
  }),
}))

vi.mock('@/components/ui/Toast', () => ({
  useToast: () => ({
    success: toastSuccessMock,
    error: toastErrorMock,
  }),
}))

const toggleClienteActivoActionMock = vi.fn()
vi.mock('../actions', () => ({
  toggleClienteActivoAction: (...args: unknown[]) => toggleClienteActivoActionMock(...args),
}))

vi.mock('./EditarClienteModal', () => ({
  EditarClienteModal: () => null,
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

describe('ClientesTable', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    toggleClienteActivoActionMock.mockResolvedValue({ ok: true })
    window.history.replaceState(null, '', '/clientes')
  })

  it('"Dar de baja" pide confirmación y no llama a la action si se cancela', async () => {
    render(
      <ClientesTable
        rows={[clienteRow({ id_cliente: 'cli-1', activo: true })]}
        initialSearch=""
        orden="apellido_asc"
        estado="activos"
        page={1}
        pageSize={25}
        total={1}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Dar de baja' }))
    expect(screen.getByText('¿Dar de baja el cliente?')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => {
      expect(screen.queryByText('¿Dar de baja el cliente?')).not.toBeInTheDocument()
    })
    expect(toggleClienteActivoActionMock).not.toHaveBeenCalled()
  })

  it('confirmar "Dar de baja" llama a la action con activo=false y muestra toast', async () => {
    render(
      <ClientesTable
        rows={[clienteRow({ id_cliente: 'cli-1', activo: true })]}
        initialSearch=""
        orden="apellido_asc"
        estado="activos"
        page={1}
        pageSize={25}
        total={1}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Dar de baja' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sí, dar de baja' }))

    await waitFor(() => {
      expect(toggleClienteActivoActionMock).toHaveBeenCalledWith({
        id: 'cli-1',
        activo: false,
      })
    })
    expect(toastSuccessMock).toHaveBeenCalledWith('Cliente dado de baja')
  })

  it('"Reactivar" llama a la action con activo=true y muestra badge "De baja"', async () => {
    render(
      <ClientesTable
        rows={[clienteRow({ id_cliente: 'cli-2', activo: false })]}
        initialSearch=""
        orden="apellido_asc"
        estado="baja"
        page={1}
        pageSize={25}
        total={1}
      />,
    )

    expect(screen.getByText('De baja', { selector: 'span' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Reactivar' }))

    await waitFor(() => {
      expect(toggleClienteActivoActionMock).toHaveBeenCalledWith({
        id: 'cli-2',
        activo: true,
      })
    })
    expect(toastSuccessMock).toHaveBeenCalledWith('Cliente reactivado')
  })
})
