import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buscarVentas } from './buscar-ventas'
import * as dalCodigo from '@/lib/dal/inventario/codigo'
import * as dalVenta from '@/lib/dal/ventas/venta'
import type { ItemProductoRow } from '@/lib/types/inventario'

vi.mock('server-only', () => ({}))

vi.mock('@/lib/dal/inventario/codigo', () => ({
  resolverCodigo: vi.fn(),
}))

vi.mock('@/lib/dal/ventas/venta', () => ({
  buscarVentasPuntual: vi.fn(),
  buscarVentasPorProductoOItem: vi.fn(),
}))

const venta = (id_venta: string, fecha: string) =>
  ({ id_venta, fecha }) as unknown as dalVenta.VentaListada

const ITEM_UUID = '11111111-1111-4111-8111-111111111111'
const PROD_UUID = '22222222-2222-4222-8222-222222222222'

describe('buscarVentas', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('combina texto y código sin repetir ventas', async () => {
    vi.mocked(dalVenta.buscarVentasPuntual).mockResolvedValueOnce([
      venta('v-1', '2026-11-02'),
      venta('v-2', '2026-11-01'),
    ])
    vi.mocked(dalCodigo.resolverCodigo).mockResolvedValueOnce({
      tipo: 'item',
      item: { id_item: ITEM_UUID, qr_code: 'QR-1' } as ItemProductoRow,
    })
    vi.mocked(dalVenta.buscarVentasPorProductoOItem).mockResolvedValueOnce([
      venta('v-1', '2026-11-02'),
      venta('v-3', '2026-11-03'),
    ])

    const res = await buscarVentas({ q: 'QR-1' })

    expect(res.reason).toBeNull()
    expect(res.ventas.map((v) => v.id_venta)).toEqual(['v-3', 'v-1', 'v-2'])
  })

  it('texto inválido con resultado por código devuelve las ventas sin error', async () => {
    // 1 solo carácter falla buscarVentasPuntualSchema (mínimo 2), pero puede ser código/SKU corto.
    vi.mocked(dalCodigo.resolverCodigo).mockResolvedValueOnce({
      tipo: 'item',
      item: { id_item: ITEM_UUID, qr_code: 'X' } as ItemProductoRow,
    })
    vi.mocked(dalVenta.buscarVentasPorProductoOItem).mockResolvedValueOnce([
      venta('v-codigo', '2026-11-05'),
    ])

    const res = await buscarVentas({ q: 'X' })

    expect(dalVenta.buscarVentasPuntual).not.toHaveBeenCalled()
    expect(res).toEqual({
      ventas: [venta('v-codigo', '2026-11-05')],
      reason: null,
    })
  })

  it('texto inválido sin resultado por código devuelve reason del schema', async () => {
    vi.mocked(dalCodigo.resolverCodigo).mockResolvedValueOnce(null)

    const res = await buscarVentas({ q: 'X' })

    expect(dalVenta.buscarVentasPuntual).not.toHaveBeenCalled()
    expect(res.ventas).toEqual([])
    expect(res.reason).toBeTruthy()
  })

  it('búsqueda por producto y talle delega a buscarVentasPorProductoOItem', async () => {
    vi.mocked(dalVenta.buscarVentasPorProductoOItem).mockResolvedValueOnce([
      venta('v-prod', '2026-11-04'),
    ])

    const res = await buscarVentas({ producto: PROD_UUID, talle: 'M', canal: 'local' })

    expect(dalVenta.buscarVentasPorProductoOItem).toHaveBeenCalledWith({
      idProducto: PROD_UUID,
      talle: 'M',
      canal: 'local',
      limite: 20,
    })
    expect(res).toEqual({
      ventas: [venta('v-prod', '2026-11-04')],
      reason: null,
    })
  })
})
