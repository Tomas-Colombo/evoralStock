import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RegistrarPagoModal } from './RegistrarPagoModal'

const mockRegistrarPago = vi.fn()
const mockBuscarCargos = vi.fn()

const CARGO = {
  id_cargo: 'c-1',
  id_proveedor: '00000000-0000-4000-8000-000000000001',
  origen: 'ingreso',
  id_ingreso: 'i-1',
  numero_remito: 'R-1',
  numero_parte: null,
  fecha: '2026-03-10',
  fecha_vencimiento: null,
  moneda: 'ARS',
  total: 2000,
  dirigido: 0,
  a_cuenta: 0,
  pagado: 0,
  resta: 2000,
  vencido: false,
}

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}))
vi.mock('@/components/ui/Toast', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}))
vi.mock('../../actions', () => ({
  buscarCargosPendientesAction: (...args: unknown[]) => mockBuscarCargos(...args),
  registrarPagoProveedorAction: (...args: unknown[]) => mockRegistrarPago(...args),
}))

describe('RegistrarPagoModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockBuscarCargos.mockResolvedValue({ ok: true, data: { cargos: [], hayMas: false } })
  })

  it('doble clic en registrar pago: envía una sola operación con el mismo idOperacion', async () => {
    let resolver!: (v: { ok: true; data: { idPago: string } }) => void
    mockRegistrarPago.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolver = r
        }),
    )

    render(
      <RegistrarPagoModal
        open={true}
        onClose={vi.fn()}
        idProveedor="00000000-0000-4000-8000-000000000001"
        fechaHoyIso="2026-03-25"
        cotizacionVigente={1500}
        cuentasDestino={[]}
        resumen={[{ moneda: 'ARS', saldo: 5000, vencido: 0, sin_valorizar: 0 }]}
      />,
    )

    fireEvent.change(screen.getByLabelText('Monto entregado'), {
      target: { value: '1000' },
    })

    const submitBtn = screen.getByRole('button', { name: 'Registrar pago' })
    fireEvent.click(submitBtn)
    fireEvent.click(submitBtn)

    await waitFor(() => expect(mockRegistrarPago).toHaveBeenCalledTimes(1))
    resolver({ ok: true, data: { idPago: 'p-1' } })
  })

  it('en reintento tras error conserva el mismo idOperacion de la apertura', async () => {
    mockRegistrarPago
      .mockResolvedValueOnce({ ok: false, reason: 'fecha-invalida' })
      .mockResolvedValueOnce({ ok: true, data: { idPago: 'p-1' } })

    render(
      <RegistrarPagoModal
        open={true}
        onClose={vi.fn()}
        idProveedor="00000000-0000-4000-8000-000000000001"
        fechaHoyIso="2026-03-25"
        cotizacionVigente={1500}
        cuentasDestino={[]}
        resumen={[{ moneda: 'ARS', saldo: 5000, vencido: 0, sin_valorizar: 0 }]}
      />,
    )

    fireEvent.change(screen.getByLabelText('Monto entregado'), {
      target: { value: '1000' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar pago' }))
    await waitFor(() => expect(mockRegistrarPago).toHaveBeenCalledTimes(1))

    const retryBtn = await screen.findByRole('button', { name: 'Registrar pago' })
    fireEvent.click(retryBtn)
    await waitFor(() => expect(mockRegistrarPago).toHaveBeenCalledTimes(2))

    const op1 = mockRegistrarPago.mock.calls[0][0].idOperacion
    const op2 = mockRegistrarPago.mock.calls[1][0].idOperacion
    expect(op1).toBe(op2)
  })

  it('avisa cuando supera el saldo de la moneda', () => {
    render(
      <RegistrarPagoModal
        open={true}
        onClose={vi.fn()}
        idProveedor="00000000-0000-4000-8000-000000000001"
        fechaHoyIso="2026-03-25"
        cotizacionVigente={1500}
        cuentasDestino={[]}
        resumen={[{ moneda: 'ARS', saldo: 5000, vencido: 0, sin_valorizar: 0 }]}
      />,
    )

    fireEvent.change(screen.getByLabelText('Monto entregado'), {
      target: { value: '6000' },
    })
    expect(
      screen.getByText(
        'Estás pagando más de lo que debés. La diferencia queda como saldo a tu favor.',
      ),
    ).toBeInTheDocument()
  })

  it('avisa cuando supera solo la factura elegida sin superar el saldo total', async () => {
    mockBuscarCargos.mockResolvedValue({ ok: true, data: { cargos: [CARGO], hayMas: false } })
    render(
      <RegistrarPagoModal
        open={true}
        onClose={vi.fn()}
        idProveedor="00000000-0000-4000-8000-000000000001"
        fechaHoyIso="2026-03-25"
        cotizacionVigente={1500}
        cuentasDestino={[]}
        resumen={[{ moneda: 'ARS', saldo: 5000, vencido: 0, sin_valorizar: 0 }]}
      />,
    )

    await screen.findByRole('option', { name: /R-1/ })
    fireEvent.change(screen.getByLabelText(/aplicar a/i), {
      target: { value: 'c-1' },
    })
    fireEvent.change(screen.getByLabelText('Monto entregado'), {
      target: { value: '3000' },
    })
    expect(
      screen.getByText(
        'El pago supera lo que resta de esta factura. La diferencia baja las demás, de la más vieja a la más nueva.',
      ),
    ).toBeInTheDocument()
  })

  it('pago exacto no muestra ningún aviso de pago de más', () => {
    render(
      <RegistrarPagoModal
        open={true}
        onClose={vi.fn()}
        idProveedor="00000000-0000-4000-8000-000000000001"
        fechaHoyIso="2026-03-25"
        cotizacionVigente={1500}
        cuentasDestino={[]}
        resumen={[{ moneda: 'ARS', saldo: 5000, vencido: 0, sin_valorizar: 0 }]}
      />,
    )

    fireEvent.change(screen.getByLabelText('Monto entregado'), {
      target: { value: '5000' },
    })
    expect(
      screen.queryByText(/estás pagando más de lo que debés/i),
    ).toBeNull()
    expect(
      screen.queryByText(/el pago supera lo que resta de esta factura/i),
    ).toBeNull()
  })

  it('si quedaron facturas afuera deja buscar por remito y no pierde la elegida', async () => {
    mockBuscarCargos.mockResolvedValue({ ok: true, data: { cargos: [CARGO], hayMas: true } })
    mockRegistrarPago.mockResolvedValue({ ok: true, data: { idPago: 'p-1' } })

    render(
      <RegistrarPagoModal
        open={true}
        onClose={vi.fn()}
        idProveedor="00000000-0000-4000-8000-000000000001"
        fechaHoyIso="2026-03-25"
        cotizacionVigente={1500}
        cuentasDestino={[]}
        resumen={[{ moneda: 'ARS', saldo: 5000, vencido: 0, sin_valorizar: 0 }]}
      />,
    )

    await screen.findByRole('option', { name: /R-1/ })
    fireEvent.change(screen.getByLabelText(/aplicar a/i), { target: { value: 'c-1' } })

    mockBuscarCargos.mockResolvedValue({ ok: true, data: { cargos: [], hayMas: false } })
    fireEvent.change(screen.getByLabelText('Buscar factura por remito'), {
      target: { value: 'R-99' },
    })
    await waitFor(() =>
      expect(mockBuscarCargos).toHaveBeenLastCalledWith(
        expect.objectContaining({ moneda: 'ARS', remito: 'R-99' }),
      ),
    )

    fireEvent.change(screen.getByLabelText('Monto entregado'), { target: { value: '1000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar pago' }))
    await waitFor(() =>
      expect(mockRegistrarPago).toHaveBeenCalledWith(expect.objectContaining({ idCargo: 'c-1' })),
    )
  })
})
