import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ClienteQuickCreate } from './ClienteQuickCreate'
import { crearClienteAction } from '@/lib/clientes/actions'

const toastSuccessMock = vi.fn()

vi.mock('@/components/ui/Toast', () => ({
  useToast: () => ({
    success: toastSuccessMock,
    error: vi.fn(),
  }),
}))

vi.mock('@/lib/clientes/actions', () => ({
  crearClienteAction: vi.fn(),
}))

describe('ClienteQuickCreate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('muestra y entrega el nombre normalizado, no el tipeado', async () => {
    vi.mocked(crearClienteAction).mockResolvedValue({
      ok: true,
      data: { id: 'cli-99', nombre: 'María José', apellido: 'Pérez-Gil' },
    })
    const onCreated = vi.fn()

    render(<ClienteQuickCreate onCreated={onCreated} />)

    fireEvent.change(screen.getByLabelText(/Nombre/i), { target: { value: '  MARÍA  josé ' } })
    fireEvent.change(screen.getByLabelText(/Apellido/i), { target: { value: 'pérez-gil' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear y seleccionar' }))

    await waitFor(() => {
      expect(onCreated).toHaveBeenCalledWith({
        id: 'cli-99',
        nombre: 'María José Pérez-Gil',
        telefono: null,
      })
    })
    expect(toastSuccessMock).toHaveBeenCalledWith('Cliente creado', 'María José Pérez-Gil')
  })
})
