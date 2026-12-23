import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '@/components/ui/Toast'
import { hoyISO } from '@/lib/utils/hoy'

const { registrar } = vi.hoisted(() => ({
  registrar: vi.fn(async (input: { fecha?: string | null }) => ({
    ok: true as const,
    data: { id: input.fecha ?? '' },
  })),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}))
vi.mock('../../actions', () => ({ registrarGastoAction: registrar }))
vi.mock('../../_components/NuevaCategoriaGastoInline', () => ({
  NuevaCategoriaGastoInline: () => null,
}))

import { NuevoGastoForm } from './NuevoGastoForm'

describe('NuevoGastoForm', () => {
  it('guarda el gasto en el día elegido, visto desde Argentina', async () => {
    const { container } = render(
      <ToastProvider>
        <NuevoGastoForm categorias={[{ id: 'cat-1', nombre: 'Luz' }]} onSuccess={vi.fn()} />
      </ToastProvider>,
    )
    fireEvent.change(screen.getByLabelText(/monto/i), { target: { value: '1500' } })
    fireEvent.submit(container.querySelector('form')!)

    await waitFor(() => expect(registrar).toHaveBeenCalled())
    const { fecha } = registrar.mock.calls[0][0]
    expect(hoyISO(new Date(fecha!))).toBe(hoyISO())
  })
})
