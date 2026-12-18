import { describe, expect, test } from 'vitest'
import { createServiceRoleTestClient } from '@/lib/dal/supabase-test'
import { hoyISO } from '@/lib/utils/hoy'
import { createTenantWithUser, hasTestDb, signInAs, unwrapFixture, withScopedTenant } from './_helpers'

const ZONA_BA = 'America/Argentina/Buenos_Aires'

interface ResultadosRow {
  ventas_brutas: number
  anulaciones: number
  devoluciones: number
  ventas_netas: number
  costo_mercaderia: number | null
  ganancia_sobre_ventas: number | null
  bajas_inventario: number | null
  ganancia_despues_de_costos: number | null
  ganancia_final: number | null
}

interface PosicionRow {
  capital_propio: number
  devueltos_clientes: number
}

async function resultadosDe(
  client: Awaited<ReturnType<typeof signInAs>>,
  p_desde: string,
  p_hasta: string,
): Promise<ResultadosRow> {
  const { data, error } = await client.rpc('rf_finanzas_resultados', { p_desde, p_hasta }).single()
  expect(error).toBeNull()
  return data as unknown as ResultadosRow
}

async function posicionDe(client: Awaited<ReturnType<typeof signInAs>>): Promise<PosicionRow> {
  const { data, error } = await client.rpc('rf_finanzas_posicion').single()
  expect(error).toBeNull()
  return data as unknown as PosicionRow
}

function rangoMesBA(offsetMeses = 0) {
  const hoyStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA_BA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
  const [y0, m0] = hoyStr.split('-').map(Number)
  const totalMeses = y0 * 12 + (m0 - 1) + offsetMeses
  const y = Math.floor(totalMeses / 12)
  const m = (totalMeses % 12) + 1
  const mm = String(m).padStart(2, '0')
  const ultimoDia = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return {
    desde: `${y}-${mm}-01`,
    hasta: `${y}-${mm}-${String(ultimoDia).padStart(2, '0')}`,
    mitadIso: `${y}-${mm}-15T12:00:00-03:00`,
  }
}

async function crearBaseGolden(prefix: string) {
  const user = await createTenantWithUser(prefix)
  const authenticated = await signInAs(user)
  const sr = user.serviceRole

  const cat = unwrapFixture(
    'categoria',
    await sr
      .from('categoria')
      .insert({ id_tenant: user.tenantId, nombre: withScopedTenant('cat') })
      .select('id_categoria')
      .single(),
  )

  const cuenta = unwrapFixture(
    'cuenta_destino',
    await sr
      .from('cuenta_destino')
      .insert({
        id_tenant: user.tenantId,
        nombre: 'Caja',
        tipo: 'efectivo',
        es_predeterminada: true,
      })
      .select('id_cuenta_destino')
      .single(),
  )

  const cliente = unwrapFixture(
    'cliente',
    await sr
      .from('cliente')
      .insert({ id_tenant: user.tenantId, nombre: 'Ana', apellido: 'Golden' })
      .select('id_cliente')
      .single(),
  )

  async function crearProductoConStock(nombre: string, precio: number, costo: number, cantidad: number) {
    const prod = unwrapFixture(
      `producto ${nombre}`,
      await sr
        .from('producto')
        .insert({
          id_tenant: user.tenantId,
          id_categoria: cat.id_categoria,
          nombre: withScopedTenant(nombre),
          precio_venta: precio,
          precio_venta_resuelto_at: new Date().toISOString(),
        })
        .select('id_producto')
        .single(),
    )
    const { error } = await authenticated.rpc('sp_crear_stock_directo', {
      p_id_producto: prod.id_producto,
      p_costo: costo,
      p_tipo_ingreso: 'compra',
      p_items: [{ talle: null, cantidad }],
    })
    expect(error).toBeNull()
    const { data: items, error: errItems } = await sr
      .from('item_producto')
      .select('id_item')
      .eq('id_producto', prod.id_producto)
      .eq('estado_item', 'disponible')
      .order('created_at')
    expect(errItems).toBeNull()
    return items!.map((i) => i.id_item as string)
  }

  async function venderEfectivo(items: string[], total: number) {
    const { data, error } = await authenticated.rpc('sp_registrar_venta', {
      p_lineas: items.map((id_item) => ({ id_item, descuentos: [] })),
      p_forma_pago: 'efectivo',
      p_id_cliente: cliente.id_cliente,
      p_pagos: [{ medio: 'efectivo', id_cuenta_destino: cuenta.id_cuenta_destino, monto: total }],
    })
    expect(error).toBeNull()
    return data as string
  }

  return {
    ...user,
    authenticated,
    idCuenta: cuenta.id_cuenta_destino as string,
    idCliente: cliente.id_cliente as string,
    crearProductoConStock,
    venderEfectivo,
  }
}

