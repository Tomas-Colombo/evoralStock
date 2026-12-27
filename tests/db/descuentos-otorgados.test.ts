import { afterAll, describe, expect, it } from 'vitest'
import { createServiceRoleTestClient } from '@/lib/dal/supabase-test'
import { hasTestDb } from './_helpers'
import { PRECIO, venderContado, ventaFixture, type VentaFixture } from './_fixtures-ventas'

const PERIODO = { p_desde: '2000-01-01T00:00:00Z', p_hasta_exclusivo: '2100-01-01T00:00:00Z' }
const DESCUENTO = PRECIO * 0.1

describe.skipIf(!hasTestDb)('descuentos otorgados (00200)', () => {
  const sr = createServiceRoleTestClient()
  const tenants: string[] = []

  afterAll(async () => {
    for (const t of tenants) await sr.rpc('sp_borrar_tenant', { p_id: t })
  }, 60000)

  async function venderConDescuento(f: VentaFixture, idItem: string, idRegla: string) {
    const { data: idVenta, error } = await f.authenticated.rpc('sp_registrar_venta', {
      p_lineas: [{ id_item: idItem, descuentos: [idRegla] }],
      p_forma_pago: 'efectivo',
      p_id_cliente: f.idCliente,
      p_pagos: [
        { medio: 'efectivo', id_cuenta_destino: f.idCuenta, monto: PRECIO - DESCUENTO },
      ],
    })
    expect(error).toBeNull()
    const { data } = await sr
      .from('detalle_venta')
      .select('id_detalle_venta')
      .eq('id_venta', idVenta)
      .single()
    return data!.id_detalle_venta as string
  }

  async function resumen(f: VentaFixture) {
    const { data, error } = await f.authenticated
      .rpc('rf_resumen_descuentos', PERIODO)
      .single<Record<string, number>>()
    expect(error).toBeNull()
    return data
  }

  it('suma lo descontado, cuenta una sola vez la prenda cambiada y saca la devuelta', async () => {
    const f = await ventaFixture('Descuentos', 4)
    const ajeno = await ventaFixture('DescuentosAjeno', 1)
    tenants.push(f.tenantId, ajeno.tenantId)

    const { data: idRegla, error: errRegla } = await f.authenticated.rpc('sp_create_regla_precio', {
      p_nombre: 'Efectivo 10%',
      p_tipo_regla: 'descuento',
      p_tipo_valor: 'porcentaje',
      p_valor: 0.1,
      p_alcance: 'global',
    })
    expect(errRegla).toBeNull()

    const { error: errVenta } = await venderContado(f, { items: [f.items[0]] })
    expect(errVenta).toBeNull()
    const cambiada = await venderConDescuento(f, f.items[1], idRegla)
    const devuelta = await venderConDescuento(f, f.items[2], idRegla)

    expect(await resumen(f)).toEqual({
      prendas: 3,
      prendas_con_descuento: 2,
      a_precio_lista: PRECIO * 3,
      descuento: DESCUENTO * 2,
      vendido: PRECIO * 3 - DESCUENTO * 2,
      recargo: 0,
    })

    const { error: errCambio } = await f.authenticated.rpc('sp_registrar_cambio', {
      p_id_detalle_original: cambiada,
      p_id_item_entregado: f.items[3],
      p_medio_cobro: 'efectivo',
      p_id_cuenta_destino: f.idCuenta,
    })
    expect(errCambio).toBeNull()
    const { error: errDev } = await f.authenticated.rpc('sp_registrar_devolucion_cliente', {
      p_id_detalle_venta: devuelta,
      p_id_cuenta_reintegro: f.idCuenta,
      p_medio_reintegro: 'efectivo',
    })
    expect(errDev).toBeNull()

    expect(await resumen(f)).toMatchObject({
      prendas: 2,
      prendas_con_descuento: 1,
      a_precio_lista: PRECIO * 2,
      descuento: DESCUENTO,
    })

    const { data: porRegla } = await f.authenticated.rpc('rf_descuentos_por_regla', PERIODO)
    expect(porRegla).toEqual([
      { id_regla: idRegla, nombre: 'Efectivo 10%', prendas: 1, monto: DESCUENTO },
    ])

    const { data: lineas } = await f.authenticated
      .from('v_linea_venta_descuento')
      .select('id_detalle_venta')
      .contains('ids_descuentos', [idRegla])
    expect(lineas).toEqual([{ id_detalle_venta: cambiada }])

    expect(await resumen(ajeno)).toMatchObject({ prendas: 0, descuento: 0 })
  }, 60000)
})
