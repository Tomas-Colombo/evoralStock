import { afterAll, describe, expect, it } from 'vitest'
import { createServiceRoleTestClient } from '@/lib/dal/supabase-test'
import { hasTestDb } from './_helpers'
import { PRECIO, venderContado, ventaFixture, type VentaFixture } from './_fixtures-ventas'

const PERIODO = { p_desde: '2000-01-01T00:00:00Z', p_hasta_exclusivo: '2100-01-01T00:00:00Z' }

describe.skipIf(!hasTestDb)('listado de devoluciones y cambios (00199)', () => {
  const sr = createServiceRoleTestClient()
  const tenants: string[] = []

  afterAll(async () => {
    for (const t of tenants) await sr.rpc('sp_borrar_tenant', { p_id: t })
  }, 60000)

  async function vender(f: VentaFixture, idItem: string): Promise<string> {
    const { data: idVenta, error } = await venderContado(f, { items: [idItem] })
    expect(error).toBeNull()
    const { data } = await sr
      .from('detalle_venta')
      .select('id_detalle_venta')
      .eq('id_venta', idVenta)
      .single()
    return data!.id_detalle_venta
  }

  it('junta la devolución fallada y el cambio, con sus montos, y no los muestra a otro tenant', async () => {
    const f = await ventaFixture('ListadoDevCambios', 3)
    const ajeno = await ventaFixture('ListadoDevAjeno', 1)
    tenants.push(f.tenantId, ajeno.tenantId)

    const devuelto = await vender(f, f.items[0])
    const { error: errDev } = await f.authenticated.rpc('sp_registrar_devolucion_cliente', {
      p_id_detalle_venta: devuelto,
      p_motivo: 'Costura abierta',
      p_id_cuenta_reintegro: f.idCuenta,
      p_medio_reintegro: 'efectivo',
      p_estado_destino: 'devuelto_cliente',
    })
    expect(errDev).toBeNull()

    const cambiado = await vender(f, f.items[1])
    const { error: errCambio } = await f.authenticated.rpc('sp_registrar_cambio', {
      p_id_detalle_original: cambiado,
      p_id_item_entregado: f.items[2],
      p_motivo: 'Le quedó chica',
    })
    expect(errCambio).toBeNull()

    const { data: filas, error } = await f.authenticated
      .from('v_devolucion_cambio')
      .select('tipo, motivo, para_revisar, producto_entregado, reintegrado, diferencia_cobrada')
      .order('tipo')
    expect(error).toBeNull()
    expect(filas).toHaveLength(2)
    expect(filas![0]).toMatchObject({
      tipo: 'cambio',
      motivo: 'Le quedó chica',
      para_revisar: false,
      reintegrado: 0,
      diferencia_cobrada: 0,
    })
    expect(filas![0].producto_entregado).not.toBeNull()
    expect(filas![1]).toMatchObject({
      tipo: 'devolucion',
      motivo: 'Costura abierta',
      para_revisar: true,
      producto_entregado: null,
      reintegrado: PRECIO,
    })

    const { data: resumen } = await f.authenticated
      .rpc('rf_resumen_devoluciones_cambios', PERIODO)
      .single<Record<string, number>>()
    expect(resumen).toEqual({
      devoluciones: 1,
      cambios: 1,
      reintegrado: PRECIO,
      diferencia_cobrada: 0,
    })

    // El comodín tipeado se busca literal: no trae todo.
    const { data: conComodin } = await f.authenticated
      .rpc('rf_resumen_devoluciones_cambios', { ...PERIODO, p_busqueda: '%' })
      .single<Record<string, number>>()
    expect(conComodin).toMatchObject({ devoluciones: 0, cambios: 0 })

    const { data: filasAjenas, error: errAjeno } = await ajeno.authenticated
      .from('v_devolucion_cambio')
      .select('id_movimiento')
    expect(errAjeno).toBeNull()
    expect(filasAjenas).toEqual([])
  }, 60000)
})
