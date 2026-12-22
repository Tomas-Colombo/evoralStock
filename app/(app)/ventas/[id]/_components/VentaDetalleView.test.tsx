import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { VentaDetalleView } from './VentaDetalleView'
import type { VentaConDetalle } from '@/lib/types/ventas'

const mockRefresh = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}))

const mockToast = { success: vi.fn(), error: vi.fn() }
vi.mock('@/components/ui/Toast', () => ({
  useToast: () => mockToast,
}))

const mockAnular = vi.fn()
vi.mock('../../actions', () => ({
  anularVentaAction: (...args: unknown[]) => mockAnular(...args),
  devolverItemVentaAction: vi.fn(),
  cambiarItemVentaAction: vi.fn(),
  emitirComprobanteAction: vi.fn(),
}))

function crearVenta(
  canal: 'local' | 'revendedora',
  revendedora: { id_revendedora: string; nombre: string; apellido: string } | null = canal === 'revendedora'
    ? { id_revendedora: 'rev-1', nombre: 'Ana', apellido: 'Pérez' }
    : null,
): VentaConDetalle {
  return {
    id_venta: 'venta-1',
    numero: 125,
    fecha: '2026-12-18T12:00:00Z',
    estado_venta: 'registrada',
    canal,
    id_revendedora: canal === 'revendedora' ? 'rev-1' : null,
    revendedora,
    forma_pago: 'efectivo',
    total: 10000,
    cliente: null,
    contacto_nombre: null,
    contacto_telefono: null,
    motivo_anulacion: null,
    observaciones: null,
    comprobantes: [],
    pagos: [],
    lineas: [
      {
        id_detalle_venta: 'det-1',
        precio_venta: 10000,
        producto: { id_producto: 'p1', nombre: 'Campera', sku: 'CAM-1' },
        item: { qr_code: 'QR/001' },
        devolucion: [{ id_devolucion: 'dev-1' }],
        cambio: null,
      },
    ],
  } as unknown as VentaConDetalle
}

const TIENDA = { nombre: 'Tienda', logoUrl: null, anchoTicketMm: 80 } as const

describe('VentaDetalleView', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('enlaza el QR a la ficha solo si puedeVerInventario es true', () => {
    const { rerender } = render(
      <VentaDetalleView tienda={TIENDA} venta={crearVenta('local')} cuotas={[]} cuentas={[]} puedeVerInventario={false} />,
    )
    expect(screen.queryByRole('link', { name: 'QR/001' })).not.toBeInTheDocument()
    expect(screen.getByText('QR/001')).toBeInTheDocument()

    rerender(
      <VentaDetalleView tienda={TIENDA} venta={crearVenta('local')} cuotas={[]} cuentas={[]} puedeVerInventario={true} />,
    )
    const link = screen.getByRole('link', { name: 'QR/001' })
    expect(link).toHaveAttribute('href', '/inventario/ficha/QR%2F001')
  })

  it('en canal revendedora muestra el texto de anulación correcto y avisa si se reabrió consignación', async () => {
    mockAnular.mockResolvedValue({
      ok: true,
      data: { total_reintegrado: 0, consignaciones_reabiertas: 1 },
    })

    render(
      <VentaDetalleView tienda={TIENDA} venta={crearVenta('revendedora')} cuotas={[]} cuentas={[]} />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Anular venta' }))
    expect(
      screen.getByText(/en poder del revendedor; las ya devueltas o cambiadas no se tocan/i),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Sí, anular' }))

    await waitFor(() => {
      expect(mockToast.success).toHaveBeenCalledWith(
        expect.stringMatching(/en poder del revendedor.*reabrió la consignación/i),
      )
    })
  })

  it('muestra Revendedor con link si puedeVerRevendedores es true y texto plano si es false', () => {
    const ventaRev = crearVenta('revendedora')
    const { rerender } = render(
      <VentaDetalleView
        tienda={TIENDA}
        venta={ventaRev}
        cuotas={[]}
        cuentas={[]}
        puedeVerRevendedores={true}
      />,
    )

    expect(screen.getByText('Revendedor')).toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'Ana Pérez' })
    expect(link).toHaveAttribute('href', '/revendedores/rev-1')

    rerender(
      <VentaDetalleView
        tienda={TIENDA}
        venta={ventaRev}
        cuotas={[]}
        cuentas={[]}
        puedeVerRevendedores={false}
      />,
    )

    expect(screen.queryByRole('link', { name: 'Ana Pérez' })).not.toBeInTheDocument()
    expect(screen.getByText('Ana Pérez')).toBeInTheDocument()
  })

  it('muestra "Sin acceso al nombre" si canal es revendedora pero revendedora es null', () => {
    render(
      <VentaDetalleView
        tienda={TIENDA}
        venta={crearVenta('revendedora', null)}
        cuotas={[]}
        cuentas={[]}
        puedeVerRevendedores={true}
      />,
    )

    expect(screen.getByText('Revendedor')).toBeInTheDocument()
    expect(screen.getByText('Sin acceso al nombre')).toBeInTheDocument()
  })

  it('no muestra el campo Revendedor en ventas del canal local', () => {
    render(
      <VentaDetalleView
        tienda={TIENDA}
        venta={crearVenta('local')}
        cuotas={[]}
        cuentas={[]}
        puedeVerRevendedores={true}
      />,
    )

    expect(screen.queryByText('Revendedor')).not.toBeInTheDocument()
  })
})
