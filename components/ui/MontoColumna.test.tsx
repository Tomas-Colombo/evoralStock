import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { anchoMontos, MontoColumna } from './MontoColumna'

const COLUMNA = [
  { valor: -10000 },
  { valor: 200000 },
  { valor: 300, moneda: 'USD' as const },
  { valor: 0 },
]

describe('MontoColumna', () => {
  it('da a todos los montos de la columna los mismos anchos', () => {
    const ancho = anchoMontos(COLUMNA)
    const anchos = COLUMNA.map((m) => {
      const { container } = render(<MontoColumna {...m} ancho={ancho} />)
      return [...container.querySelectorAll<HTMLElement>('span > span')].map((s) => s.style.width)
    })
    expect(anchos).toEqual(COLUMNA.map(() => ['3ch', '7ch']))
  })

  it('no reserva lugar para signo ni dólares si la columna no los usa', () => {
    expect(anchoMontos([{ valor: 80000 }])).toEqual({ prefijo: 1, numero: 6 })
  })

  it('conserva el texto del monto completo', () => {
    const { container } = render(
      <MontoColumna valor={-1234.5} moneda="USD" ancho={anchoMontos(COLUMNA)} />,
    )
    expect(container.textContent).toBe('-US$ 1.234,5')
  })
})
