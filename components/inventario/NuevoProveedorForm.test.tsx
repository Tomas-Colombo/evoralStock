import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NuevoProveedorForm } from './NuevoProveedorForm'

const createProveedorAction = vi.fn()

vi.mock('@/lib/proveedores/actions', () => ({
  createProveedorAction: (...args: unknown[]) => createProveedorAction(...args),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
}))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ success: vi.fn() }) }))

function abrir(puedeConfigurarCondicion: boolean) {
  const onSuccess = vi.fn()
  render(
    <NuevoProveedorForm
      tiposPermitidos={['mayorista', 'consignatario']}
      puedeConfigurarCondicion={puedeConfigurarCondicion}
      onSuccess={onSuccess}
    />,
  )
  fireEvent.change(screen.getByLabelText(/^Nombre/), { target: { value: 'Textil Norte' } })
  return onSuccess
}

const crear = () => fireEvent.click(screen.getByRole('button', { name: 'Crear proveedor' }))

describe('NuevoProveedorForm: condición habitual', () => {
  beforeEach(() => {
    createProveedorAction.mockReset().mockResolvedValue({ ok: true, data: { id: 'prov-1' } })
  })

  it('manda la condición elegida y se la devuelve a quien abrió el alta', async () => {
    const onSuccess = abrir(true)
    fireEvent.change(screen.getByLabelText('Condición de pago'), {
      target: { value: 'cuenta_corriente' },
    })
    fireEvent.change(screen.getByLabelText('Plazo en días (opcional)'), {
      target: { value: '30' },
    })
    crear()

    const condicionHabitual = { condicion: 'cuenta_corriente', plazoDias: 30, moneda: 'ARS' }
    await waitFor(() => expect(onSuccess).toHaveBeenCalled())
    expect(createProveedorAction).toHaveBeenCalledWith(
      expect.objectContaining({ condicionHabitual }),
    )
    expect(onSuccess.mock.calls[0][1]).toEqual(condicionHabitual)
  })

  it('sin tocarla, no guarda ninguna', async () => {
    const onSuccess = abrir(true)
    crear()
    await waitFor(() => expect(onSuccess).toHaveBeenCalled())
    expect(createProveedorAction).toHaveBeenCalledWith(
      expect.objectContaining({ condicionHabitual: null }),
    )
  })

  it('en un consignatario no aparece y descarta lo elegido', async () => {
    const onSuccess = abrir(true)
    fireEvent.change(screen.getByLabelText('Condición de pago'), {
      target: { value: 'cuenta_corriente' },
    })
    fireEvent.change(screen.getByLabelText(/^Tipo/), { target: { value: 'consignatario' } })
    expect(screen.queryByLabelText('Condición de pago')).toBeNull()
    crear()
    await waitFor(() => expect(onSuccess).toHaveBeenCalled())
    expect(createProveedorAction).toHaveBeenCalledWith(
      expect.objectContaining({ condicionHabitual: null }),
    )
  })

  it('no aparece si no puede editar cuenta corriente', () => {
    abrir(false)
    expect(screen.queryByLabelText('Condición de pago')).toBeNull()
  })
})
