import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { StockTalleLoader, type BorradorTalle, type LineaTalle } from './StockTalleLoader'

function Harness({
  onChange = vi.fn(),
  onBorradorSpy = vi.fn(),
}: {
  onChange?: (lineas: LineaTalle[]) => void
  onBorradorSpy?: (b: BorradorTalle | null) => void
}) {
  const [value, setValue] = useState<LineaTalle[]>([])
  const [borrador, setBorrador] = useState<BorradorTalle | null>(null)
  return (
    <StockTalleLoader
      talles={['XS', 'S', 'M']}
      value={value}
      onChange={(v) => {
        setValue(v)
        onChange(v)
      }}
      borrador={borrador}
      onBorradorChange={(b) => {
        setBorrador(b)
        onBorradorSpy(b)
      }}
    />
  )
}

describe('StockTalleLoader', () => {
  it('recién abierto no avisa ni muestra Descartar', () => {
    const onBorradorSpy = vi.fn()
    render(<Harness onBorradorSpy={onBorradorSpy} />)

    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Descartar' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Agregar' })).toHaveAttribute('data-variant', 'secondary')
    expect(onBorradorSpy).not.toHaveBeenCalled()
  })

  it('al elegir XS avisa con role="status", resalta Agregar y muestra Descartar; agregar y descartar limpian', () => {
    const onChange = vi.fn()
    const onBorradorSpy = vi.fn()
    render(<Harness onChange={onChange} onBorradorSpy={onBorradorSpy} />)

    fireEvent.change(screen.getByLabelText('Talle'), { target: { value: 'XS' } })

    expect(onBorradorSpy).toHaveBeenLastCalledWith({ talle: 'XS', cantidad: '1' })
    expect(screen.getByRole('status')).toHaveTextContent(
      'Falta agregar 1 × XS. Tocá "Agregar" para sumarlo.',
    )
    expect(screen.getByRole('button', { name: 'Agregar' })).toHaveAttribute('data-variant', 'primary')
    expect(screen.getByRole('button', { name: 'Descartar' })).toBeInTheDocument()

    // Descartar vuelve a 1 / Sin talle y limpia el borrador
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }))
    expect(onBorradorSpy).toHaveBeenLastCalledWith(null)
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByLabelText('Talle')).toHaveValue('__sin_talle__')
    expect(screen.getByLabelText('Cantidad')).toHaveValue(1)

    // Volver a elegir XS y ahora Agregar también limpia el borrador
    fireEvent.change(screen.getByLabelText('Talle'), { target: { value: 'XS' } })
    expect(onBorradorSpy).toHaveBeenLastCalledWith({ talle: 'XS', cantidad: '1' })

    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }))
    expect(onChange).toHaveBeenCalledWith([{ talle: 'XS', cantidad: 1 }])
    expect(onBorradorSpy).toHaveBeenLastCalledWith(null)
    expect(screen.queryByRole('status')).toBeNull()
  })
})
