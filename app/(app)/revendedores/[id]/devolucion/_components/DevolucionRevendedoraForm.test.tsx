import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ItemEnPoderRevendedoraRow } from '@/lib/dal/revendedoras/panel'
import { devolverItemsRevendedoraAction } from '../actions'
import { DevolucionRevendedoraForm } from './DevolucionRevendedoraForm'

const router = { push: vi.fn(), refresh: vi.fn() }
vi.mock('next/navigation', () => ({ useRouter: () => router }))
const toast = { success: vi.fn(), error: vi.fn() }
vi.mock('@/components/ui/Toast', () => ({ useToast: () => toast }))
vi.mock('../actions', () => ({ devolverItemsRevendedoraAction: vi.fn() }))

const item = (id: string, nombre: string): ItemEnPoderRevendedoraRow => ({
  id_item: id, id_producto: `p-${id}`, nombre_producto: nombre, sku: id, qr_code: `QR-${id}`,
  codigo_ean: null, talle: null, precio_venta: 1000, fecha_entrega: '2026-12-01',
})
const ITEMS = [item('i-1', 'Esclava'), item('i-2', 'Aro')]

function montar() {
  render(<DevolucionRevendedoraForm idRevendedora="rev-1" nombreRevendedora="Ana Paz" items={ITEMS} />)
}
function confirmar() {
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirmar' }))
}

describe('DevolucionRevendedoraForm', () => {
  beforeEach(() => vi.clearAllMocks())

  it('al devolver una parte vuelve a lo que todavía tiene', async () => {
    vi.mocked(devolverItemsRevendedoraAction).mockResolvedValue({ ok: true, itemsDevueltos: 1 } as never)
    montar()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Marcar Aro' }))
    confirmar()

    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/revendedores/rev-1/en-poder'))
    expect(devolverItemsRevendedoraAction).toHaveBeenCalledWith(
      expect.objectContaining({ id_revendedora: 'rev-1', items: ['i-2'], estado_destino: 'disponible' }),
    )
    expect(router.refresh).not.toHaveBeenCalled()
  })

  it('al devolver todo se queda en la pantalla, que es donde se ofrece liquidar', async () => {
    vi.mocked(devolverItemsRevendedoraAction).mockResolvedValue({ ok: true, itemsDevueltos: 2 } as never)
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Marcar todas' }))
    confirmar()

    await waitFor(() => expect(router.refresh).toHaveBeenCalled())
    expect(router.push).not.toHaveBeenCalled()
    expect(toast.success).toHaveBeenCalledWith(
      '2 piezas de vuelta en el local.',
      'Ya no tiene mercadería en su poder.',
    )
  })

  it('si falla muestra el motivo y conserva lo marcado', async () => {
    vi.mocked(devolverItemsRevendedoraAction).mockResolvedValue({ ok: false, reason: 'no-permission' })
    montar()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Marcar Aro' }))
    confirmar()

    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(screen.getByRole('checkbox', { name: 'Marcar Aro' })).toBeChecked()
    expect(router.push).not.toHaveBeenCalled()
  })
})
