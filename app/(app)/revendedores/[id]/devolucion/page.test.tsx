import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { hasPermission } from '@/lib/dal/guard'
import { primeraVentaPendienteLiquidacion } from '@/lib/dal/revendedoras/liquidacion'
import { listarItemsEnPoderRevendedora } from '@/lib/dal/revendedoras/panel'
import { obtenerRevendedora } from '@/lib/dal/revendedoras/revendedora'
import DevolucionRevendedoraPage from './page'

vi.mock('next/navigation', () => ({ notFound: vi.fn() }))
vi.mock('@/lib/dal/session', () => ({ verifySession: vi.fn().mockResolvedValue({}) }))
vi.mock('@/lib/dal/guard', () => ({ requireModuleRole: vi.fn(), hasPermission: vi.fn() }))
vi.mock('@/lib/dal/revendedoras/revendedora', () => ({ obtenerRevendedora: vi.fn() }))
vi.mock('@/lib/dal/revendedoras/liquidacion', () => ({ primeraVentaPendienteLiquidacion: vi.fn() }))
vi.mock('@/lib/dal/revendedoras/panel', () => ({ listarItemsEnPoderRevendedora: vi.fn() }))
vi.mock('@/components/shell/Topbar', () => ({ Topbar: () => null }))
vi.mock('./_components/DevolucionRevendedoraForm', () => ({
  DevolucionRevendedoraForm: () => <p>Formulario</p>,
}))

async function abrir() {
  render(await DevolucionRevendedoraPage({ params: Promise.resolve({ id: 'rev-1' }) }))
}
const liquidar = () => screen.queryByRole('link', { name: 'Liquidar' })

describe('Devolución de un revendedor sin piezas', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(obtenerRevendedora).mockResolvedValue({ nombre: 'Ana', apellido: 'Paz', activo: true } as never)
    vi.mocked(listarItemsEnPoderRevendedora).mockResolvedValue({ ok: true, data: [] })
    vi.mocked(hasPermission).mockReturnValue(true)
    vi.mocked(primeraVentaPendienteLiquidacion).mockResolvedValue('2026-12-01' as never)
  })

  it('si tiene ventas sin liquidar ofrece Liquidar', async () => {
    await abrir()
    expect(screen.getByText(/Tiene ventas sin liquidar\./)).toBeInTheDocument()
    expect(liquidar()).toHaveAttribute('href', '/revendedores/rev-1/liquidaciones/nueva')
  })

  it('si no debe nada solo ofrece volver', async () => {
    vi.mocked(primeraVentaPendienteLiquidacion).mockResolvedValue(null)
    await abrir()
    expect(liquidar()).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver a revendedores' })).toHaveAttribute(
      'href',
      '/revendedores',
    )
  })

  it('sin permiso para liquidar no lo ofrece', async () => {
    vi.mocked(hasPermission).mockReturnValue(false)
    await abrir()
    expect(hasPermission).toHaveBeenCalledWith(expect.anything(), 'revendedoras', 'liquidar')
    expect(liquidar()).not.toBeInTheDocument()
  })

  it('con piezas en su poder muestra el formulario, aunque también deba ventas', async () => {
    vi.mocked(listarItemsEnPoderRevendedora).mockResolvedValue({ ok: true, data: [{} as never] })
    await abrir()
    expect(screen.getByText('Formulario')).toBeInTheDocument()
    expect(liquidar()).not.toBeInTheDocument()
  })
})
