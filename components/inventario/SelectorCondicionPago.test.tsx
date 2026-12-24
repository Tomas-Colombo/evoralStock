// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SelectorCondicionPago } from './SelectorCondicionPago'

afterEach(() => cleanup())

describe('SelectorCondicionPago', () => {
  it('con permiso editar y no fijo: muestra selector de condición y plazo opcional', () => {
    const onChange = vi.fn()
    render(
      <SelectorCondicionPago
        condicion="cuenta_corriente"
        plazoDias={30}
        fechaIngresoIso="2026-03-10"
        puedeEditar={true}
        onChange={onChange}
      />,
    )

    const select = screen.getByLabelText('Condición de pago') as HTMLSelectElement
    expect(select.value).toBe('cuenta_corriente')
    expect(screen.getByTestId('condicion-pago-texto').textContent).toBe(
      'Entra en cuenta corriente: vence el 09/04.',
    )

    fireEvent.change(select, { target: { value: 'contado' } })
    expect(onChange).toHaveBeenCalledWith({ condicion: 'contado', plazoDias: null })
  })

  it('sin permiso editar: no muestra selector y solo muestra el texto de la condición', () => {
    render(
      <SelectorCondicionPago
        condicion="cuenta_corriente"
        plazoDias={null}
        fechaIngresoIso="2026-03-10"
        puedeEditar={false}
      />,
    )

    expect(screen.queryByLabelText('Condición de pago')).toBeNull()
    expect(screen.getByTestId('condicion-pago-texto').textContent).toBe(
      'Entra en cuenta corriente, sin vencimiento.',
    )
  })

  it('con fijo=true: no muestra selector aunque tenga permiso y usa fechaVencimientoFija', () => {
    render(
      <SelectorCondicionPago
        condicion="cuenta_corriente"
        plazoDias={null}
        fechaIngresoIso="2026-03-10"
        puedeEditar={true}
        fijo={true}
        fechaVencimientoFija="2026-04-09"
      />,
    )

    expect(screen.queryByLabelText('Condición de pago')).toBeNull()
    expect(screen.getByTestId('condicion-pago-texto').textContent).toBe(
      'Entra en cuenta corriente: vence el 09/04.',
    )
  })
})
