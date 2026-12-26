import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CambiarCondicionIngresoModal } from './CambiarCondicionIngresoModal'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}))
vi.mock('@/components/ui/Toast', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}))
vi.mock('@/lib/cuenta-corriente/actions', () => ({
  cambiarCondicionIngresoAction: vi.fn().mockResolvedValue({ ok: true }),
}))

describe('CambiarCondicionIngresoModal', () => {
  it('compra a 30 días abre con 30 y Guardar deshabilitado hasta que haya cambios', () => {
    render(
      <CambiarCondicionIngresoModal
        open={true}
        onClose={vi.fn()}
        idIngreso="ing-1"
        condicionActual="cuenta_corriente"
        fechaPrimeraParteIso="2026-03-10"
        fechaVencimientoActual="2026-04-09"
      />,
    )

    const inputPlazo = screen.getByLabelText(/plazo/i) as HTMLInputElement
    expect(inputPlazo.value).toBe('30')

    const btnGuardar = screen.getByRole('button', { name: 'Guardar' }) as HTMLButtonElement
    expect(btnGuardar.disabled).toBe(true)

    fireEvent.change(inputPlazo, { target: { value: '45' } })
    expect(btnGuardar.disabled).toBe(false)
  })

  it('parte 2 usa la fecha de la parte 1 para la vista previa', () => {
    render(
      <CambiarCondicionIngresoModal
        open={true}
        onClose={vi.fn()}
        idIngreso="ing-parte-2"
        condicionActual="cuenta_corriente"
        fechaPrimeraParteIso="2026-03-10"
        fechaVencimientoActual="2026-04-09"
        tienePartes={true}
      />,
    )

    // 2026-03-10 + 30 días = 09/04
    expect(screen.getByText(/vence el 09\/04\./)).toBeInTheDocument()
  })

  it('compra sin plazo abre vacía', () => {
    render(
      <CambiarCondicionIngresoModal
        open={true}
        onClose={vi.fn()}
        idIngreso="ing-sin-plazo"
        condicionActual="cuenta_corriente"
        fechaPrimeraParteIso="2026-03-10"
        fechaVencimientoActual={null}
      />,
    )

    const inputPlazo = screen.getByLabelText(/plazo/i) as HTMLInputElement
    expect(inputPlazo.value).toBe('')
  })
})
