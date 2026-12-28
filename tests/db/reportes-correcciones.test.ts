import { describe, expect, it } from 'vitest'
import { COSTO, PRECIO, venderContado, ventaFixture } from './_fixtures-ventas'
import { hasTestDb } from './_helpers'
import { getRangoMesBuenosAires } from '../fechas'

describe.skipIf(!hasTestDb)('Reportes: correcciones de 00198', () => {
  it('deuda_proveedores cuenta solo la consignación vendida, no la que sigue en stock', async () => {
    const f = await ventaFixture('rep_deuda', 3, { tipoIngreso: 'consignacion' })

    const antes = await f.authenticated.rpc('rf_finanzas_posicion').single<Record<string, unknown>>()
    expect(antes.error).toBeNull()
    expect(Number(antes.data!.mercaderia_terceros)).toBe(COSTO * 3)
    expect(Number(antes.data!.deuda_proveedores)).toBe(0)

    const venta = await venderContado(f, { items: [f.items[0]] })
    expect(venta.error).toBeNull()

    const despues = await f.authenticated.rpc('rf_finanzas_posicion').single<Record<string, unknown>>()
    expect(Number(despues.data!.deuda_proveedores)).toBe(COSTO)
  })

  it('el ranking usa el precio de la venta aunque después cambie el del producto', async () => {
    const f = await ventaFixture('rep_ranking', 1)
    const venta = await venderContado(f, { items: [f.items[0]] })
    expect(venta.error).toBeNull()

    const { error } = await f.serviceRole
      .from('producto')
      .update({ precio_venta: PRECIO * 2 })
      .eq('id_producto', f.idProducto)
    expect(error).toBeNull()

    const mes = getRangoMesBuenosAires()
    const ranking = await f.authenticated.rpc('rf_finanzas_ranking_productos', {
      p_desde: mes.desde,
      p_hasta: mes.hasta,
      p_limite: 5,
      p_orden: 'monto',
    })
    expect(ranking.error).toBeNull()
    expect(Number(ranking.data[0].monto)).toBe(PRECIO)
  })

  it('la tabla de Precios filtra desactualizados y respeta el tenant', async () => {
    const f = await ventaFixture('rep_desactualizado', 1)
    const ajeno = await ventaFixture('rep_desactualizado_ajeno', 1)
    for (const x of [f, ajeno]) {
      const { error } = await x.serviceRole
        .from('producto')
        .update({ precio_venta_desactualizado: true })
        .eq('id_producto', x.idProducto)
      expect(error).toBeNull()
    }

    const { data, error } = await f.authenticated
      .from('v_ganancia_por_producto')
      .select('id_producto')
      .eq('precio_venta_desactualizado', true)
    expect(error).toBeNull()
    expect(data).toEqual([{ id_producto: f.idProducto }])
  })

  it('productos_sin_precio cuenta los que tienen precio null', async () => {
    const f = await ventaFixture('rep_sin_precio', 1)
    const { error } = await f.serviceRole
      .from('producto')
      .update({ precio_venta: null })
      .eq('id_producto', f.idProducto)
    expect(error).toBeNull()

    const pos = await f.authenticated.rpc('rf_finanzas_posicion').single<Record<string, unknown>>()
    expect(Number(pos.data!.productos_sin_precio)).toBe(1)
    expect(Number(pos.data!.items_sin_costo)).toBe(0)
  })
})
