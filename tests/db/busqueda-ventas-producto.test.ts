import { describe, expect, it, vi } from 'vitest'
import { BUSQUEDA_VENTA_MAX_RESULTADOS } from '@/lib/validation/ventas'
import { createTenantWithUser, hasTestDb, signInAs, unwrapFixture } from './_helpers'
import { ventaFixture, venderContado } from './_fixtures-ventas'

let currentClient: Awaited<ReturnType<typeof signInAs>>

vi.mock('@/lib/dal/supabase', () => ({
  createServerClient: async () => currentClient,
}))

const { buscarVentasPorProductoOItem } = await import('@/lib/dal/ventas/venta')

describe.skipIf(!hasTestDb)('buscarVentasPorProductoOItem', () => {
  it('encuentra ventas de hace 7 días por ítem exacto y por producto (con y sin talle), y aísla por tenant', async () => {
    const f = await ventaFixture('busq-prod-item', 2)
    const sr = f.serviceRole

    await sr.from('item_producto').update({ talle: 'M' }).eq('id_item', f.items[0])
    await sr.from('item_producto').update({ talle: 'L' }).eq('id_item', f.items[1])

    const v1 = unwrapFixture('venta 1', await venderContado(f, { items: [f.items[0]] }))
    const v2 = unwrapFixture('venta 2', await venderContado(f, { items: [f.items[1]] }))

    // Venta 1 hace 7 días
    const hace7Dias = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
    await sr.from('venta').update({ fecha: hace7Dias }).eq('id_venta', v1)

    currentClient = f.authenticated

    // Por ítem exacto: solo v1 (de hace 7 días)
    const porItem = await buscarVentasPorProductoOItem({ idItem: f.items[0] })
    expect(porItem.map((v) => v.id_venta)).toEqual([v1])

    // Por producto sin talle: ambas, ordenadas fecha desc (v2 primero, v1 después)
    const porProducto = await buscarVentasPorProductoOItem({ idProducto: f.idProducto })
    expect(porProducto.map((v) => v.id_venta)).toEqual([v2, v1])

    // Por producto + talle 'M': solo v1
    const porTalle = await buscarVentasPorProductoOItem({ idProducto: f.idProducto, talle: 'M' })
    expect(porTalle.map((v) => v.id_venta)).toEqual([v1])

    // Otro tenant → 0 filas
    const otro = await createTenantWithUser('busq-prod-otro')
    currentClient = await signInAs(otro)
    expect(await buscarVentasPorProductoOItem({ idItem: f.items[0] })).toEqual([])
    expect(await buscarVentasPorProductoOItem({ idProducto: f.idProducto })).toEqual([])
  })

  it('respeta el tope de 20 resultados', async () => {
    const f = await ventaFixture('busq-prod-cap', 1)
    const sr = f.serviceRole

    const ventasInsert = Array.from({ length: 22 }, (_, i) => ({
      id_tenant: f.tenantId,
      fecha: new Date(Date.now() - i * 60_000).toISOString(),
      forma_pago: 'efectivo' as const,
      canal: 'local' as const,
      total: f.precio,
      estado_venta: 'registrada' as const,
    }))
    const ventasCreadas = unwrapFixture(
      'ventas batch',
      await sr.from('venta').insert(ventasInsert).select('id_venta'),
    )
    const detallesInsert = ventasCreadas.map((v) => ({
      id_tenant: f.tenantId,
      id_venta: v.id_venta,
      id_item: f.items[0],
      id_producto: f.idProducto,
      precio_venta: f.precio,
      costo_snapshot: 0,
      monto_ganancia: f.precio,
      tipo_ingreso_snapshot: 'compra' as const,
    }))
    const { error: detErr } = await sr.from('detalle_venta').insert(detallesInsert)
    expect(detErr).toBeNull()

    currentClient = f.authenticated
    const res = await buscarVentasPorProductoOItem({ idProducto: f.idProducto })
    expect(res).toHaveLength(BUSQUEDA_VENTA_MAX_RESULTADOS)
  })
})
