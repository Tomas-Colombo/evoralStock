import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ProductoBuscadorField } from './ProductoBuscadorField'
import { mensajeDeError } from '@/lib/errores/mensajes'

vi.mock('@/components/inventario/QrScanner', () => ({
  QrScanner: ({ onDetected }: { onDetected: (code: string) => void }) => (
    <button type="button" onClick={() => onDetected('QR-CAM-001')}>
      Simular lectura
    </button>
  ),
}))

const PRODUCTOS = [
  { id: 'prod-1', nombre: 'Remera Algodón', sku: 'REM-001' },
  { id: 'prod-2', nombre: 'Jean Clásico', sku: 'JEA-002' },
]

describe('ProductoBuscadorField', () => {
  it('muestra el texto inicial del producto ya vinculado', () => {
    render(
      <ProductoBuscadorField
        id="busc-1"
        label="Producto existente"
        productos={PRODUCTOS}
        idProducto="prod-2"
        onElegir={vi.fn()}
        resolverCodigo={vi.fn()}
        slugNoDisponible="producto-no-disponible-ingreso"
      />,
    )

    expect(screen.getByRole('combobox', { name: 'Producto existente' })).toHaveValue('Jean Clásico')
  })

  it('permite elegir un producto por nombre', () => {
    const onElegir = vi.fn()
    render(
      <ProductoBuscadorField
        id="busc-1"
        label="Producto existente"
        productos={PRODUCTOS}
        idProducto=""
        onElegir={onElegir}
        resolverCodigo={vi.fn()}
        slugNoDisponible="producto-no-disponible-ingreso"
      />,
    )

    const input = screen.getByRole('combobox', { name: 'Producto existente' })
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: 'Remera' } })
    fireEvent.mouseDown(screen.getByRole('option', { name: /Remera Algodón/ }))

    expect(onElegir).toHaveBeenLastCalledWith('prod-1')
    expect(input).toHaveValue('Remera Algodón')
  })

  it('resuelve código por cámara, muestra error si no existe o si está inactivo', async () => {
    const onElegir = vi.fn()
    const resolverCodigo = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, data: { idProducto: 'prod-1' } })
      .mockResolvedValueOnce({ ok: false, reason: 'item-not-found' })
      .mockResolvedValueOnce({ ok: true, data: { idProducto: 'prod-inactivo' } })

    render(
      <ProductoBuscadorField
        id="busc-1"
        label="Producto existente"
        productos={PRODUCTOS}
        idProducto=""
        onElegir={onElegir}
        resolverCodigo={resolverCodigo}
        slugNoDisponible="producto-no-disponible-ingreso"
      />,
    )

    // Éxito
    fireEvent.click(screen.getByRole('button', { name: 'Escanear código con cámara' }))
    fireEvent.click(screen.getByRole('button', { name: 'Simular lectura' }))
    await waitFor(() => {
      expect(onElegir).toHaveBeenLastCalledWith('prod-1')
      expect(screen.getByRole('combobox', { name: 'Producto existente' })).toHaveValue('Remera Algodón')
    })

    // Código inexistente
    fireEvent.click(screen.getByRole('button', { name: 'Escanear código con cámara' }))
    fireEvent.click(screen.getByRole('button', { name: 'Simular lectura' }))
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(mensajeDeError('item-not-found'))
    })

    // Producto inactivo (fuera de la lista)
    fireEvent.click(screen.getByRole('button', { name: 'Escanear código con cámara' }))
    fireEvent.click(screen.getByRole('button', { name: 'Simular lectura' }))
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        mensajeDeError('producto-no-disponible-ingreso'),
      )
    })
  })

  it('descarta respuesta tardía si el campo se desmonta antes de resolver', async () => {
    let resolver!: (v: { ok: true; data: { idProducto: string } }) => void
    const promesa = new Promise<{ ok: true; data: { idProducto: string } }>((r) => {
      resolver = r
    })
    const onElegir = vi.fn()
    const resolverCodigo = vi.fn().mockReturnValueOnce(promesa)

    const { unmount } = render(
      <ProductoBuscadorField
        id="busc-1"
        label="Producto existente"
        productos={PRODUCTOS}
        idProducto=""
        onElegir={onElegir}
        resolverCodigo={resolverCodigo}
        slugNoDisponible="producto-no-disponible-ingreso"
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Escanear código con cámara' }))
    fireEvent.click(screen.getByRole('button', { name: 'Simular lectura' }))
    expect(onElegir).toHaveBeenCalledWith('')
    onElegir.mockClear()

    unmount()

    await act(async () => {
      resolver({ ok: true, data: { idProducto: 'prod-1' } })
      await promesa
    })

    expect(onElegir).not.toHaveBeenCalled()
  })
})
