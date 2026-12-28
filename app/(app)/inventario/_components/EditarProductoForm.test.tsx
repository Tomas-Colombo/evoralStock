import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CategoriaRow } from '@/lib/types/inventario'
import { updateProductoAction } from '@/app/(app)/inventario/_actions/productos'
import { corregirCostoProductoAction, leerAvisosCorreccionProductoAction } from '../_actions/costos'
import { EditarProductoForm } from './EditarProductoForm'

const router = { refresh: vi.fn(), push: vi.fn(), back: vi.fn() }
vi.mock('next/navigation', () => ({ useRouter: () => router }))

const toast = { success: vi.fn(), error: vi.fn() }
vi.mock('@/components/ui/Toast', () => ({ useToast: () => toast }))

vi.mock('@/app/(app)/inventario/_actions/productos', () => ({ updateProductoAction: vi.fn() }))
vi.mock('../_actions/costos', () => ({
  leerAvisosCorreccionProductoAction: vi.fn(),
  leerAvisosCorreccionIngresoAction: vi.fn(),
  corregirCostoProductoAction: vi.fn(),
  corregirCostoIngresoAction: vi.fn(),
}))

const PRODUCTO = {
  id_producto: '3f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
  nombre: 'Remera',
  id_categoria: 'cat-1',
  stock_minimo: 2,
  descripcion: null,
  peso_gramos: null,
}
const CATEGORIAS = [{ id_categoria: 'cat-1', nombre: 'Remeras', lleva_peso: false }] as CategoriaRow[]

function mockCosto(costoActual: number | null) {
  vi.mocked(leerAvisosCorreccionProductoAction).mockResolvedValue({
    ok: true,
    data: {
      moneda: 'ARS',
      costoActual,
      cotizacionAplicada: null,
      usdSinOriginal: false,
      unidadesACambiar: 6,
      unidadesVendidas: 0,
      unidadesConsignacion: 0,
    },
  })
}

function montar(puedeCorregirCosto = true) {
  const onSuccess = vi.fn()
  render(
    <EditarProductoForm
      producto={PRODUCTO}
      categorias={CATEGORIAS}
      puedeCorregirCosto={puedeCorregirCosto}
      onSuccess={onSuccess}
    />,
  )
  return { onSuccess }
}

const guardar = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))

describe('EditarProductoForm: costo dentro de Editar', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockCosto(5000)
    vi.mocked(updateProductoAction).mockResolvedValue({ ok: true })
    vi.mocked(corregirCostoProductoAction).mockResolvedValue({ ok: true })
  })

  it('sin permiso no consulta el costo ni muestra el campo', () => {
    montar(false)
    expect(leerAvisosCorreccionProductoAction).not.toHaveBeenCalled()
    expect(screen.queryByLabelText(/^Costo/)).not.toBeInTheDocument()
  })

  it('un producto que todavía no tiene costo no muestra el campo', async () => {
    mockCosto(null)
    montar()
    await waitFor(() => expect(screen.queryByLabelText(/^Costo/)).not.toBeInTheDocument())
  })

  it('sin tocar el costo guarda solo los datos, y no pide motivo', async () => {
    const { onSuccess } = montar()
    await screen.findByLabelText(/Costo \(ARS\)/)
    expect(screen.queryByLabelText(/Motivo/)).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/Nombre/), { target: { value: 'Remera lisa' } })
    guardar()

    await waitFor(() => expect(onSuccess).toHaveBeenCalled())
    expect(updateProductoAction).toHaveBeenCalledWith(
      PRODUCTO.id_producto,
      expect.objectContaining({ nombre: 'Remera lisa' }),
    )
    expect(corregirCostoProductoAction).not.toHaveBeenCalled()
  })

  it('al cambiar el costo avisa las consecuencias, guarda las dos cosas y muestra cierre sin enlace a Control', async () => {
    const { onSuccess } = montar()
    fireEvent.change(await screen.findByLabelText(/Costo \(ARS\)/), { target: { value: '4000' } })
    expect(screen.getByText(/6 unidades sin vender cambian su costo\./)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: 'mal cargado' } })
    guardar()

    expect(
      await screen.findByText(/El precio de venta quedó pendiente de actualización\./),
    ).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Control de precios/i })).not.toBeInTheDocument()
    expect(updateProductoAction).toHaveBeenCalledTimes(1)
    expect(corregirCostoProductoAction).toHaveBeenCalledWith({
      idProducto: PRODUCTO.id_producto,
      costo: 4000,
      motivo: 'mal cargado',
    })
    // El formulario no se cierra solo: falta avisar que el precio quedó pendiente.
    expect(onSuccess).not.toHaveBeenCalled()
  })

  it.each(['', '0'])('con el costo en "%s" no guarda nada', async (valor) => {
    montar()
    fireEvent.change(await screen.findByLabelText(/Costo \(ARS\)/), { target: { value: valor } })
    guardar()

    expect(await screen.findByText('Ingresá un costo mayor a cero')).toBeInTheDocument()
    expect(updateProductoAction).not.toHaveBeenCalled()
    expect(corregirCostoProductoAction).not.toHaveBeenCalled()
  })

  it('si fallan los datos no toca el costo', async () => {
    vi.mocked(updateProductoAction).mockResolvedValue({ ok: false, reason: 'no-permission' })
    montar()
    fireEvent.change(await screen.findByLabelText(/Costo \(ARS\)/), { target: { value: '4000' } })
    guardar()

    await screen.findByRole('alert')
    expect(corregirCostoProductoAction).not.toHaveBeenCalled()
  })

  it('si falla solo el costo dice que los demás datos sí se guardaron y no cierra', async () => {
    vi.mocked(corregirCostoProductoAction).mockResolvedValue({ ok: false, reason: 'no-permission' })
    const { onSuccess } = montar()
    fireEvent.change(await screen.findByLabelText(/Costo \(ARS\)/), { target: { value: '4000' } })
    guardar()

    expect(
      await screen.findByText(/Los demás datos se guardaron, pero el costo no\./),
    ).toBeInTheDocument()
    expect(onSuccess).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
  })
})
