import { describe, expect, it, vi } from 'vitest'
import { createServiceRoleTestClient } from '@/lib/dal/supabase-test'
import { createTenantWithUser, hasTestDb, signInAs, unwrapFixture, withScopedTenant } from './_helpers'
import { habilitarPaqueteConsignacion } from './_fixtures-ventas'

let currentClient: Awaited<ReturnType<typeof signInAs>>

vi.mock('@/lib/dal/supabase', () => ({
  createServerClient: async () => currentClient,
}))

const {
  getContextoCorreccionProducto,
  getAvisosCorreccionProducto,
  getAvisosCorreccionIngresoProducto,
  getUltimasCorreccionesIngreso,
} = await import('@/lib/dal/inventario/correccion-costo')

const {
  listIngresosConResumen,
  listIngresosDeProveedor,
  getIngreso,
} = await import('@/lib/dal/inventario/ingreso')

describe.skipIf(!hasTestDb)('Slice 2b — Lecturas DAL de corrección de costo contra DB local', () => {
  const serviceRole = createServiceRoleTestClient()

  async function setupBase(prefix: string) {
    const fixture = await createTenantWithUser(withScopedTenant(prefix))
    const authAdmin = await signInAs(fixture)
    await habilitarPaqueteConsignacion(fixture)

    const cuenta = unwrapFixture(
      'cuenta_destino insert',
      await serviceRole
        .from('cuenta_destino')
        .insert({
          id_tenant: fixture.tenantId,
          nombre: 'Caja',
          tipo: 'efectivo',
          activo: true,
          es_predeterminada: true,
        })
        .select('id_cuenta_destino')
        .single(),
    )

    const categoria = unwrapFixture(
      'categoria insert',
      await serviceRole
        .from('categoria')
        .insert({ id_tenant: fixture.tenantId, nombre: 'Indumentaria', talles: ['S', 'M', 'L'] })
        .select('id_categoria')
        .single(),
    )

    await authAdmin.rpc('sp_create_regla_precio', {
      p_nombre: 'Margen 200%',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 2.0,
      p_alcance: 'global',
    })

    const provCompra = unwrapFixture(
      'prov compra',
      await serviceRole
        .from('proveedor')
        .insert({ id_tenant: fixture.tenantId, nombre: 'Prov Compra', tipo: 'mayorista' })
        .select('id_proveedor')
        .single(),
    )

    const provConsig = unwrapFixture(
      'prov consig',
      await serviceRole
        .from('proveedor')
        .insert({ id_tenant: fixture.tenantId, nombre: 'Prov Consig', tipo: 'consignatario' })
        .select('id_proveedor')
        .single(),
    )

    return {
      ...fixture,
      authAdmin,
      idCuenta: cuenta.id_cuenta_destino as string,
      idCategoria: categoria.id_categoria as string,
      idProvCompra: provCompra.id_proveedor as string,
      idProvConsig: provConsig.id_proveedor as string,
    }
  }

  async function crearIngresoConfirmado(opts: {
    tenantId: string
    authAdmin: Awaited<ReturnType<typeof signInAs>>
    idProducto: string
    idProveedor: string
    tipoIngreso: 'compra' | 'consignacion'
    lineas: Array<{ talle: string; cantidad: number; costoUnitario: number }>
    fecha?: string
  }) {
    const ing = unwrapFixture(
      'ingreso insert',
      await serviceRole
        .from('ingreso_mercaderia')
        .insert({
          id_tenant: opts.tenantId,
          id_proveedor: opts.idProveedor,
          tipo_ingreso: opts.tipoIngreso,
          confirmado: false,
          ...(opts.fecha ? { fecha: opts.fecha } : {}),
        })
        .select('id_ingreso')
        .single(),
    )

    const detalles: string[] = []
    for (const l of opts.lineas) {
      const det = unwrapFixture(
        'detalle insert',
        await serviceRole
          .from('ingreso_mercaderia_detalle')
          .insert({
            id_tenant: opts.tenantId,
            id_ingreso: ing.id_ingreso,
            id_producto: opts.idProducto,
            cantidad: l.cantidad,
            talle: l.talle,
          })
          .select('id_detalle')
          .single(),
      )
      detalles.push(det.id_detalle as string)

      unwrapFixture(
        'ingreso_detalle_costo insert',
        await serviceRole
          .from('ingreso_detalle_costo')
          .insert({
            id_detalle: det.id_detalle,
            id_tenant: opts.tenantId,
            costo_unitario: l.costoUnitario,
          })
          .select('id_detalle')
          .single(),
      )
    }

    const { error } = await opts.authAdmin.rpc('sp_confirmar_ingreso', { p_id_ingreso: ing.id_ingreso })
    expect(error).toBeNull()

    return { idIngreso: ing.id_ingreso as string, detalles }
  }

  it('getContextoCorreccionProducto: devuelve el producto propio y null para un producto de OTRO tenant', async () => {
    const tA = await setupBase('lec-ctx-a')
    const tB = await setupBase('lec-ctx-b')

    const { data: idProdA } = await tA.authAdmin.rpc('sp_create_producto', {
      p_id_categoria: tA.idCategoria,
      p_nombre: 'Prod A',
      p_sku: `SKU-LA-${Date.now()}`,
    })
    await tA.authAdmin.rpc('sp_set_costo_producto', {
      p_id_producto: idProdA,
      p_costo: 5000,
      p_moneda: 'ARS',
    })

    currentClient = tA.authAdmin
    const propio = await getContextoCorreccionProducto(idProdA)
    expect(propio?.idProducto).toBe(idProdA)
    expect(propio?.vigente?.costo).toBe(5000)

    currentClient = tB.authAdmin
    const ajeno = await getContextoCorreccionProducto(idProdA)
    expect(ajeno).toBeNull()
  })

  it('getAvisosCorreccionIngresoProducto: línea ya corregida devuelve el último costo corregido (no el original)', async () => {
    const t = await setupBase('lec-ult-corr')
    const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
      p_id_categoria: t.idCategoria,
      p_nombre: 'Prod Corregido',
      p_sku: `SKU-LC-${Date.now()}`,
    })

    const { idIngreso, detalles } = await crearIngresoConfirmado({
      tenantId: t.tenantId,
      authAdmin: t.authAdmin,
      idProducto: idProd,
      idProveedor: t.idProvCompra,
      tipoIngreso: 'compra',
      lineas: [{ talle: 'M', cantidad: 3, costoUnitario: 5000 }],
    })

    const resCorr = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
      p_id_ingreso: idIngreso,
      p_id_producto: idProd,
      p_costo: 4000,
      p_motivo: 'primera correccion',
    })
    expect(resCorr.error).toBeNull()

    currentClient = t.authAdmin
    const avisos = await getAvisosCorreccionIngresoProducto(idIngreso, idProd)
    expect(avisos?.costoActual).toBe(4000)

    const ultimas = await getUltimasCorreccionesIngreso(detalles)
    expect(ultimas.get(detalles[0])?.costoNuevo).toBe(4000)
    expect(ultimas.get(detalles[0])?.motivo).toBe('primera correccion')
  })

  it('getAvisosCorreccionIngresoProducto: conteos coinciden con el SP en G2, G3, G6 y consignación', async () => {
    const t = await setupBase('lec-conteos')
    currentClient = t.authAdmin

    // G2 + G3: compra
    const { data: prodG2 } = await t.authAdmin.rpc('sp_create_producto', {
      p_id_categoria: t.idCategoria,
      p_nombre: 'Remera G2',
      p_sku: `SKU-LG2-${Date.now()}`,
    })
    const { idIngreso: ingC, detalles: detC } = await crearIngresoConfirmado({
      tenantId: t.tenantId,
      authAdmin: t.authAdmin,
      idProducto: prodG2,
      idProveedor: t.idProvCompra,
      tipoIngreso: 'compra',
      lineas: [{ talle: 'M', cantidad: 10, costoUnitario: 5000 }],
      fecha: '2026-12-10T10:00:00Z',
    })
    await t.authAdmin.rpc('sp_recalcular_precio_venta', { p_id_producto: prodG2 })
    const { data: itemsC } = await serviceRole
      .from('item_producto')
      .select('id_item')
      .eq('id_ingreso_detalle', detC[0])
      .order('id_item')
    await t.authAdmin.rpc('sp_registrar_venta', {
      p_lineas: itemsC!.slice(0, 4).map((i) => ({ id_item: i.id_item, descuentos: [] })),
      p_forma_pago: 'efectivo',
      p_pagos: [{ medio: 'efectivo', id_cuenta_destino: t.idCuenta, monto: 60000 }],
    })

    const avisoG2 = await getAvisosCorreccionIngresoProducto(ingC, prodG2)
    const spG2 = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
      p_id_ingreso: ingC,
      p_id_producto: prodG2,
      p_costo: 4000,
    })
    expect(avisoG2?.unidadesACambiar).toBe(spG2.data.unidades_actualizadas)
    expect(avisoG2?.unidadesVendidas).toBe(spG2.data.unidades_vendidas)
    expect(avisoG2?.actualizaCostoProducto).toBe(spG2.data.costo_producto_actualizado)

    // G3: ingreso posterior → ingC pasa a viejo
    await crearIngresoConfirmado({
      tenantId: t.tenantId,
      authAdmin: t.authAdmin,
      idProducto: prodG2,
      idProveedor: t.idProvCompra,
      tipoIngreso: 'compra',
      lineas: [{ talle: 'M', cantidad: 5, costoUnitario: 4500 }],
      fecha: '2026-12-15T10:00:00Z',
    })
    const avisoG3 = await getAvisosCorreccionIngresoProducto(ingC, prodG2)
    const spG3 = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
      p_id_ingreso: ingC,
      p_id_producto: prodG2,
      p_costo: 4200,
    })
    expect(avisoG3?.unidadesACambiar).toBe(spG3.data.unidades_actualizadas)
    expect(avisoG3?.actualizaCostoProducto).toBe(spG3.data.costo_producto_actualizado)

    // G6: talles
    const { data: prodG6 } = await t.authAdmin.rpc('sp_create_producto', {
      p_id_categoria: t.idCategoria,
      p_nombre: 'Remera G6',
      p_sku: `SKU-LG6-${Date.now()}`,
    })
    const { idIngreso: ingF } = await crearIngresoConfirmado({
      tenantId: t.tenantId,
      authAdmin: t.authAdmin,
      idProducto: prodG6,
      idProveedor: t.idProvCompra,
      tipoIngreso: 'compra',
      lineas: [
        { talle: 'S', cantidad: 3, costoUnitario: 5000 },
        { talle: 'M', cantidad: 4, costoUnitario: 5000 },
        { talle: 'L', cantidad: 2, costoUnitario: 5000 },
      ],
    })
    const avisoG6 = await getAvisosCorreccionIngresoProducto(ingF, prodG6)
    const spG6 = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
      p_id_ingreso: ingF,
      p_id_producto: prodG6,
      p_costo: 4000,
    })
    expect(avisoG6?.lineasEnIngreso).toBe(spG6.data.lineas_corregidas)
    expect(avisoG6?.unidadesACambiar).toBe(spG6.data.unidades_actualizadas)

    // Consignación
    const { data: prodCons } = await t.authAdmin.rpc('sp_create_producto', {
      p_id_categoria: t.idCategoria,
      p_nombre: 'Anillo Consig',
      p_sku: `SKU-LCONS-${Date.now()}`,
    })
    const { idIngreso: ingCons, detalles: detCons } = await crearIngresoConfirmado({
      tenantId: t.tenantId,
      authAdmin: t.authAdmin,
      idProducto: prodCons,
      idProveedor: t.idProvConsig,
      tipoIngreso: 'consignacion',
      lineas: [{ talle: 'M', cantidad: 5, costoUnitario: 1000 }],
    })
    await t.authAdmin.rpc('sp_recalcular_precio_venta', { p_id_producto: prodCons })
    const { data: itemsCons } = await serviceRole
      .from('item_producto')
      .select('id_item')
      .eq('id_ingreso_detalle', detCons[0])
      .limit(2)
    await t.authAdmin.rpc('sp_registrar_venta', {
      p_lineas: itemsCons!.map((i) => ({ id_item: i.id_item, descuentos: [] })),
      p_forma_pago: 'efectivo',
      p_pagos: [{ medio: 'efectivo', id_cuenta_destino: t.idCuenta, monto: 6000 }],
    })
    const avisoCons = await getAvisosCorreccionIngresoProducto(ingCons, prodCons)
    const spCons = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
      p_id_ingreso: ingCons,
      p_id_producto: prodCons,
      p_costo: 800,
    })
    expect(avisoCons?.unidadesACambiar).toBe(spCons.data.unidades_actualizadas)
    expect(avisoCons?.unidadesVendidas).toBe(spCons.data.unidades_vendidas)
  })

  it('getAvisosCorreccionProducto: producto con más de 1.000 unidades (1.050) devuelve el conteo exacto', async () => {
    const t = await setupBase('lec-1050')
    const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
      p_id_categoria: t.idCategoria,
      p_nombre: 'Prod Masivo',
      p_sku: `SKU-1050-${Date.now()}`,
    })
    await t.authAdmin.rpc('sp_set_costo_producto', {
      p_id_producto: idProd,
      p_costo: 1000,
      p_moneda: 'ARS',
    })

    // Insertar 1050 ítems de compra disponibles en 2 tandas para superar max_rows (1000)
    const total = 1050
    for (let offset = 0; offset < total; offset += 525) {
      const batch = Array.from({ length: 525 }, (_, i) => ({
        id_tenant: t.tenantId,
        id_producto: idProd,
        tipo_ingreso: 'compra',
        estado_item: 'disponible',
        talle: 'M',
        qr_code: `QR-1050-${offset + i}-${Date.now()}`,
      }))
      const { error } = await serviceRole.from('item_producto').insert(batch)
      expect(error).toBeNull()
    }

    currentClient = t.authAdmin
    const avisos = await getAvisosCorreccionProducto(idProd)
    expect(avisos?.unidadesACambiar).toBe(1050)
    expect(avisos?.unidadesVendidas).toBe(0)
    expect(avisos?.unidadesConsignacion).toBe(0)
  })

  it('getAvisosCorreccionIngresoProducto: G7 dólar ya revaluado (cotización ingreso 1.000, producto 1.200)', async () => {
    const t = await setupBase('lec-g7')
    await t.authAdmin.rpc('sp_set_cotizacion_manual', { p_valor: 1000, p_ip: '127.0.0.1' })

    const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
      p_id_categoria: t.idCategoria,
      p_nombre: 'Aros plata G7',
      p_sku: `SKU-LG7-${Date.now()}`,
    })

    const ing = unwrapFixture(
      'ingreso g7',
      await serviceRole
        .from('ingreso_mercaderia')
        .insert({
          id_tenant: t.tenantId,
          id_proveedor: t.idProvConsig,
          tipo_ingreso: 'consignacion',
          confirmado: false,
        })
        .select('id_ingreso')
        .single(),
    )
    const det = unwrapFixture(
      'detalle g7',
      await serviceRole
        .from('ingreso_mercaderia_detalle')
        .insert({
          id_tenant: t.tenantId,
          id_ingreso: ing.id_ingreso,
          id_producto: idProd,
          cantidad: 3,
          talle: 'M',
        })
        .select('id_detalle')
        .single(),
    )
    unwrapFixture(
      'costo g7',
      await serviceRole
        .from('ingreso_detalle_costo')
        .insert({
          id_detalle: det.id_detalle,
          id_tenant: t.tenantId,
          costo_unitario: 10000,
          costo_original_usd: 10,
          cotizacion_aplicada: 1000,
          cotizacion_fecha_valor: '2026-12-10',
        })
        .select('id_detalle')
        .single(),
    )
    await t.authAdmin.rpc('sp_confirmar_ingreso', { p_id_ingreso: ing.id_ingreso })

    // Revaluar a 1.200
    await t.authAdmin.rpc('sp_set_cotizacion_manual', { p_valor: 1200, p_ip: '127.0.0.1' })
    await t.authAdmin.rpc('sp_revaluar_costos_usd_vigentes', { p_ip: '127.0.0.1' })

    currentClient = t.authAdmin
    const avisos = await getAvisosCorreccionIngresoProducto(ing.id_ingreso, idProd)
    expect(avisos?.moneda).toBe('USD')
    expect(avisos?.costoActual).toBe(10)
    expect(avisos?.cotizacionIngreso).toBe(1000)
    expect(avisos?.cotizacionProducto).toBe(1200)
    expect(avisos?.actualizaCostoProducto).toBe(true)
  })

  it('listIngresosConResumen y listIngresosDeProveedor usan el último costo tras dos correcciones, igual que el detalle', async () => {
    const t = await setupBase('lec-totales-2corr')
    const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
      p_id_categoria: t.idCategoria,
      p_nombre: 'Prod Totales',
      p_sku: `SKU-LTOT-${Date.now()}`,
    })

    const { idIngreso, detalles } = await crearIngresoConfirmado({
      tenantId: t.tenantId,
      authAdmin: t.authAdmin,
      idProducto: idProd,
      idProveedor: t.idProvCompra,
      tipoIngreso: 'compra',
      lineas: [{ talle: 'M', cantidad: 3, costoUnitario: 5000 }],
    })

    // Dos correcciones: 5.000 → 4.000 → 3.500 (total esperado = 3 * 3.500 = 10.500)
    await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
      p_id_ingreso: idIngreso,
      p_id_producto: idProd,
      p_costo: 4000,
    })
    await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
      p_id_ingreso: idIngreso,
      p_id_producto: idProd,
      p_costo: 3500,
    })

    currentClient = t.authAdmin
    const [lista, delProveedor, detalle, ultimas] = await Promise.all([
      listIngresosConResumen(),
      listIngresosDeProveedor(t.idProvCompra),
      getIngreso(idIngreso),
      getUltimasCorreccionesIngreso(detalles),
    ])

    const rowLista = lista.rows.find((r) => r.id_ingreso === idIngreso)
    const rowProv = delProveedor.find((r) => r.id_ingreso === idIngreso)
    const totalDetalle = (detalle?.detalle ?? []).reduce(
      (acc, d) => acc + d.cantidad * (ultimas.get(d.id_detalle)?.costoNuevo ?? d.costo_unitario ?? 0),
      0,
    )

    expect(totalDetalle).toBe(10500)
    expect(rowLista?.total_costo).toBe(10500)
    expect(rowProv?.total_costo).toBe(10500)
  })
})
