import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { StockTalleLoader } from './StockTalleLoader'

describe('StockTalleLoader', () => {
  it('recién abierto no avisa ni muestra Descartar', () => {
    const onPendienteChange = vi.fn()
    render(
      <StockTalleLoader
        talles={['XS', 'S', 'M']}
        value={[]}
        onChange={vi.fn()}
        onPendienteChange={onPendienteChange}
      />,
    )

    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Descartar' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Agregar' })).toHaveAttribute('data-variant', 'secondary')
    expect(onPendienteChange).not.toHaveBeenCalled()
  })

  it('al elegir XS avisa con role="status", resalta Agregar y muestra Descartar; agregar y descartar limpian', () => {
    const onChange = vi.fn()
    const onPendienteChange = vi.fn()
    render(
      <StockTalleLoader
        talles={['XS', 'S', 'M']}
        value={[]}
        onChange={onChange}
        onPendienteChange={onPendienteChange}
      />,
    )

    fireEvent.change(screen.getByLabelText('Talle'), { target: { value: 'XS' } })

    expect(onPendienteChange).toHaveBeenLastCalledWith(true)
    expect(screen.getByRole('status')).toHaveTextContent(
      'Falta agregar 1 × XS. Tocá "Agregar" para sumarlo.',
    )
    expect(screen.getByRole('button', { name: 'Agregar' })).toHaveAttribute('data-variant', 'primary')
    expect(screen.getByRole('button', { name: 'Descartar' })).toBeInTheDocument()

    // Descartar vuelve a 1 / Sin talle y limpia el pendiente
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }))
    expect(onPendienteChange).toHaveBeenLastCalledWith(false)
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByLabelText('Talle')).toHaveValue('__sin_talle__')
    expect(screen.getByLabelText('Cantidad')).toHaveValue(1)

    // Volver a elegir XS y ahora Agregar también limpia el pendiente
    fireEvent.change(screen.getByLabelText('Talle'), { target: { value: 'XS' } })
    expect(onPendienteChange).toHaveBeenLastCalledWith(true)

    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }))
    expect(onChange).toHaveBeenCalledWith([{ talle: 'XS', cantidad: 1 }])
    expect(onPendienteChange).toHaveBeenLastCalledWith(false)
    expect(screen.queryByRole('status')).toBeNull()
  })
})
