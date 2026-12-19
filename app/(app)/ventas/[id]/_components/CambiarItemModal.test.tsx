import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CambiarItemModal } from './CambiarItemModal'
import type { VentaConDetalle } from '@/lib/types/ventas'

const mockRefresh = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}))

const mockToast = { success: vi.fn(), error: vi.fn() }
vi.mock('@/components/ui/Toast', () => ({
  useToast: () => mockToast,
}))

const mockCambiar = vi.fn()
vi.mock('../../actions', () => ({
  cambiarItemVentaAction: (...args: unknown[]) => mockCambiar(...args),
}))

const LINEA_MOCK = {
  id_detalle_venta: 'det-orig-1',
  precio_venta: 10000,
  producto: { id_producto: 'prod-1', nombre: 'Remera', sku: 'REM-1' },
  item: { qr_code: 'QR-ORIG' },
} as unknown as VentaConDetalle['lineas'][number]

describe('CambiarItemModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    global.fetch = vi.fn().mockResolvedValue({
      json: async () => ({
        ok: true,
        item: {
          id_item: 'item-nuevo-1',
          producto_nombre: 'Buzo',
          qr_code: 'QR-NUEVO',
          precio_final: 10000,
        },
      }),
    }) as unknown as typeof fetch
  })

  it('en canal local muestra la casilla sin marcar y la resetea al cancelar y reabrir', () => {
    const onClose = vi.fn()
    const { rerender } = render(
      <CambiarItemModal
        linea={LINEA_MOCK}
        idVenta="venta-1"
        canal="local"
        idRevendedora={null}
        cuentas={[]}
        onClose={onClose}
      />,
    )

    const checkbox = screen.getByRole('checkbox', { name: /La prenda que vuelve está fallada, dejar para revisar/i })
    expect(checkbox).not.toBeChecked()

    fireEvent.click(checkbox)
    expect(checkbox).toBeChecked()

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(onClose).toHaveBeenCalled()

    rerender(
      <CambiarItemModal
        linea={null}
        idVenta="venta-1"
        canal="local"
        idRevendedora={null}
        cuentas={[]}
        onClose={onClose}
      />,
    )
    rerender(
      <CambiarItemModal
        linea={LINEA_MOCK}
        idVenta="venta-1"
        canal="local"
        idRevendedora={null}
        cuentas={[]}
        onClose={onClose}
      />,
    )

    expect(screen.getByRole('checkbox', { name: /La prenda que vuelve está fallada, dejar para revisar/i })).not.toBeChecked()
  })

  it('en canal revendedora no muestra la casilla de fallada y avisa si se reabrió consignación', async () => {
    mockCambiar.mockResolvedValue({
      ok: true,
      data: {
        id_cambio: 'cambio-1',
        diferencia: 0,
        id_detalle_nuevo: 'det-new-1',
        consignaciones_reabiertas: 1,
      },
    })

    render(
      <CambiarItemModal
        linea={LINEA_MOCK}
        idVenta="venta-1"
        canal="revendedora"
        idRevendedora="rev-1"
        cuentas={[]}
        onClose={vi.fn()}
      />,
    )

    expect(screen.queryByRole('checkbox', { name: /Está fallada/i })).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/Código o QR del nuevo producto/i), {
      target: { value: 'QR-NUEVO' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }))

    await waitFor(() => {
      expect(screen.getByText('Buzo')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cambio' }))

    await waitFor(() => {
      expect(mockCambiar).toHaveBeenCalledWith(
        expect.objectContaining({
          idDetalleOriginal: 'det-orig-1',
          idItemEntregado: 'item-nuevo-1',
          fallada: false,
        }),
      )
    })
    await waitFor(() => {
      expect(mockToast.success).toHaveBeenCalledWith(
        expect.stringMatching(/en poder de la revendedora.*reabrió la consignación/i),
      )
    })
  })

  it('en canal local con fallada marcada envía fallada: true y avisa que quedó en revisión', async () => {
    mockCambiar.mockResolvedValue({
      ok: true,
      data: {
        id_cambio: 'cambio-1',
        diferencia: 0,
        id_detalle_nuevo: 'det-new-1',
        consignaciones_reabiertas: 0,
      },
    })

    render(
      <CambiarItemModal
        linea={LINEA_MOCK}
        idVenta="venta-1"
        canal="local"
        idRevendedora={null}
        cuentas={[]}
        onClose={vi.fn()}
      />,
    )

    fireEvent.change(screen.getByLabelText(/Código o QR del nuevo producto/i), {
      target: { value: 'QR-NUEVO' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }))

    await waitFor(() => {
      expect(screen.getByText('Buzo')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('checkbox', { name: /La prenda que vuelve está fallada, dejar para revisar/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cambio' }))

    await waitFor(() => {
      expect(mockCambiar).toHaveBeenCalledWith(
        expect.objectContaining({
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
