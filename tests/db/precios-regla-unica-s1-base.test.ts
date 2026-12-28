import { afterAll, describe, expect, it } from 'vitest'
import { createServiceRoleTestClient } from '@/lib/dal/supabase-test'
import {
  createTenantWithUser,
  hasTestDb,
  signInAs,
  unwrapFixture,
  withScopedTenant,
} from './_helpers'

describe.skipIf(!hasTestDb)('precios-regla-unica — Slice 1: caracterización de cálculo actual', () => {
  const sr = createServiceRoleTestClient()
  const tenantsToClean: string[] = []

  afterAll(async () => {
    for (const t of tenantsToClean) {
      await sr.rpc('sp_borrar_tenant', { p_id: t })
    }
  }, 30000)

  it('Control, impacto, aplicar, recalcular uno y lote coinciden en porcentaje, monto fijo, sin regla, sin costo y sin precio', async () => {
    const f = await createTenantWithUser('pru-s1-base')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const catPct = unwrapFixture(
      'cat pct',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat Pct' }).select('id_categoria').single(),
    )
    const catMonto = unwrapFixture(
      'cat monto',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat Monto' }).select('id_categoria').single(),
    )
    const catSinRegla = unwrapFixture(
      'cat sin regla',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat Sin Regla' }).select('id_categoria').single(),
    )

    const crearProd = async (nombre: string, idCat: string, precio: number | null, costo: number | null) => {
      const p = unwrapFixture(
        `prod ${nombre}`,
        await sr
          .from('producto')
          .insert({
            id_tenant: f.tenantId,
            id_categoria: idCat,
            nombre: withScopedTenant(nombre),
            precio_venta: precio,
            activo: true,
          })
          .select('id_producto')
          .single(),
      )
      if (costo !== null) {
        const { error } = await sr.from('costo_producto').insert({
          id_tenant: f.tenantId,
          id_producto: p.id_producto,
          costo,
        })
        if (error) throw new Error(error.message)
      }
      return p.id_producto as string
    }

    const idPct = await crearProd('pct', catPct.id_categoria, 25000, 10000)
    const idSinPrecio = await crearProd('sin-precio', catPct.id_categoria, null, 10000)
    const idSinCosto = await crearProd('sin-costo', catPct.id_categoria, 20000, null)
    const idMonto = await crearProd('monto', catMonto.id_categoria, 12000, 10000)
    const idSinRegla = await crearProd('sin-regla', catSinRegla.id_categoria, 20000, 10000)

    const idReglaPct = unwrapFixture(
      'regla pct',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Margen 200%',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 2,
        p_alcance: 'categoria',
        p_id_categoria: catPct.id_categoria,
      }),
    ) as string

    const idReglaMonto = unwrapFixture(
      'regla monto',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Margen +5000',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'monto_fijo',
        p_valor: 5000,
        p_alcance: 'categoria',
        p_id_categoria: catMonto.id_categoria,
      }),
    ) as string

    const { data: ctrl, error: ctrlErr } = await admin.rpc('sp_control_de_precios')
    expect(ctrlErr).toBeNull()
    const porId = new Map((ctrl as Array<Record<string, unknown>>).map((r) => [r.id_producto as string, r]))

    expect(Number(porId.get(idPct)?.precio_proyectado)).toBe(30000)
    expect(Number(porId.get(idSinPrecio)?.precio_proyectado)).toBe(30000)
    expect(porId.get(idSinCosto)?.precio_proyectado).toBeNull()
    expect(Number(porId.get(idMonto)?.precio_proyectado)).toBe(15000)
    expect(porId.get(idSinRegla)?.precio_proyectado).toBeNull()
    expect(porId.get(idSinRegla)?.id_regla_margen_resuelta).toBeNull()

    const { data: impPct, error: impPctErr } = await admin.rpc('sp_impacto_regla_margen', { p_id_regla: idReglaPct })
    expect(impPctErr).toBeNull()
    expect(impPct).toEqual([
      expect.objectContaining({
        id_categoria: catPct.id_categoria,
        productos: 3,
        cambian: 2,
        suben: 1,
        bajan: 0,
        sin_costo: 1,
      }),
    ])

    const { data: impMonto, error: impMontoErr } = await admin.rpc('sp_impacto_regla_margen', { p_id_regla: idReglaMonto })
    expect(impMontoErr).toBeNull()
    expect(impMonto).toEqual([
      expect.objectContaining({
        id_categoria: catMonto.id_categoria,
        productos: 1,
        cambian: 1,
        suben: 1,
        bajan: 0,
        sin_costo: 0,
      }),
    ])

    const { data: aplPct, error: aplPctErr } = await admin.rpc('sp_aplicar_regla_margen', { p_id_regla: idReglaPct })
    expect(aplPctErr).toBeNull()
    expect(aplPct).toBe(2)

    const { data: aplMonto, error: aplMontoErr } = await admin.rpc('sp_aplicar_regla_margen', { p_id_regla: idReglaMonto })
    expect(aplMontoErr).toBeNull()
    expect(aplMonto).toBe(1)

    const { data: prodsTrasAplicar } = await sr
      .from('producto')
      .select('id_producto, precio_venta')
      .in('id_producto', [idPct, idSinPrecio, idSinCosto, idMonto, idSinRegla])
    const precioTrasAplicar = new Map(
      (prodsTrasAplicar ?? []).map((p) => [p.id_producto as string, p.precio_venta == null ? null : Number(p.precio_venta)]),
    )
    expect(precioTrasAplicar.get(idPct)).toBe(30000)
    expect(precioTrasAplicar.get(idSinPrecio)).toBe(30000)
    expect(precioTrasAplicar.get(idSinCosto)).toBe(20000)
    expect(precioTrasAplicar.get(idMonto)).toBe(15000)
    expect(precioTrasAplicar.get(idSinRegla)).toBe(20000)

    await sr.from('producto').update({ precio_venta: 25000 }).eq('id_producto', idPct)
    await sr.from('producto').update({ precio_venta: null }).eq('id_producto', idSinPrecio)
    await sr.from('producto').update({ precio_venta: 12000 }).eq('id_producto', idMonto)

    expect(Number((await admin.rpc('sp_recalcular_precio_venta', { p_id_producto: idPct })).data)).toBe(30000)
    expect(Number((await admin.rpc('sp_recalcular_precio_venta', { p_id_producto: idSinPrecio })).data)).toBe(30000)
    expect(Number((await admin.rpc('sp_recalcular_precio_venta', { p_id_producto: idSinCosto })).data)).toBe(20000)

    const { data: sinCostoTrasRecalc } = await sr
      .from('producto')
      .select('precio_venta, precio_venta_desactualizado')
      .eq('id_producto', idSinCosto)
      .single()
    expect(Number(sinCostoTrasRecalc?.precio_venta)).toBe(20000)
    expect(sinCostoTrasRecalc?.precio_venta_desactualizado).toBe(false)

    const { count: audSinCostoCount } = await sr
      .from('auditoria')
      .select('*', { count: 'exact', head: true })
      .eq('id_tenant', f.tenantId)
      .eq('entidad_id', idSinCosto)
      .eq('accion', 'recalcular_precio')
    expect(audSinCostoCount).toBe(0)

    expect(Number((await admin.rpc('sp_recalcular_precio_venta', { p_id_producto: idMonto })).data)).toBe(15000)
    expect(Number((await admin.rpc('sp_recalcular_precio_venta', { p_id_producto: idSinRegla })).data)).toBe(20000)

    await sr.from('producto').update({ precio_venta: 25000 }).eq('id_producto', idPct)
    await sr.from('producto').update({ precio_venta: null }).eq('id_producto', idSinPrecio)
    await sr.from('producto').update({ precio_venta: 20000 }).eq('id_producto', idSinCosto)
    await sr.from('producto').update({ precio_venta: 12000 }).eq('id_producto', idMonto)
    await sr.from('producto').update({ precio_venta: 20000 }).eq('id_producto', idSinRegla)

    const { data: batch, error: batchErr } = await admin.rpc('sp_recalcular_precios_batch', {
      p_ids: [idPct, idSinPrecio, idSinCosto, idMonto, idSinRegla],
    })
    expect(batchErr).toBeNull()
    const batchMap = new Map(
      (batch as Array<{ id_producto: string; precio: number | string | null }>).map((r) => [
        r.id_producto,
        r.precio == null ? null : Number(r.precio),
      ]),
    )
    expect(batchMap.get(idPct)).toBe(30000)
    expect(batchMap.get(idSinPrecio)).toBe(30000)
    expect(batchMap.get(idSinCosto)).toBe(20000)
    expect(batchMap.get(idMonto)).toBe(15000)
    expect(batchMap.get(idSinRegla)).toBe(20000)
  })
})
