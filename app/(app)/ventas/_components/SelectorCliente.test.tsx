import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SelectorCliente } from './SelectorCliente'

vi.mock('./ClienteQuickCreate', () => ({
  ClienteQuickCreate: ({ onCreated }: { onCreated: (c: object) => void }) => (
    <button type="button" onClick={() => onCreated({ id: 'nuevo', nombre: 'Zoe Ruiz', telefono: null })}>
      Crear cliente
    </button>
  ),
}))

const CLIENTES = [
  { id: 'c-1', nombre: 'Ana Pérez', telefono: '11 5555-1234' },
  { id: 'c-2', nombre: 'Luis Sosa', telefono: '11 4444-0000' },
]
const onChange = vi.fn()

function montar(props: Partial<React.ComponentProps<typeof SelectorCliente>> = {}) {
  render(
    <SelectorCliente id="cli" clientes={CLIENTES} idCliente="" nombre="" onChange={onChange} {...props} />,
  )
  return screen.getByRole('combobox')
}
const opciones = () => screen.getAllByRole('option').map((o) => o.textContent)

describe('SelectorCliente', () => {
  beforeEach(() => vi.clearAllMocks())

  it('busca sin acentos y por teléfono', () => {
    const input = montar()
    fireEvent.change(input, { target: { value: 'perez' } })
    expect(opciones()).toEqual(['— Mostrador —', 'Ana Pérez11 5555-1234'])
    fireEvent.change(input, { target: { value: '44440' } })
    expect(opciones()).toEqual(['— Mostrador —', 'Luis Sosa11 4444-0000'])
  })

  it('elige con el teclado', () => {
    const input = montar()
    fireEvent.change(input, { target: { value: 'luis' } })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onChange).toHaveBeenLastCalledWith('c-2', 'Luis Sosa')
    expect(input).toHaveValue('Luis Sosa')
  })

  it('escribir un nombre sin elegirlo avisa que la venta queda como Mostrador', () => {
    const input = montar()
    fireEvent.change(input, { target: { value: 'Ana' } })
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.getByText(/Todavía no elegiste un cliente de la lista/)).toBeInTheDocument()
  })

  it('modificar el nombre del cliente elegido lo quita', () => {
    const input = montar({ idCliente: 'c-1', nombre: 'Ana Pérez' })
    fireEvent.change(input, { target: { value: 'Ana P' } })
    expect(onChange).toHaveBeenCalledWith('', '')
  })

  it('el cliente recién creado queda elegido', () => {
    const input = montar()
    fireEvent.click(screen.getByRole('button', { name: '+ Nuevo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Crear cliente' }))
    expect(onChange).toHaveBeenLastCalledWith('nuevo', 'Zoe Ruiz')
    expect(input).toHaveValue('Zoe Ruiz')
  })
})
