// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { CorregirCostoForm } from './CorregirCostoForm'
import * as costosActions from '../_actions/costos'

const refreshMock = vi.fn()
const toastSuccessMock = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: refreshMock }),
}))

vi.mock('@/components/ui/Toast', () => ({
  useToast: () => ({ success: toastSuccessMock, error: vi.fn() }),
}))

vi.mock('../_actions/costos', () => ({
  leerAvisosCorreccionProductoAction: vi.fn(),
  leerAvisosCorreccionIngresoAction: vi.fn(),
  corregirCostoProductoAction: vi.fn(),
  corregirCostoIngresoAction: vi.fn(),
}))

const ID_PROD = '3f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
const ID_ING = '4f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'

describe('CorregirCostoForm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('deshabilita confirmar mientras cargan los avisos o si falla la lectura', async () => {
    let resolveFn!: (v: Awaited<ReturnType<typeof costosActions.leerAvisosCorreccionProductoAction>>) => void
    vi.mocked(costosActions.leerAvisosCorreccionProductoAction).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFn = resolve
        }),
    )

    render(
      <CorregirCostoForm
        target={{ camino: 'producto', idProducto: ID_PROD, nombreProducto: 'Remera' }}
        onCancel={vi.fn()}
      />,
    )

    const btnGuardar = screen.getByRole('button', { name: /Guardar corrección/i })
    expect(btnGuardar).toBeDisabled()

    resolveFn({ ok: false, reason: 'no-permission' })
    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: /Guardar corrección/i })).toBeDisabled()
  })

  it('camino producto: carga avisos, guarda y muestra cierre sin enlace a Control de precios', async () => {
    vi.mocked(costosActions.leerAvisosCorreccionProductoAction).mockResolvedValue({
      ok: true,
      data: {
        moneda: 'ARS',
        costoActual: 5000,
        cotizacionAplicada: null,
        usdSinOriginal: false,
        unidadesACambiar: 6,
        unidadesVendidas: 0,
        unidadesConsignacion: 2,
      },
    })
    vi.mocked(costosActions.corregirCostoProductoAction).mockResolvedValue({ ok: true })

    render(
      <CorregirCostoForm
        target={{ camino: 'producto', idProducto: ID_PROD, nombreProducto: 'Remera' }}
        onCancel={vi.fn()}
      />,
    )

    await waitFor(() => {
      expect(screen.getByText(/6 unidades sin vender cambian su costo\./)).toBeInTheDocument()
    })
    expect(screen.getByText(/2 unidades en consignación no cambian/)).toBeInTheDocument()

    const inputCosto = screen.getByLabelText(/Costo nuevo \(ARS\)/i)
    fireEvent.change(inputCosto, { target: { value: '4000' } })
    fireEvent.change(screen.getByLabelText(/Motivo/i), { target: { value: 'ajuste' } })

    fireEvent.click(screen.getByRole('button', { name: /Guardar corrección/i }))

    await waitFor(() => {
      expect(costosActions.corregirCostoProductoAction).toHaveBeenCalledWith({
        idProducto: ID_PROD,
        costo: 4000,
        motivo: 'ajuste',
      })
    })
    expect(refreshMock).toHaveBeenCalled()
    expect(toastSuccessMock).toHaveBeenCalled()
    expect(screen.getByText(/El precio de venta quedó pendiente de actualización\./)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Control de precios/i })).not.toBeInTheDocument()
  })

  it('camino ingreso USD: muestra equivalente en pesos y llama a corregirCostoIngresoAction', async () => {
    vi.mocked(costosActions.leerAvisosCorreccionIngresoAction).mockResolvedValue({
      ok: true,
      data: {
        tipoIngreso: 'consignacion',
        unidadesACambiar: 9,
        unidadesVendidas: 0,
        lineasEnIngreso: 3,
        moneda: 'USD',
        costoActual: 10,
        cotizacionIngreso: 1000,
        cotizacionProducto: 1000,
        actualizaCostoProducto: false,
        usdSinOriginal: false,
      },
    })
    vi.mocked(costosActions.corregirCostoIngresoAction).mockResolvedValue({
      ok: true,
      data: {
        lineasCorregidas: 3,
        unidadesActualizadas: 9,
        unidadesVendidas: 0,
        costoProductoActualizado: false,
      },
    })
    const onCancel = vi.fn()

    render(
      <CorregirCostoForm
        target={{ camino: 'ingreso', idIngreso: ID_ING, idProducto: ID_PROD, nombreProducto: 'Aros' }}
        onCancel={onCancel}
      />,
    )

    await waitFor(() => {
      expect(screen.getByLabelText(/Costo nuevo \(USD\)/i)).toBeInTheDocument()
    })
    expect(screen.getByText(/Se corrigen las 3 líneas \(talles\)/)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/Costo nuevo \(USD\)/i), { target: { value: '8' } })
    expect(screen.getByText(/Equivalente en pesos: \$8\.000,00/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Guardar corrección/i }))

    await waitFor(() => {
      expect(costosActions.corregirCostoIngresoAction).toHaveBeenCalledWith({
        idIngreso: ID_ING,
        idProducto: ID_PROD,
        costo: 8,
        motivo: null,
      })
    })
    expect(onCancel).toHaveBeenCalled()
  })
})
