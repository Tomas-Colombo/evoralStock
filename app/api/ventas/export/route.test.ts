import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { verifySession } from '@/lib/dal/session'
import { listVentasPeriodo } from '@/lib/dal/ventas/venta'
import { GET } from './route'

vi.mock('@/lib/dal/session', () => ({ verifySession: vi.fn() }))
vi.mock('@/lib/dal/guard', () => ({
  requireModuleRole: vi.fn(),
  puedeVerHistorialVentas: () => true,
}))
vi.mock('@/lib/dal/ventas/venta', () => ({ listVentasPeriodo: vi.fn() }))

const exportar = (qs: string) => GET(new NextRequest(`http://tienda.test/api/ventas/export${qs}`))

describe('GET /api/ventas/export: estado', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(verifySession).mockResolvedValue({ idRevendedora: null } as never)
    vi.mocked(listVentasPeriodo).mockResolvedValue([])
  })

  it.each([
    ['', 'registrada'],
    ['?estado=anuladas', 'anulada'],
    ['?estado=todas', undefined],
  ])('con "%s" exporta lo mismo que muestra el listado', async (qs, estado) => {
    const res = await exportar(qs)
    expect(res.status).toBe(200)
    expect(listVentasPeriodo).toHaveBeenCalledWith(expect.objectContaining({ estado }))
  })
})
