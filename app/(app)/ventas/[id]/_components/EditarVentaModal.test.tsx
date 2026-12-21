import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { VentaConDetalle } from '@/lib/types/ventas'
import { corregirVentaAction } from '../../actions'
import { EditarVentaModal } from './EditarVentaModal'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
const toast = { success: vi.fn(), error: vi.fn() }
vi.mock('@/components/ui/Toast', () => ({ useToast: () => toast }))
vi.mock('../../actions', () => ({ corregirVentaAction: vi.fn() }))
vi.mock('../../_components/ClienteQuickCreate', () => ({ ClienteQuickCreate: () => null }))

const ANA = { id_cliente: 'c-1', nombre: 'Ana', nombre_completo: 'Ana Pérez', telefono: null }
const CLIENTES = [
  { id: 'c-1', nombre: 'Ana Pérez', telefono: null },
  { id: 'c-2', nombre: 'Luis Sosa', telefono: null },
]

function montar(venta: Record<string, unknown> = {}, tieneCuotas = false) {
  const onClose = vi.fn()
  render(
    <EditarVentaModal
      venta={
        {
          id_venta: 'v-1', id_cliente: null, cliente: null, observaciones: null, comprobantes: [], ...venta,
        } as unknown as VentaConDetalle
      }
      clientes={CLIENTES}
      tieneCuotas={tieneCuotas}
      onClose={onClose}
    />,
  )
  return { onClose }
}

function elegirLuis() {
  const input = screen.getByRole('combobox')
  fireEvent.change(input, { target: { value: 'luis' } })
  fireEvent.mouseDown(screen.getByRole('option', { name: 'Luis Sosa' }))
}
const guardar = () => screen.getByRole('button', { name: 'Guardar' })

describe('EditarVentaModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(corregirVentaAction).mockResolvedValue({ ok: true })
  })

  it('agrega el cliente que faltaba y la nota', async () => {
    const { onClose } = montar()
    elegirLuis()
    fireEvent.change(screen.getByLabelText('Nota'), { target: { value: ' Pasa el lunes ' } })
    fireEvent.click(guardar())

    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(corregirVentaAction).toHaveBeenCalledWith({
      idVenta: 'v-1', idCliente: 'c-2', observaciones: 'Pasa el lunes',
    })
    expect(refresh).toHaveBeenCalled()
  })

  it('editar solo la nota no borra el cliente', async () => {
    montar({ id_cliente: 'c-1', cliente: ANA, observaciones: 'vieja' })
    fireEvent.change(screen.getByLabelText('Nota'), { target: { value: '' } })
    fireEvent.click(guardar())
    await waitFor(() =>
      expect(corregirVentaAction).toHaveBeenCalledWith({
        idVenta: 'v-1', idCliente: 'c-1', observaciones: null,
      }),
    )
  })

  it('con cuotas no se puede dejar sin cliente, y avisa si cambia quién las debe', () => {
    montar({ id_cliente: 'c-1', cliente: ANA }, true)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '' } })
    expect(screen.getByText('La venta tiene cuotas: elegí quién las debe.')).toBeInTheDocument()
    expect(guardar()).toBeDisabled()

    elegirLuis()
    expect(screen.getByText(/pasan a nombre del cliente nuevo/)).toBeInTheDocument()
    expect(guardar()).toBeEnabled()
  })

  it('con comprobante emitido el cliente queda fijo y la nota no', () => {
    montar({ id_cliente: 'c-1', cliente: ANA, comprobantes: [{ id_comprobante: 'x' }] })
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(screen.getByText('Ana Pérez')).toBeInTheDocument()
    expect(screen.getByLabelText('Nota')).toBeEnabled()
  })

  it('si el servidor la rechaza muestra el motivo y no cierra', async () => {
    vi.mocked(corregirVentaAction).mockResolvedValue({ ok: false, reason: 'no-permission' })
    const { onClose } = montar()
    fireEvent.click(guardar())
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
  })
})
