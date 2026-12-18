import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DevolverItemDialog } from './DevolverItemDialog'

const mockRefresh = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}))

const mockToast = { success: vi.fn(), error: vi.fn() }
vi.mock('@/components/ui/Toast', () => ({
  useToast: () => mockToast,
}))

const mockDevolver = vi.fn()
vi.mock('../../actions', () => ({
  devolverItemVentaAction: (...args: unknown[]) => mockDevolver(...args),
}))

describe('DevolverItemDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('muestra la casilla sin marcar por defecto y se resetea al cancelar y reabrir', () => {
    const onClose = vi.fn()
    const { rerender } = render(
      <DevolverItemDialog
        idDetalleVenta="det-1"
        idVenta="venta-1"
        cuentas={[]}
        onClose={onClose}
      />,
    )

    const checkbox = screen.getByRole('checkbox', { name: /Está fallada, dejar para revisar/i })
    expect(checkbox).not.toBeChecked()

    fireEvent.click(checkbox)
    expect(checkbox).toBeChecked()

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(onClose).toHaveBeenCalled()

    rerender(
      <DevolverItemDialog
        idDetalleVenta={null}
        idVenta="venta-1"
        cuentas={[]}
        onClose={onClose}
      />,
    )
    rerender(
      <DevolverItemDialog
        idDetalleVenta="det-2"
        idVenta="venta-1"
        cuentas={[]}
        onClose={onClose}
      />,
    )

    expect(screen.getByRole('checkbox', { name: /Está fallada, dejar para revisar/i })).not.toBeChecked()
  })

  it('envía fallada: false por defecto y avisa que la prenda volvió a estar disponible', async () => {
    mockDevolver.mockResolvedValue({
      ok: true,
      data: { reintegro: 15000, estado_item: 'disponible' },
    })

    render(
      <DevolverItemDialog
        idDetalleVenta="det-1"
        idVenta="venta-1"
        cuentas={[]}
        onClose={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Sí, devolver' }))

    await waitFor(() => {
      expect(mockDevolver).toHaveBeenCalledWith(
        expect.objectContaining({
          idDetalleVenta: 'det-1',
          idVenta: 'venta-1',
          fallada: false,
        }),
      )
    })
    await waitFor(() => {
      expect(mockToast.success).toHaveBeenCalledWith(
        expect.stringMatching(/disponible para vender/i),
      )
    })
  })

  it('envía fallada: true cuando se marca la casilla y avisa que quedó en revisión', async () => {
    mockDevolver.mockResolvedValue({
      ok: true,
      data: { reintegro: 0, estado_item: 'devuelto_cliente' },
    })

    render(
      <DevolverItemDialog
        idDetalleVenta="det-1"
        idVenta="venta-1"
        cuentas={[]}
        onClose={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('checkbox', { name: /Está fallada, dejar para revisar/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Sí, devolver' }))

    await waitFor(() => {
      expect(mockDevolver).toHaveBeenCalledWith(
        expect.objectContaining({
          idDetalleVenta: 'det-1',
          idVenta: 'venta-1',
          fallada: true,
        }),
      )
    })
    await waitFor(() => {
      expect(mockToast.success).toHaveBeenCalledWith(
        expect.stringMatching(/en revisión hasta reponerla o darla de baja/i),
      )
    })
  })
})