async function habilitarModuloRevendedoras(tenantId: string) {
  const sr = createServiceRoleTestClient()
  const { data: mod, error: modErr } = await sr
    .from('modulo')
    .select('id_modulo')
    .eq('codigo', 'revendedoras')
    .single()
  expect(modErr).toBeNull()
  const { error } = await sr
    .from('tenant_modulo')
    .upsert({ id_tenant: tenantId, id_modulo: mod!.id_modulo, habilitado: true })
  expect(error).toBeNull()
}

describe.skipIf(!hasTestDb)('REQ-DEV-05 — Finanzas de devoluciones y anulaciones', () => {
  test('G1: venta con devolución previa y luego anulación (mismo mes)', async () => {
    const f = await crearBaseGolden('GoldenG1')
    const [campera] = await f.crearProductoConStock('Campera', 30_000, 10_000, 1)
    const [jean] = await f.crearProductoConStock('Jean', 24_000, 8_000, 1)

    const idVentaAna = await f.venderEfectivo([campera, jean], 54_000)
    const detCampera = unwrapFixture(
      'detCampera',
      await f.serviceRole
        .from('detalle_venta')
        .select('id_detalle_venta')
        .eq('id_venta', idVentaAna)
        .eq('id_item', campera)
        .single(),
    )

    const { error: errDev } = await f.authenticated.rpc('sp_registrar_devolucion_cliente', {
      p_id_detalle_venta: detCampera.id_detalle_venta,
      p_id_cuenta_reintegro: f.idCuenta,
      p_medio_reintegro: 'efectivo',
    })
    expect(errDev).toBeNull()

    await f.venderEfectivo([campera], 30_000)

    const { error: errAnul } = await f.authenticated.rpc('sp_anular_venta', {
      p_id_venta: idVentaAna,
      p_motivo: 'G1',
    })
    expect(errAnul).toBeNull()

    const mes = rangoMesBA(0)
    const res = await resultadosDe(f.authenticated, mes.desde, mes.hasta)

    expect(res.ventas_brutas).toBe(84_000)
    expect(res.anulaciones).toBe(24_000)
    expect(res.devoluciones).toBe(30_000)
    expect(res.ventas_netas).toBe(30_000)
    expect(res.costo_mercaderia).toBe(10_000)
    expect(res.ganancia_sobre_ventas).toBe(20_000)
  })

  test('G2: venta con cambio previo y luego anulación (local)', async () => {
    const f = await crearBaseGolden('GoldenG2')
    const [c1, c2] = await f.crearProductoConStock('Campera', 30_000, 10_000, 2)

    const idVentaAna = await f.venderEfectivo([c1], 30_000)
    const detC1 = unwrapFixture(
      'detC1',
      await f.serviceRole
        .from('detalle_venta')
        .select('id_detalle_venta')
        .eq('id_venta', idVentaAna)
        .single(),
    )

    const { error: errCam } = await f.authenticated.rpc('sp_registrar_cambio', {
      p_id_detalle_original: detC1.id_detalle_venta,
      p_id_item_entregado: c2,
    })
    expect(errCam).toBeNull()

    await f.venderEfectivo([c1], 30_000)

    const { error: errAnul } = await f.authenticated.rpc('sp_anular_venta', {
      p_id_venta: idVentaAna,
      p_motivo: 'G2',
    })
    expect(errAnul).toBeNull()

    const mes = rangoMesBA(0)
    const res = await resultadosDe(f.authenticated, mes.desde, mes.hasta)

    expect(res.ventas_netas).toBe(30_000)
    expect(res.costo_mercaderia).toBe(10_000)
    expect(res.ganancia_sobre_ventas).toBe(20_000)
  })

  test('G3: anular venta de revendedora con cambio previo y consignación cerrada', async () => {
    const f = await crearBaseGolden('GoldenG3')
    await habilitarModuloRevendedoras(f.tenantId)
    const [a1, a2] = await f.crearProductoConStock('Anillo', 3_000, 1_000, 2)

    const { data: idRev } = await f.authenticated.rpc('sp_crear_revendedora', {
      p_nombre: 'Clara',
      p_apellido: 'G3',
    })
    const { data: k1 } = await f.authenticated.rpc('sp_crear_consignacion_revendedora_con_items', {
      p_id_revendedora: idRev,
      p_items: [a1, a2],
      p_periodo_desde: hoyISO(),
    })
    await f.authenticated.rpc('sp_confirmar_consignacion_revendedora', {
      p_id_consignacion_revendedora: k1,
    })

    const { data: idVentaClara, error: errV } = await f.authenticated.rpc('sp_registrar_venta', {
      p_lineas: [{ id_item: a1 }],
      p_canal: 'revendedora',
      p_id_revendedora: idRev,
    })
    expect(errV).toBeNull()

    const detA1 = unwrapFixture(
      'detA1',
      await f.serviceRole
        .from('detalle_venta')
        .select('id_detalle_venta')
        .eq('id_venta', idVentaClara)
        .single(),
    )

    const { error: errCam } = await f.authenticated.rpc('sp_registrar_cambio', {
      p_id_detalle_original: detA1.id_detalle_venta,
      p_id_item_entregado: a2,
    })
    expect(errCam).toBeNull()

    await f.authenticated.rpc('sp_registrar_devolucion_revendedora', {
      p_id_consignacion_revendedora: k1,
      p_items: [a1],
    })

    await f.venderEfectivo([a1], 3_000)

    await f.authenticated.rpc('sp_cerrar_consignacion_revendedora', { p_id_consignacion_revendedora: k1 })
    const { error: errAnul } = await f.authenticated.rpc('sp_anular_venta', {
      p_id_venta: idVentaClara,
      p_motivo: 'G3',
    })
    expect(errAnul).toBeNull()

    const mes = rangoMesBA(0)
    const res = await resultadosDe(f.authenticated, mes.desde, mes.hasta)

    expect(res.ventas_netas).toBe(3_000)
    expect(res.costo_mercaderia).toBe(1_000)
    expect(res.ganancia_sobre_ventas).toBe(2_000)
  })

  test('G5: devolución de prenda fallada y baja vs reposición (resultados y posición)', async () => {
    const mes = rangoMesBA(0)

    // Caso 3a: devolución fallada -> baja
    const f1 = await crearBaseGolden('GoldenG5a')
    const [campera1] = await f1.crearProductoConStock('Campera', 30_000, 10_000, 1)
    const idV1 = await f1.venderEfectivo([campera1], 30_000)
    const det1 = unwrapFixture(
      'det1',
      await f1.serviceRole.from('detalle_venta').select('id_detalle_venta').eq('id_venta', idV1).single(),
    )

    await f1.authenticated.rpc('sp_registrar_devolucion_cliente', {
      p_id_detalle_venta: det1.id_detalle_venta,
      p_id_cuenta_reintegro: f1.idCuenta,
      p_medio_reintegro: 'efectivo',
      p_estado_destino: 'devuelto_cliente',
    })

    const res2 = await resultadosDe(f1.authenticated, mes.desde, mes.hasta)
    const pos2 = await posicionDe(f1.authenticated)
    expect(res2.ventas_netas).toBe(0)
    expect(res2.costo_mercaderia).toBe(0)
    expect(res2.bajas_inventario).toBe(0)
    expect(res2.ganancia_despues_de_costos).toBe(0)
    expect(pos2.capital_propio).toBe(0)
    expect(pos2.devueltos_clientes).toBe(10_000)

    const { error: errBaja } = await f1.authenticated.rpc('sp_transicion_item_producto', {
      p_id_item: campera1,
      p_estado_hasta: 'baja',
      p_tipo_movimiento: 'baja',
    })
    expect(errBaja).toBeNull()

    const res3a = await resultadosDe(f1.authenticated, mes.desde, mes.hasta)
    const pos3a = await posicionDe(f1.authenticated)
    expect(res3a.bajas_inventario).toBe(10_000)
    expect(res3a.ganancia_despues_de_costos).toBe(-10_000)
    expect(pos3a.capital_propio).toBe(0)
    expect(pos3a.devueltos_clientes).toBe(0)

    // Caso 3b: se repone a disponible
    const f2 = await crearBaseGolden('GoldenG5b')
    const [campera2] = await f2.crearProductoConStock('Campera', 30_000, 10_000, 1)
    const idV2 = await f2.venderEfectivo([campera2], 30_000)
    const det2 = unwrapFixture(
      'det2',
      await f2.serviceRole.from('detalle_venta').select('id_detalle_venta').eq('id_venta', idV2).single(),
    )
    await f2.authenticated.rpc('sp_registrar_devolucion_cliente', {
      p_id_detalle_venta: det2.id_detalle_venta,
      p_id_cuenta_reintegro: f2.idCuenta,
      p_medio_reintegro: 'efectivo',
      p_estado_destino: 'devuelto_cliente',
    })
    const { error: errRep } = await f2.authenticated.rpc('sp_transicion_item_producto', {
      p_id_item: campera2,
      p_estado_hasta: 'disponible',
      p_tipo_movimiento: 'ajuste',
    })
    expect(errRep).toBeNull()

    const res3b = await resultadosDe(f2.authenticated, mes.desde, mes.hasta)
    const pos3b = await posicionDe(f2.authenticated)
    expect(res3b.bajas_inventario).toBe(0)
    expect(res3b.ganancia_despues_de_costos).toBe(0)
    expect(pos3b.capital_propio).toBe(10_000)
    expect(pos3b.devueltos_clientes).toBe(0)
  })

  test('G6: cambio por falla en local y luego baja de la prenda fallada', async () => {
    const f = await crearBaseGolden('GoldenG6')
    const [c1, c2] = await f.crearProductoConStock('Campera', 30_000, 10_000, 2)
    const idVenta = await f.venderEfectivo([c1], 30_000)
    const det = unwrapFixture(
      'det',
      await f.serviceRole.from('detalle_venta').select('id_detalle_venta').eq('id_venta', idVenta).single(),
    )

    await f.authenticated.rpc('sp_registrar_cambio', {
      p_id_detalle_original: det.id_detalle_venta,
      p_id_item_entregado: c2,
      p_estado_original: 'devuelto_cliente',
    })

    const mes = rangoMesBA(0)
    const res2 = await resultadosDe(f.authenticated, mes.desde, mes.hasta)
    expect(res2.ventas_netas).toBe(30_000)
    expect(res2.costo_mercaderia).toBe(10_000)
    expect(res2.ganancia_sobre_ventas).toBe(20_000)
    expect(res2.bajas_inventario).toBe(0)
    expect(res2.ganancia_despues_de_costos).toBe(20_000)

    await f.authenticated.rpc('sp_transicion_item_producto', {
      p_id_item: c1,
      p_estado_hasta: 'baja',
      p_tipo_movimiento: 'baja',
    })

    const res3 = await resultadosDe(f.authenticated, mes.desde, mes.hasta)
    expect(res3.bajas_inventario).toBe(10_000)
    expect(res3.ganancia_despues_de_costos).toBe(10_000)
  })

  test('G7 (N1): G1 repartido en dos meses (anulación en mes 2)', async () => {
    const f = await crearBaseGolden('GoldenG7')
    const [campera] = await f.crearProductoConStock('Campera', 30_000, 10_000, 1)
    const [jean] = await f.crearProductoConStock('Jean', 24_000, 8_000, 1)

    const idVentaAna = await f.venderEfectivo([campera, jean], 54_000)
    const detCampera = unwrapFixture(
      'detCampera',
      await f.serviceRole
        .from('detalle_venta')
        .select('id_detalle_venta')
        .eq('id_venta', idVentaAna)
        .eq('id_item', campera)
        .single(),
    )
    await f.authenticated.rpc('sp_registrar_devolucion_cliente', {
      p_id_detalle_venta: detCampera.id_detalle_venta,
      p_id_cuenta_reintegro: f.idCuenta,
      p_medio_reintegro: 'efectivo',
    })
    await f.venderEfectivo([campera], 30_000)
    await f.authenticated.rpc('sp_anular_venta', { p_id_venta: idVentaAna, p_motivo: 'G7' })

    const mes1 = rangoMesBA(0)
    const mes2 = rangoMesBA(1)
    const { error: errMove } = await f.serviceRole
      .from('venta')
      .update({ fecha_anulacion: mes2.mitadIso })
      .eq('id_venta', idVentaAna)
    expect(errMove).toBeNull()

    const res1 = await resultadosDe(f.authenticated, mes1.desde, mes1.hasta)
    expect(res1.ventas_brutas).toBe(84_000)
    expect(res1.anulaciones).toBe(0)
    expect(res1.devoluciones).toBe(30_000)
    expect(res1.ventas_netas).toBe(54_000)
    expect(res1.costo_mercaderia).toBe(18_000)
    expect(res1.ganancia_sobre_ventas).toBe(36_000)

    const res2 = await resultadosDe(f.authenticated, mes2.desde, mes2.hasta)
    expect(res2.ventas_brutas).toBe(0)
    expect(res2.anulaciones).toBe(24_000)
    expect(res2.devoluciones).toBe(0)
    expect(res2.ventas_netas).toBe(-24_000)
    expect(res2.costo_mercaderia).toBe(-8_000)
    expect(res2.ganancia_sobre_ventas).toBe(-16_000)
  })

  test('REQ-DEV-05 N2: venta anulada sin devoluciones ni cambios mantiene cifras actuales', async () => {
    const f = await crearBaseGolden('Req05N2')
    const [campera] = await f.crearProductoConStock('Campera', 30_000, 10_000, 1)
    const idVenta = await f.venderEfectivo([campera], 30_000)
    await f.authenticated.rpc('sp_anular_venta', { p_id_venta: idVenta })

    const mes = rangoMesBA(0)
    const res = await resultadosDe(f.authenticated, mes.desde, mes.hasta)
    expect(res.ventas_brutas).toBe(30_000)
    expect(res.anulaciones).toBe(30_000)
    expect(res.ventas_netas).toBe(0)
    expect(res.costo_mercaderia).toBe(0)
    expect(res.ganancia_sobre_ventas).toBe(0)
  })

  test('REQ-DEV-05 N3: cambio con diferencia cobrada y después anulación → ventas_netas 0 y costo_mercaderia 0', async () => {
    const f = await crearBaseGolden('Req05N3')
    const [jean] = await f.crearProductoConStock('Jean', 24_000, 8_000, 1)
    const [campera] = await f.crearProductoConStock('Campera', 30_000, 10_000, 1)

    const idVenta = await f.venderEfectivo([jean], 24_000)
    const det = unwrapFixture(
      'det',
      await f.serviceRole.from('detalle_venta').select('id_detalle_venta').eq('id_venta', idVenta).single(),
    )

    const { error: errCam } = await f.authenticated.rpc('sp_registrar_cambio', {
      p_id_detalle_original: det.id_detalle_venta,
      p_id_item_entregado: campera,
      p_medio_cobro: 'efectivo',
      p_id_cuenta_destino: f.idCuenta,
    })
    expect(errCam).toBeNull()

    const { error: errAnul } = await f.authenticated.rpc('sp_anular_venta', { p_id_venta: idVenta })
    expect(errAnul).toBeNull()

    const mes = rangoMesBA(0)
    const res = await resultadosDe(f.authenticated, mes.desde, mes.hasta)
    expect(res.ventas_brutas).toBe(30_000)
    expect(res.anulaciones).toBe(30_000)
    expect(res.ventas_netas).toBe(0)
    expect(res.costo_mercaderia).toBe(0)
    expect(res.ganancia_sobre_ventas).toBe(0)
  })

  test('REQ-DEV-05 N4: operador con reportes.ver y sin ver_costos ve costos/ganancias en null y anulaciones corregidas', async () => {
    const f = await crearBaseGolden('Req05N4')
    const [campera] = await f.crearProductoConStock('Campera', 30_000, 10_000, 1)
    const [jean] = await f.crearProductoConStock('Jean', 24_000, 8_000, 1)

    const idVentaAna = await f.venderEfectivo([campera, jean], 54_000)
    const detCampera = unwrapFixture(
      'detCampera',
      await f.serviceRole
        .from('detalle_venta')
        .select('id_detalle_venta')
        .eq('id_venta', idVentaAna)
        .eq('id_item', campera)
        .single(),
    )
    await f.authenticated.rpc('sp_registrar_devolucion_cliente', {
      p_id_detalle_venta: detCampera.id_detalle_venta,
      p_id_cuenta_reintegro: f.idCuenta,
      p_medio_reintegro: 'efectivo',
    })
    await f.venderEfectivo([campera], 30_000)
    await f.authenticated.rpc('sp_anular_venta', { p_id_venta: idVentaAna })

    const rolSinCostos = unwrapFixture(
      'rol sin costos',
      await f.serviceRole
        .from('rol')
        .insert({
          id_tenant: f.tenantId,
          nombre: withScopedTenant('RepSinCostos'),
          permisos: { reportes: ['ver'] },
        })
        .select('id_rol')
        .single(),
    )
    const email = `${withScopedTenant('rep_nocost')}@example.com`
    const password = 'Fixture-Password-1!'
    const { data: authU, error: errAuth } = await f.serviceRole.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    })
    expect(errAuth).toBeNull()
    unwrapFixture(
      'usuario sin costos',
      await f.serviceRole
        .from('usuario')
        .insert({
          id_usuario: authU.user!.id,
          id_tenant: f.tenantId,
          email,
          nombre_completo: 'Sin Costos',
          id_rol: rolSinCostos.id_rol,
        })
        .select('id_usuario')
        .single(),
    )
    const opSinCostos = await signInAs({ email, password })

    const mes = rangoMesBA(0)
    const res = await resultadosDe(opSinCostos, mes.desde, mes.hasta)

    expect(res.anulaciones).toBe(24_000)
    expect(res.ventas_netas).toBe(30_000)
    expect(res.costo_mercaderia).toBeNull()
    expect(res.ganancia_sobre_ventas).toBeNull()
    expect(res.bajas_inventario).toBeNull()
    expect(res.ganancia_despues_de_costos).toBeNull()
    expect(res.ganancia_final).toBeNull()
  })
})
