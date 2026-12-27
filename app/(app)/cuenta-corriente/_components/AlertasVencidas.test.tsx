import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { AlertaProveedorVencido } from '@/lib/types/cuenta-corriente'
import { AlertasVencidas } from './AlertasVencidas'

const importadora: AlertaProveedorVencido = {
  id_proveedor: 'p1',
  nombre: 'Importadora del Plata',
  moneda: 'USD',
  vencimientos: 1,
  monto_vencido: 100,
  dias_vencido: 16,
}
const textil: AlertaProveedorVencido = {
  id_proveedor: 'p2',
  nombre: 'Textil San Martín',
  moneda: 'ARS',
  vencimientos: 2,
  monto_vencido: 120000,
  dias_vencido: 1,
}

describe('AlertasVencidas', () => {
  it('sin deuda vencida no muestra nada', () => {
    const { container } = render(<AlertasVencidas alertas={[]} total={0} from="/cuenta-corriente" />)
    expect(container).toBeEmptyDOMElement()
  })

  it('muestra la más vieja y "Ver" filtra el listado por vencidos', () => {
    render(<AlertasVencidas alertas={[importadora]} total={1} from="/cuenta-corriente" />)
    expect(screen.getByRole('alert')).toHaveTextContent('Importadora del Plata')
    expect(screen.getByRole('alert')).toHaveTextContent('US$ 100 · hace 16 días')
    expect(screen.getByRole('link', { name: 'Ver' })).toHaveAttribute(
      'href',
      '/cuenta-corriente?filtro=vencidos',
    )
    expect(screen.queryByRole('button', { name: /más/ })).toBeNull()
  })

  it('abre el resto en una lista, y cada una lleva a sus facturas vencidas', () => {
    render(<AlertasVencidas alertas={[importadora, textil]} total={2} from="/cuenta-corriente" />)
    fireEvent.click(screen.getByRole('button', { name: '+1 más' }))
    const fila = screen.getByRole('link', { name: /Textil San Martín/ })
    expect(fila).toHaveTextContent('2 vencidas · hace 1 día')
    expect(fila).toHaveAttribute(
      'href',
      '/cuenta-corriente/p2?estadoFactura=vencidas&moneda=ARS&from=%2Fcuenta-corriente',
    )
  })
})
