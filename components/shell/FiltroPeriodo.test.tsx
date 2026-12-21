import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FiltroPeriodo, type FiltroExtra } from './FiltroPeriodo'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
// El calendario tiene su propio test: acá alcanza con un campo de texto.
vi.mock('@/components/ui/DatePicker', () => ({
  DatePicker: ({ id, value, invalid, onChange }: {
    id: string; value: string; invalid?: boolean; onChange: (v: string) => void
  }) => <input id={id} value={value} aria-invalid={!!invalid} onChange={(e) => onChange(e.target.value)} />,
}))

const extra = (param: string): FiltroExtra => ({
  param, label: param, value: '', options: [{ value: '', label: 'Todos' }, { value: 'x', label: 'X' }],
})

function montar(props: Partial<React.ComponentProps<typeof FiltroPeriodo>> = {}) {
  return render(<FiltroPeriodo ariaLabel="Filtrar" idPrefix="f" desde="" hasta="" {...props} />)
}
const celda = (label: string) => screen.getByLabelText(label).closest('form > div')!

describe('FiltroPeriodo', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 21, 12))
    window.history.replaceState(null, '', '/inventario/ingresos')
  })
  afterEach(() => vi.useRealTimers())

  it('en el celular va en dos columnas y el último filtro suelto ocupa la fila', () => {
    montar({ extras: [extra('estado')] })
    expect(screen.getByRole('form')).toHaveClass('grid', 'grid-cols-2')
    expect(celda('estado')).toHaveClass('max-sm:col-span-2')
  })

  it('con dos filtros van de a pares, sin que ninguno ocupe la fila', () => {
    montar({ extras: [extra('tipo'), extra('estado')] })
    expect(celda('tipo')).not.toHaveClass('max-sm:col-span-2')
    expect(celda('estado')).not.toHaveClass('max-sm:col-span-2')
  })

  it('los cuatro períodos rápidos comparten una fila del mismo ancho', () => {
    montar()
    const grupo = screen.getByRole('button', { name: 'Hoy' }).parentElement!
    expect(grupo).toHaveClass('grid', 'w-full', 'grid-cols-4')
    expect(grupo.children).toHaveLength(4)
  })

  it('un período rápido filtra al toque, conserva los otros filtros y vuelve a la página 1', () => {
    window.history.replaceState(null, '', '/inventario/ingresos?estado=borrador&page=3')
    montar({ paramPagina: 'page' })
    fireEvent.click(screen.getByRole('button', { name: 'Hoy' }))
    expect(push).toHaveBeenCalledWith(
      '/inventario/ingresos?estado=borrador&desde=2026-12-21&hasta=2026-12-21',
    )
  })

  it('con solo "Desde" el rango queda abierto y no es un error', () => {
    montar()
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-01' } })
    expect(screen.queryByText('Posterior a "Hasta"')).not.toBeInTheDocument()
    act(() => vi.advanceTimersByTime(600))
    expect(push).toHaveBeenCalledWith('/inventario/ingresos?desde=2026-12-01')
  })

  it('un rango al revés avisa y no filtra', () => {
    montar({ hasta: '2026-12-10' })
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-20' } })
    expect(screen.getByText('Posterior a "Hasta"')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(2000))
    expect(push).not.toHaveBeenCalled()
  })
})
