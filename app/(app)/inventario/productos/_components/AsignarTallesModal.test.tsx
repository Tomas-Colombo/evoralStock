import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AsignarTallesModal } from './AsignarTallesModal'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}))

vi.mock('@/components/ui/Toast', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}))

const mockAsignarTallesProductoAction = vi.fn()

vi.mock('../../_actions/productos', () => ({
  asignarTallesProductoAction: (input: unknown) => mockAsignarTallesProductoAction(input),
}))

describe('AsignarTallesModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('con un talle pendiente bloquea "Asignar talles" y no llama a la action; al reabrir arranca limpio', () => {
    const { rerender } = render(
      <AsignarTallesModal
        open={true}
        idProducto="prod-1"
        disponiblesSinTalle={5}
        tallesCategoria={['S', 'M']}
        onClose={vi.fn()}
      />,
    )

    // Primero cargamos un talle válido para que la distribución no esté vacía
    fireEvent.change(screen.getByLabelText('Talle'), { target: { value: 'S' } })
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }))

    const btnGuardar = screen.getByRole('button', { name: 'Asignar talles' })
    expect(btnGuardar).toBeEnabled()

    // Ahora dejamos otro talle sin agregar
    fireEvent.change(screen.getByLabelText('Talle'), { target: { value: 'M' } })
    expect(btnGuardar).toBeDisabled()
    fireEvent.click(btnGuardar)
    expect(mockAsignarTallesProductoAction).not.toHaveBeenCalled()

    // Cerrar y reabrir: arranca limpio
    rerender(
      <AsignarTallesModal
        open={false}
        idProducto="prod-1"
        disponiblesSinTalle={5}
        tallesCategoria={['S', 'M']}
        onClose={vi.fn()}
      />,
    )
    rerender(
      <AsignarTallesModal
        open={true}
        idProducto="prod-1"
        disponiblesSinTalle={5}
        tallesCategoria={['S', 'M']}
        onClose={vi.fn()}
      />,
    )

    expect(screen.queryByRole('status')).toBeNull()
  })
})
