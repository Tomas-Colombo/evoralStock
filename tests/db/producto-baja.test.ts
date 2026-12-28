import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'
import { createServiceRoleTestClient } from '@/lib/dal/supabase-test'
import { MAX_UNIDADES_OPERACION } from '@/lib/inventario/dominio/limites'
import { countProductosCostoUsdVigentes } from '@/lib/dal/precios/cotizacion'
import { hoyISO } from '@/lib/utils/hoy'
import {
  createTenantWithUser,
  hasTestDb,
  signInAs,
  unwrapFixture,
  withScopedTenant,
  type TenantFixture,
} from './_helpers'
import {
  COSTO,
  PRECIO,
  habilitarPaqueteConsignacion,
  ventaFixture,
} from './_fixtures-ventas'

describe.skipIf(!hasTestDb)('producto-baja-no-vendible — DB (REQ-PBAJA-01…04, 07 y 08)', () => {
  const sr = createServiceRoleTestClient()
  const tenantsToClean: string[] = []
  const usersToClean: string[] = []

  afterAll(async () => {
    for (const t of tenantsToClean) {
      await sr.rpc('sp_borrar_tenant', { p_id: t })
    }
    for (const u of usersToClean) {
      await sr.auth.admin.deleteUser(u).catch(() => {})
    }
  }, 60000)

  async function crearUsuarioConPermisos(
    fixture: TenantFixture,
    nombreRol: string,
    permisos: Record<string, string[]>,
  ) {
    const rol = unwrapFixture(
      'rol insert',
      await sr
        .from('rol')
        .insert({ id_tenant: fixture.tenantId, nombre: withScopedTenant(nombreRol), permisos })
        .select('id_rol')
        .single(),
    )

    const email = `${withScopedTenant(nombreRol)}@example.com`
    const password = 'Fixture-Password-1!'
    const { data: authUser, error: authErr } = await sr.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    })
    if (authErr || !authUser?.user) throw new Error(`auth user failed: ${authErr?.message}`)
    usersToClean.push(authUser.user.id)

    const { error: usrErr } = await sr.from('usuario').insert({
      id_usuario: authUser.user.id,
      id_tenant: fixture.tenantId,
      email,
      nombre_completo: `Usuario ${nombreRol}`,
      id_rol: rol.id_rol,
      estado_usuario: 'activo',
    })
    if (usrErr) throw new Error(`usuario insert failed: ${usrErr.message}`)

    return signInAs({ email, password })
  }

  async function crearRevendedoraSession(fixture: TenantFixture, prefix: string) {
    const { data: mod } = await sr
      .from('modulo')
      .select('id_modulo')
      .eq('codigo', 'revendedoras')
      .single()
    await sr
      .from('tenant_modulo')
      .upsert({ id_tenant: fixture.tenantId, id_modulo: mod!.id_modulo, habilitado: true })

    const admin = await signInAs(fixture)
    const { data: idRev, error: revErr } = await admin.rpc('sp_crear_revendedora', {
      p_nombre: 'Rev',
      p_apellido: prefix,
      p_email: `${withScopedTenant(prefix)}@rev.test`,
    })
    expect(revErr).toBeNull()

    const rolRev = unwrapFixture(
      'rol revendedora',
      await sr
        .from('rol')
        .insert({
          id_tenant: fixture.tenantId,
          nombre: 'Revendedora',
          permisos: { revendedoras: ['ver_propio', 'vender'] },
        })
        .select('id_rol')
        .single(),
    )

    const email = `${withScopedTenant(prefix)}_auth@rev.test`
    const password = 'Password123!'
    const { data: u, error: uErr } = await sr.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    })
    if (uErr || !u?.user) throw new Error(`rev user failed: ${uErr?.message}`)
    usersToClean.push(u.user.id)

    const { error: linkErr } = await sr.rpc('sp_enlazar_revendedora_usuario', {
      p_id_revendedora: idRev,
      p_id_usuario: u.user.id,
      p_id_tenant: fixture.tenantId,
      p_email: email,
      p_nombre: `Rev ${prefix}`,
      p_id_rol: rolRev.id_rol,
    })
    expect(linkErr).toBeNull()

    const client = await signInAs({ email, password })
    return { idRev: idRev as string, client }
  }

  async function crearProductoConStock(
    fixture: TenantFixture,
    authenticated: Awaited<ReturnType<typeof signInAs>>,
    opts: {
      cantidad?: number
      precio?: number
      costo?: number
      moneda?: 'ARS' | 'USD'
      costoOriginalUsd?: number | null
      cotizacionAplicada?: number | null
      tipoIngreso?: 'compra' | 'consignacion'
      idCategoria?: string
      activo?: boolean
    } = {},
  ) {
    const idCategoria =
      opts.idCategoria ??
      unwrapFixture(
        'cat insert',
        await sr
          .from('categoria')
          .insert({ id_tenant: fixture.tenantId, nombre: withScopedTenant('cat') })
          .select('id_categoria')
          .single(),
      ).id_categoria

    const prod = unwrapFixture(
      'prod insert',
      await sr
        .from('producto')
        .insert({
          id_tenant: fixture.tenantId,
          id_categoria: idCategoria,
          nombre: withScopedTenant('prod'),
          precio_venta: opts.precio ?? PRECIO,
          precio_venta_resuelto_at: new Date().toISOString(),
          activo: opts.activo ?? true,
        })
        .select('id_producto')
        .single(),
    )

    const cantidad = opts.cantidad ?? 1
    if (cantidad > 0) {
      const { error: stockErr } = await authenticated.rpc('sp_crear_stock_directo', {
        p_id_producto: prod.id_producto,
        p_costo: opts.costo ?? COSTO,
        p_tipo_ingreso: opts.tipoIngreso ?? 'compra',
        p_items: [{ talle: null, cantidad }],
      })
      expect(stockErr).toBeNull()
    } else if (opts.costo !== undefined) {
      const { error: costoErr } = await authenticated.rpc('sp_set_costo_producto', {
        p_id_producto: prod.id_producto,
        p_costo: opts.costo,
        p_moneda: opts.moneda ?? 'ARS',
        p_costo_original_usd: opts.costoOriginalUsd ?? null,
        p_cotizacion_aplicada: opts.cotizacionAplicada ?? null,
        p_cotizacion_fecha_valor: opts.cotizacionAplicada != null ? hoyISO() : null,
      })
      expect(costoErr).toBeNull()
    }

    const { data: items } = await sr
      .from('item_producto')
      .select('id_item')
      .eq('id_producto', prod.id_producto)
      .order('id_item', { ascending: true })

    return {
      idProducto: prod.id_producto,
      idCategoria,
      items: (items ?? []).map((i) => i.id_item as string),
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // REQ-PBAJA-01 — Un producto dado de baja no se puede vender
  // ═══════════════════════════════════════════════════════════════════════════
  describe('REQ-PBAJA-01 — Un producto dado de baja no se puede vender', () => {
    it('N1: sp_registrar_venta con unidad de producto dado de baja → producto-dado-de-baja y sin venta/pago/movimiento', async () => {
      const f = await ventaFixture('pbaja01-n1', 1)
      tenantsToClean.push(f.tenantId)

      await sr.from('producto').update({ activo: false }).eq('id_producto', f.idProducto)

      const { error } = await f.authenticated.rpc('sp_registrar_venta', {
        p_lineas: [{ id_item: f.items[0], precio_unitario: PRECIO }],
        p_pagos: [{ medio: 'efectivo', monto: PRECIO, id_cuenta_destino: f.idCuenta }],
      })
      expect(error?.message).toContain('producto-dado-de-baja')

      const { count: ventasCount } = await sr
        .from('venta')
        .select('id_venta', { count: 'exact', head: true })
        .eq('id_tenant', f.tenantId)
      expect(ventasCount).toBe(0)

      const { count: pagosCount } = await sr
        .from('pago_venta')
        .select('*', { count: 'exact', head: true })
        .eq('id_tenant', f.tenantId)
      expect(pagosCount).toBe(0)

      const { count: movsVenta } = await sr
        .from('movimiento_item')
        .select('id_movimiento', { count: 'exact', head: true })
        .eq('id_item', f.items[0])
        .eq('tipo_movimiento', 'venta')
      expect(movsVenta).toBe(0)
    })

    it('N2: venta con una unidad activa y otra de baja → rollback total', async () => {
      const f = await ventaFixture('pbaja01-n2', 1)
      tenantsToClean.push(f.tenantId)
      const p2 = await crearProductoConStock(f, f.authenticated, { cantidad: 1 })
      await sr.from('producto').update({ activo: false }).eq('id_producto', p2.idProducto)

      const { error } = await f.authenticated.rpc('sp_registrar_venta', {
        p_lineas: [
          { id_item: f.items[0], precio_unitario: PRECIO },
          { id_item: p2.items[0], precio_unitario: PRECIO },
        ],
        p_pagos: [{ medio: 'efectivo', monto: PRECIO * 2, id_cuenta_destino: f.idCuenta }],
      })
      expect(error?.message).toContain('producto-dado-de-baja')

      const { data: item1 } = await sr
        .from('item_producto')
        .select('estado_item')
        .eq('id_item', f.items[0])
        .single()
      expect(item1?.estado_item).toBe('disponible')

      const { count: ventasCount } = await sr
        .from('venta')
        .select('id_venta', { count: 'exact', head: true })
        .eq('id_tenant', f.tenantId)
      expect(ventasCount).toBe(0)
    })

    it('N3: sp_registrar_cambio entregando unidad dada de baja → producto-dado-de-baja; ítem original sigue vendido', async () => {
      const f = await ventaFixture('pbaja01-n3', 1)
      tenantsToClean.push(f.tenantId)

      const { data: idVenta, error: vErr } = await f.authenticated.rpc('sp_registrar_venta', {
        p_lineas: [{ id_item: f.items[0], precio_unitario: PRECIO }],
        p_pagos: [{ medio: 'efectivo', monto: PRECIO, id_cuenta_destino: f.idCuenta }],
      })
      expect(vErr).toBeNull()

      const { data: det } = await sr
        .from('detalle_venta')
        .select('id_detalle_venta')
        .eq('id_venta', idVenta)
        .single()

      const pBaja = await crearProductoConStock(f, f.authenticated, { cantidad: 1 })
      await sr.from('producto').update({ activo: false }).eq('id_producto', pBaja.idProducto)

      const { error: cambErr } = await f.authenticated.rpc('sp_registrar_cambio', {
        p_id_detalle_original: det!.id_detalle_venta,
        p_id_item_entregado: pBaja.items[0],
        p_motivo: 'Cambio por talle',
      })
      expect(cambErr?.message).toContain('producto-dado-de-baja')

      const { data: itemOrig } = await sr
        .from('item_producto')
        .select('estado_item')
        .eq('id_item', f.items[0])
        .single()
      expect(itemOrig?.estado_item).toBe('vendido')
    })

    it('N4: sp_registrar_venta_revendedora con unidad en_revendedora de producto dado de baja → producto-dado-de-baja', async () => {
      const f = await ventaFixture('pbaja01-n4', 1)
      tenantsToClean.push(f.tenantId)
      const rev = await crearRevendedoraSession(f, 'n4')

      const { data: idCons, error: cErr } = await f.authenticated.rpc(
        'sp_crear_consignacion_revendedora_con_items',
        {
          p_id_revendedora: rev.idRev,
          p_items: [f.items[0]],
          p_periodo_desde: hoyISO(),
        },
      )
      expect(cErr).toBeNull()
      const { error: confErr } = await f.authenticated.rpc('sp_confirmar_consignacion_revendedora', {
        p_id_consignacion_revendedora: idCons,
      })
      expect(confErr).toBeNull()

      // Caso armado con service role: el producto se da de baja después
      await sr.from('producto').update({ activo: false }).eq('id_producto', f.idProducto)

      const { error: vRevErr } = await rev.client.rpc('sp_registrar_venta_revendedora', {
        p_items: [f.items[0]],
      })
      expect(vRevErr?.message).toContain('producto-dado-de-baja')
    })

    it('N5: sp_confirmar_consignacion_revendedora sobre borrador cuyo producto se dio de baja después → producto-dado-de-baja', async () => {
      const f = await ventaFixture('pbaja01-n5', 1)
      tenantsToClean.push(f.tenantId)
      const rev = await crearRevendedoraSession(f, 'n5')

      const { data: idCons, error: cErr } = await f.authenticated.rpc(
        'sp_crear_consignacion_revendedora_con_items',
        {
          p_id_revendedora: rev.idRev,
          p_items: [f.items[0]],
          p_periodo_desde: hoyISO(),
        },
      )
      expect(cErr).toBeNull()

      await sr.from('producto').update({ activo: false }).eq('id_producto', f.idProducto)

      const { error: confErr } = await f.authenticated.rpc('sp_confirmar_consignacion_revendedora', {
        p_id_consignacion_revendedora: idCons,
      })
      expect(confErr?.message).toContain('producto-dado-de-baja')
    })

    it('N6: sp_transicion_item_producto por RPC directo a vendido → producto-dado-de-baja', async () => {
      const f = await ventaFixture('pbaja01-n6', 1)
      tenantsToClean.push(f.tenantId)

      await sr.from('producto').update({ activo: false }).eq('id_producto', f.idProducto)

      const { error } = await f.authenticated.rpc('sp_transicion_item_producto', {
        p_id_item: f.items[0],
        p_estado_hasta: 'vendido',
        p_tipo_movimiento: 'venta',
      })
      expect(error?.message).toContain('producto-dado-de-baja')
    })

    it('N7: anular venta, registrar devolución o devolver al proveedor unidad de producto dado de baja → permitido', async () => {
      const f = await ventaFixture('pbaja01-n7', 3, { tipoIngreso: 'consignacion' })
      tenantsToClean.push(f.tenantId)

      // Venta 1: para anular
      const { data: idV1 } = await f.authenticated.rpc('sp_registrar_venta', {
        p_lineas: [{ id_item: f.items[0], precio_unitario: PRECIO }],
        p_pagos: [{ medio: 'efectivo', monto: PRECIO, id_cuenta_destino: f.idCuenta }],
      })
      // Venta 2: para devolver
      const { data: idV2 } = await f.authenticated.rpc('sp_registrar_venta', {
        p_lineas: [{ id_item: f.items[1], precio_unitario: PRECIO }],
        p_pagos: [{ medio: 'efectivo', monto: PRECIO, id_cuenta_destino: f.idCuenta }],
      })
      const { data: det2 } = await sr
        .from('detalle_venta')
        .select('id_detalle_venta')
        .eq('id_venta', idV2)
        .single()

      // Damos de baja el producto después de vender
      await sr.from('producto').update({ activo: false }).eq('id_producto', f.idProducto)

      // Anular venta 1
      const { error: errAnul } = await f.authenticated.rpc('sp_anular_venta', {
        p_id_venta: idV1,
        p_motivo: 'Anulación post baja',
      })
      expect(errAnul).toBeNull()

      // Devolución venta 2
      const { error: errDev } = await f.authenticated.rpc('sp_registrar_devolucion_cliente', {
        p_id_detalle_venta: det2!.id_detalle_venta,
        p_motivo: 'Devolución post baja',
        p_id_cuenta_reintegro: f.idCuenta,
        p_medio_reintegro: 'efectivo',
      })
      expect(errDev).toBeNull()

      // Devolver al proveedor ítem 3
      const { error: errProv } = await f.authenticated.rpc('sp_transicion_item_producto', {
        p_id_item: f.items[2],
        p_estado_hasta: 'devuelto',
        p_tipo_movimiento: 'devolucion_proveedor',
      })
      expect(errProv).toBeNull()
    })

    it('N8: ítem de otro tenant → item-not-found, sin revelar si el producto está de baja', async () => {
      const fA = await ventaFixture('pbaja01-n8a', 1)
      const fB = await ventaFixture('pbaja01-n8b', 1)
      tenantsToClean.push(fA.tenantId, fB.tenantId)

      await sr.from('producto').update({ activo: false }).eq('id_producto', fB.idProducto)

      const { error } = await fA.authenticated.rpc('sp_registrar_venta', {
        p_lineas: [{ id_item: fB.items[0], precio_unitario: PRECIO }],
        p_pagos: [{ medio: 'efectivo', monto: PRECIO, id_cuenta_destino: fA.idCuenta }],
      })
      expect(error?.message).toContain('item-not-found')
      expect(error?.message).not.toContain('producto-dado-de-baja')
    })
  })

  // ═══════════════════════════════════════════════════════════════════════════
  // REQ-PBAJA-02 — Un producto dado de baja no se puede reservar
  // ═══════════════════════════════════════════════════════════════════════════
  describe('REQ-PBAJA-02 — Un producto dado de baja no se puede reservar', () => {
    it('Feliz + N1: reserva en producto activo funciona; en producto de baja falla con producto-dado-de-baja sin cabecera', async () => {
      const f = await ventaFixture('pbaja02-n1', 2)
      tenantsToClean.push(f.tenantId)
      const vencimiento = new Date(Date.now() + 86_400_000).toISOString()

      const { data: resOk, error: okErr } = await f.authenticated.rpc('sp_crear_reserva', {
        p_id_cliente: f.idCliente,
        p_items: [f.items[0]],
        p_fecha_vencimiento: vencimiento,
      })
      expect(okErr).toBeNull()
      expect(resOk).toBeTruthy()

      const pBaja = await crearProductoConStock(f, f.authenticated, { cantidad: 1 })
      await sr.from('producto').update({ activo: false }).eq('id_producto', pBaja.idProducto)

      const { error: failErr } = await f.authenticated.rpc('sp_crear_reserva', {
        p_id_cliente: f.idCliente,
        p_items: [pBaja.items[0]],
        p_fecha_vencimiento: vencimiento,
      })
      expect(failErr?.message).toContain('producto-dado-de-baja')

      const { count } = await sr
        .from('reserva')
        .select('id_reserva', { count: 'exact', head: true })
        .eq('id_tenant', f.tenantId)
      expect(count).toBe(1)
    })

    it('N2: baja y reserva simultáneas sobre la misma unidad → gana una sola, sin 40P01', async () => {
      const f = await ventaFixture('pbaja02-n2', 1)
      tenantsToClean.push(f.tenantId)
      const vencimiento = new Date(Date.now() + 86_400_000).toISOString()

      const [resBaja, resReserva] = await Promise.all([
        f.authenticated.rpc('sp_set_producto_activo', {
          p_id_producto: f.idProducto,
          p_activo: false,
          p_motivo_stock: 'perdida',
          p_unidades_esperadas: 1,
        }),
        f.authenticated.rpc('sp_crear_reserva', {
          p_id_cliente: f.idCliente,
          p_items: [f.items[0]],
          p_fecha_vencimiento: vencimiento,
        }),
      ])

      const errBaja = resBaja.error?.message ?? ''
      const errReserva = resReserva.error?.message ?? ''
      expect(errBaja).not.toContain('40P01')
      expect(errReserva).not.toContain('40P01')

      // Exactamente una gana y la otra falla con el error esperado
      const ganoBaja = !resBaja.error && Boolean(resReserva.error)
      const ganoReserva = !resReserva.error && Boolean(resBaja.error)
      expect(ganoBaja || ganoReserva).toBe(true)

      if (ganoBaja) {
        expect(
          errReserva.includes('item-no-disponible-para-reserva') ||
            errReserva.includes('producto-dado-de-baja'),
        ).toBe(true)
      } else {
        expect(errBaja).toContain('producto-con-unidades-comprometidas')
      }
    })
  })

  // ═══════════════════════════════════════════════════════════════════════════
  // REQ-PBAJA-03 — Baja y reactivación por sp_set_producto_activo
  // ═══════════════════════════════════════════════════════════════════════════
  describe('REQ-PBAJA-03 — sp_set_producto_activo', () => {
    it('Feliz (baja sin stock) + N4 (idempotente) + Feliz (reactivación)', async () => {
      const f = await ventaFixture('pbaja03-sinstock', 0)
      tenantsToClean.push(f.tenantId)
      const p = await crearProductoConStock(f, f.authenticated, { cantidad: 0 })

      const { data: dBaja, error: eBaja } = await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: p.idProducto,
        p_activo: false,
      })
      expect(eBaja).toBeNull()
      expect(dBaja).toEqual({
        activo: false,
        unidades_dadas_de_baja: 0,
        costo_revaluado: false,
      })

      // N4: idempotente — no audita segunda vez
      const { data: dIdem, error: eIdem } = await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: p.idProducto,
        p_activo: false,
      })
      expect(eIdem).toBeNull()
      expect(dIdem).toEqual({
        activo: false,
        unidades_dadas_de_baja: 0,
        costo_revaluado: false,
      })

      const { count: auditBaja } = await sr
        .from('auditoria')
        .select('id_auditoria', { count: 'exact', head: true })
        .eq('entidad', 'producto')
        .eq('entidad_id', p.idProducto)
        .eq('accion', 'baja')
      expect(auditBaja).toBe(1)

      // Reactivar
      const { data: dReact, error: eReact } = await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: p.idProducto,
        p_activo: true,
      })
      expect(eReact).toBeNull()
      expect(dReact).toMatchObject({ activo: true, unidades_dadas_de_baja: 0 })
    })

    it('Feliz (baja con stock) + N9 (reactivar no devuelve unidades)', async () => {
      const f = await ventaFixture('pbaja03-constock', 3)
      tenantsToClean.push(f.tenantId)

      const { data: dBaja, error: eBaja } = await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: f.idProducto,
        p_activo: false,
        p_motivo_stock: 'error_carga',
        p_unidades_esperadas: 3,
      })
      expect(eBaja).toBeNull()
      expect(dBaja).toEqual({
        activo: false,
        unidades_dadas_de_baja: 3,
        costo_revaluado: false,
      })

      const { data: items } = await sr
        .from('item_producto')
        .select('estado_item, motivo_baja')
        .eq('id_producto', f.idProducto)
      expect(items?.every((i) => i.estado_item === 'baja' && i.motivo_baja === 'error_carga')).toBe(
        true,
      )

      const { data: aud } = await sr
        .from('auditoria')
        .select('cambios')
        .eq('entidad', 'producto')
        .eq('entidad_id', f.idProducto)
        .eq('accion', 'baja')
        .single()
      expect(aud?.cambios).toMatchObject({ motivo_stock: 'error_carga', unidades: 3 })

      // N9: reactivar deja las unidades en baja
      const { error: eReact } = await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: f.idProducto,
        p_activo: true,
      })
      expect(eReact).toBeNull()

      const { data: itemsPost } = await sr
        .from('item_producto')
        .select('estado_item')
        .eq('id_producto', f.idProducto)
      expect(itemsPost?.every((i) => i.estado_item === 'baja')).toBe(true)
    })

    it('Feliz (reactivación con USD vigente revalúa) + N5 (sin permisos o sin cotización)', async () => {
      const f = await ventaFixture('pbaja03-usd', 0)
      tenantsToClean.push(f.tenantId)

      await f.authenticated.rpc('sp_set_cotizacion_manual', { p_valor: 1000, p_ip: null })

      const p = await crearProductoConStock(f, f.authenticated, {
        cantidad: 0,
        costo: 10_000,
        moneda: 'USD',
        costoOriginalUsd: 10,
        cotizacionAplicada: 1000,
      })
      await sr
        .from('producto')
        .update({ precio_venta: 24_000, precio_venta_desactualizado: false })
        .eq('id_producto', p.idProducto)

      await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: p.idProducto,
        p_activo: false,
      })

      // Cambia cotización mientras está de baja
      await f.authenticated.rpc('sp_set_cotizacion_manual', { p_valor: 1200, p_ip: null })

      // N5: operador solo con inventario.editar (sin precios.editar_cotizacion ni ver_costos)
      const soloEditor = await crearUsuarioConPermisos(f, 'solo-editar', {
        inventario: ['ver', 'editar'],
      })
      const { data: dSinPerm, error: eSinPerm } = await soloEditor.rpc('sp_set_producto_activo', {
        p_id_producto: p.idProducto,
        p_activo: true,
      })
      expect(eSinPerm).toBeNull()
      expect(dSinPerm).toEqual({
        activo: true,
        unidades_dadas_de_baja: 0,
        costo_revaluado: false,
      })

      // N10: sin ver_costos / ver_margenes queda marcado como desactualizado
      const { data: prodN10 } = await sr
        .from('producto')
        .select('precio_venta_desactualizado')
        .eq('id_producto', p.idProducto)
        .single()
      expect(prodN10?.precio_venta_desactualizado).toBe(true)

      // Volvemos a dar de baja y reactivamos con admin (con permisos USD)
      await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: p.idProducto,
        p_activo: false,
      })
      const { data: dUsd, error: eUsd } = await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: p.idProducto,
        p_activo: true,
      })
      expect(eUsd).toBeNull()
      expect(dUsd).toEqual({
        activo: true,
        unidades_dadas_de_baja: 0,
        costo_revaluado: true,
      })

      const { data: costoNuevo } = await sr
        .from('costo_producto')
        .select('costo, cotizacion_aplicada, motivo')
        .eq('id_producto', p.idProducto)
        .is('vigente_hasta', null)
        .single()
      expect(Number(costoNuevo?.costo)).toBe(12_000)
      expect(Number(costoNuevo?.cotizacion_aplicada)).toBe(1200)
      expect(costoNuevo?.motivo).toBe('reactivacion')
    })

    it('N1: sin inventario.editar o sesión revendedora → no-permission', async () => {
      const f = await ventaFixture('pbaja03-n1', 1)
      tenantsToClean.push(f.tenantId)
      const soloVer = await crearUsuarioConPermisos(f, 'solo-ver', { inventario: ['ver'] })
      const rev = await crearRevendedoraSession(f, 'pbaja03-n1')

      const { error: e1 } = await soloVer.rpc('sp_set_producto_activo', {
        p_id_producto: f.idProducto,
        p_activo: false,
      })
      expect(e1?.message).toContain('no-permission')

      const { error: e2 } = await rev.client.rpc('sp_set_producto_activo', {
        p_id_producto: f.idProducto,
        p_activo: false,
      })
      expect(e2?.message).toContain('no-permission')
    })

    it('N2: producto inexistente o de otro tenant → producto-not-found', async () => {
      const fA = await ventaFixture('pbaja03-n2a', 1)
      const fB = await ventaFixture('pbaja03-n2b', 1)
      tenantsToClean.push(fA.tenantId, fB.tenantId)

      const { error: e1 } = await fA.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: randomUUID(),
        p_activo: false,
      })
      expect(e1?.message).toContain('producto-not-found')

      const { error: e2 } = await fA.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: fB.idProducto,
        p_activo: false,
      })
      expect(e2?.message).toContain('producto-not-found')
    })

    it('N3: con una reserva activa → producto-con-unidades-comprometidas', async () => {
      const f = await ventaFixture('pbaja03-n3', 2)
      tenantsToClean.push(f.tenantId)

      // Reserva activa sobre item 0
      const vencimiento = new Date(Date.now() + 86_400_000).toISOString()
      await f.authenticated.rpc('sp_crear_reserva', {
        p_id_cliente: f.idCliente,
        p_items: [f.items[0]],
        p_fecha_vencimiento: vencimiento,
      })

      const { error: eRes } = await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: f.idProducto,
        p_activo: false,
        p_motivo_stock: 'perdida',
        p_unidades_esperadas: 1,
      })
      expect(eRes?.message).toContain('producto-con-unidades-comprometidas')

      // Verifica que ni producto ni item 1 cambiaron
      const { data: p } = await sr
        .from('producto')
        .select('activo')
        .eq('id_producto', f.idProducto)
        .single()
      expect(p?.activo).toBe(true)

      const { data: item1 } = await sr
        .from('item_producto')
        .select('estado_item')
        .eq('id_item', f.items[1])
        .single()
      expect(item1?.estado_item).toBe('disponible')
    })

    // Baja con motivo y cantidad correctos: lo único que la puede frenar es la
    // unidad comprometida.
    async function esperarBajaRechazada(f: Awaited<ReturnType<typeof ventaFixture>>) {
      const leerEstados = async () =>
        unwrapFixture(
          'items select',
          await sr
            .from('item_producto')
            .select('id_item, estado_item')
            .eq('id_producto', f.idProducto)
            .order('id_item'),
        )
      const antes = await leerEstados()
      const disponibles = antes.filter((i) => i.estado_item === 'disponible').length

      const { error } = await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: f.idProducto,
        p_activo: false,
        p_motivo_stock: 'perdida',
        p_unidades_esperadas: disponibles,
      })
      expect(error?.message).toContain('producto-con-unidades-comprometidas')

      const producto = unwrapFixture(
        'producto select',
        await sr.from('producto').select('activo').eq('id_producto', f.idProducto).single(),
      )
      expect(producto.activo).toBe(true)
      expect(await leerEstados()).toEqual(antes)
    }

    it('N3: en una consignación a revendedora, en borrador y ya entregada → producto-con-unidades-comprometidas', async () => {
      const f = await ventaFixture('pbaja03-n3-rev', 2)
      tenantsToClean.push(f.tenantId)
      const rev = await crearRevendedoraSession(f, 'n3rev')

      const { data: idCons, error: eCrear } = await f.authenticated.rpc(
        'sp_crear_consignacion_revendedora_con_items',
        { p_id_revendedora: rev.idRev, p_items: [f.items[0]], p_periodo_desde: hoyISO() },
      )
      expect(eCrear).toBeNull()
      await esperarBajaRechazada(f)

      const { error: eConfirmar } = await f.authenticated.rpc(
        'sp_confirmar_consignacion_revendedora',
        { p_id_consignacion_revendedora: idCons },
      )
      expect(eConfirmar).toBeNull()
      const item = unwrapFixture(
        'item select',
        await sr.from('item_producto').select('estado_item').eq('id_item', f.items[0]).single(),
      )
      expect(item.estado_item).toBe('en_revendedora')
      await esperarBajaRechazada(f)
    })

    it('N3: con una unidad devuelta por un cliente, en revisión → producto-con-unidades-comprometidas', async () => {
      const f = await ventaFixture('pbaja03-n3-dev', 2)
      tenantsToClean.push(f.tenantId)

      const { data: idVenta, error: eVenta } = await f.authenticated.rpc('sp_registrar_venta', {
        p_lineas: [{ id_item: f.items[0], precio_unitario: PRECIO }],
        p_pagos: [{ medio: 'efectivo', monto: PRECIO, id_cuenta_destino: f.idCuenta }],
      })
      expect(eVenta).toBeNull()
      const detalle = unwrapFixture(
        'detalle select',
        await sr.from('detalle_venta').select('id_detalle_venta').eq('id_venta', idVenta).single(),
      )
      const { error: eDev } = await f.authenticated.rpc('sp_registrar_devolucion_cliente', {
        p_id_detalle_venta: detalle.id_detalle_venta,
        p_motivo: 'Falla',
        p_id_cuenta_reintegro: f.idCuenta,
        p_medio_reintegro: 'efectivo',
        p_estado_destino: 'devuelto_cliente',
      })
      expect(eDev).toBeNull()
      await esperarBajaRechazada(f)
    })

    it('N3: apartada para devolver al proveedor → producto-con-unidades-comprometidas', async () => {
      const f = await ventaFixture('pbaja03-n3-prov', 1, { tipoIngreso: 'consignacion' })
      tenantsToClean.push(f.tenantId)

      const proveedor = unwrapFixture(
        'proveedor insert',
        await sr
          .from('proveedor')
          .insert({ id_tenant: f.tenantId, nombre: withScopedTenant('prov') })
          .select('id_proveedor')
          .single(),
      )
      // Con ingreso: es de donde la consignación toma el proveedor de la unidad.
      const { error: eIngreso } = await f.authenticated.rpc('sp_crear_ingreso_completo', {
        p_id_proveedor: proveedor.id_proveedor,
        p_tipo_ingreso: 'consignacion',
        p_lineas: [
          {
            esNuevo: false,
            idProducto: f.idProducto,
            nombre: 'Prod en consignación',
            costoUnitario: COSTO,
            partes: [{ talle: null, cantidad: 1 }],
          },
        ],
      })
      expect(eIngreso).toBeNull()
      const unidad = unwrapFixture(
        'item con ingreso',
        await sr
          .from('item_producto')
          .select('id_item')
          .eq('id_producto', f.idProducto)
          .not('id_ingreso', 'is', null)
          .single(),
      )

      const { error: eCrear } = await f.authenticated.rpc('sp_crear_consignacion_con_items', {
        p_id_proveedor: proveedor.id_proveedor,
        p_items: [unidad.id_item],
      })
      expect(eCrear).toBeNull()
      await esperarBajaRechazada(f)
    })

    it('N6: reactivar producto al día con ver_costos y ver_margenes → no queda desactualizado', async () => {
      const f = await ventaFixture('pbaja03-n6', 0)
      tenantsToClean.push(f.tenantId)
      const p = await crearProductoConStock(f, f.authenticated, { cantidad: 0, costo: 10_000 })
      // Sin regla de margen: estado sin-regla limpia la marca al reactivar
      await sr
        .from('producto')
        .update({ precio_venta: 10_000, precio_venta_desactualizado: true, activo: false })
        .eq('id_producto', p.idProducto)

      const { error } = await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: p.idProducto,
        p_activo: true,
      })
      expect(error).toBeNull()

      const { data: prod } = await sr
        .from('producto')
        .select('precio_venta_desactualizado')
        .eq('id_producto', p.idProducto)
        .single()
      expect(prod?.precio_venta_desactualizado).toBe(false)
    })

    it('N7: baja con stock sin motivo o con motivo desconocido → motivo-baja-invalido', async () => {
      const f = await ventaFixture('pbaja03-n7', 1)
      tenantsToClean.push(f.tenantId)

      const { error: e1 } = await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: f.idProducto,
        p_activo: false,
        p_motivo_stock: null,
        p_unidades_esperadas: 1,
      })
      expect(e1?.message).toContain('motivo-baja-invalido')

      const { error: e2 } = await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: f.idProducto,
        p_activo: false,
        p_motivo_stock: 'robo',
        p_unidades_esperadas: 1,
      })
      expect(e2?.message).toContain('motivo-baja-invalido')
    })

    it('N8: unidades esperadas no coincide o es null con stock > 0 → stock-cambio', async () => {
      const f = await ventaFixture('pbaja03-n8', 2)
      tenantsToClean.push(f.tenantId)

      const { error: e1 } = await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: f.idProducto,
        p_activo: false,
        p_motivo_stock: 'perdida',
        p_unidades_esperadas: null,
      })
      expect(e1?.message).toContain('stock-cambio')

      const { error: e2 } = await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: f.idProducto,
        p_activo: false,
        p_motivo_stock: 'perdida',
        p_unidades_esperadas: 1,
      })
      expect(e2?.message).toContain('stock-cambio')
    })

    it('N11: baja y venta simultáneas de la misma unidad → gana una sola, sin 40P01', async () => {
      const f = await ventaFixture('pbaja03-n11', 1)
      tenantsToClean.push(f.tenantId)

      const [resBaja, resVenta] = await Promise.all([
        f.authenticated.rpc('sp_set_producto_activo', {
          p_id_producto: f.idProducto,
          p_activo: false,
          p_motivo_stock: 'perdida',
          p_unidades_esperadas: 1,
        }),
        f.authenticated.rpc('sp_registrar_venta', {
          p_lineas: [{ id_item: f.items[0], precio_unitario: PRECIO }],
          p_pagos: [{ medio: 'efectivo', monto: PRECIO, id_cuenta_destino: f.idCuenta }],
        }),
      ])

      const errBaja = resBaja.error?.message ?? ''
      const errVenta = resVenta.error?.message ?? ''
      expect(errBaja).not.toContain('40P01')
      expect(errVenta).not.toContain('40P01')

      const ganoBaja = !resBaja.error && Boolean(resVenta.error)
      const ganoVenta = !resVenta.error && Boolean(resBaja.error)
      expect(ganoBaja || ganoVenta).toBe(true)

      if (ganoVenta) {
        expect(errBaja).toContain('stock-cambio')
      }
    })

    it('N12 + N13: baja con MAX_UNIDADES_OPERACION (500) entra en 8s; >500 → baja-excede-maximo', async () => {
      const f = await ventaFixture('pbaja03-n12', 0)
      tenantsToClean.push(f.tenantId)
      const p = await crearProductoConStock(f, f.authenticated, { cantidad: 0 })

      // Cargamos 500 unidades en sp_crear_stock_directo (500) + 1 más para probar N13
      const { error: eStock } = await f.authenticated.rpc('sp_crear_stock_directo', {
        p_id_producto: p.idProducto,
        p_costo: COSTO,
        p_tipo_ingreso: 'compra',
        p_items: [{ talle: null, cantidad: MAX_UNIDADES_OPERACION }],
      })
      expect(eStock).toBeNull()

      const { error: eUnoMas } = await f.authenticated.rpc('sp_crear_stock_directo', {
        p_id_producto: p.idProducto,
        p_costo: COSTO,
        p_tipo_ingreso: 'compra',
        p_items: [{ talle: null, cantidad: 1 }],
      })
      expect(eUnoMas).toBeNull()

      // N13: 501 unidades → baja-excede-maximo
      const { error: eExcede } = await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: p.idProducto,
        p_activo: false,
        p_motivo_stock: 'perdida',
        p_unidades_esperadas: MAX_UNIDADES_OPERACION + 1,
      })
      expect(eExcede?.message).toContain('baja-excede-maximo')

      // Sacamos 1 unidad para quedar en exactamente MAX_UNIDADES_OPERACION (500)
      const { data: unItem } = await sr
        .from('item_producto')
        .select('id_item')
        .eq('id_producto', p.idProducto)
        .limit(1)
        .single()
      const { error: eAj } = await f.authenticated.rpc('sp_registrar_ajuste_inventario', {
        p_id_item: unItem!.id_item,
        p_cantidad_sistema: 501,
        p_cantidad_contada: 500,
        p_observaciones: 'Sacar 1 para llegar a 500',
        p_dar_de_baja: true,
      })
      expect(eAj).toBeNull()

      // N12: 500 unidades dentro del statement_timeout (8s)
      const t0 = Date.now()
      const { data: d500, error: e500 } = await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: p.idProducto,
        p_activo: false,
        p_motivo_stock: 'error_carga',
        p_unidades_esperadas: MAX_UNIDADES_OPERACION,
      })
      const elapsed = Date.now() - t0
      expect(e500).toBeNull()
      expect(d500).toMatchObject({ activo: false, unidades_dadas_de_baja: MAX_UNIDADES_OPERACION })
      expect(elapsed).toBeLessThan(8000)
    }, 20000)

    it('N14: unidad que volvió a disponible por anular venta de producto de baja → reactivar y volver a dar de baja la saca', async () => {
      const f = await ventaFixture('pbaja03-n14', 1)
      tenantsToClean.push(f.tenantId)

      const { data: idVenta } = await f.authenticated.rpc('sp_registrar_venta', {
        p_lineas: [{ id_item: f.items[0], precio_unitario: PRECIO }],
        p_pagos: [{ medio: 'efectivo', monto: PRECIO, id_cuenta_destino: f.idCuenta }],
      })

      await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: f.idProducto,
        p_activo: false,
      })

      await f.authenticated.rpc('sp_anular_venta', {
        p_id_venta: idVenta,
        p_motivo: 'Anulación',
      })

      await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: f.idProducto,
        p_activo: true,
      })

      const { data: dBaja, error: eBaja } = await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: f.idProducto,
        p_activo: false,
        p_motivo_stock: 'perdida',
        p_unidades_esperadas: 1,
      })
      expect(eBaja).toBeNull()
      expect(dBaja).toMatchObject({ activo: false, unidades_dadas_de_baja: 1 })
    })
  })

  // ═══════════════════════════════════════════════════════════════════════════
  // REQ-PBAJA-04 — La revaluación USD saltea los productos dados de baja
  // ═══════════════════════════════════════════════════════════════════════════
  describe('REQ-PBAJA-04 — sp_revaluar_costos_usd_vigentes saltea dados de baja', () => {
    it('Feliz + N2 + N3 + N4: solo revalúa y cuenta activos', async () => {
      const f = await ventaFixture('pbaja04', 0)
      tenantsToClean.push(f.tenantId)
      await f.authenticated.rpc('sp_set_cotizacion_manual', { p_valor: 1000, p_ip: null })

      const pActivo = await crearProductoConStock(f, f.authenticated, {
        cantidad: 0,
        costo: 10_000,
        moneda: 'USD',
        costoOriginalUsd: 10,
        cotizacionAplicada: 1000,
      })

      const pBaja = await crearProductoConStock(f, f.authenticated, {
        cantidad: 0,
        costo: 20_000,
        moneda: 'USD',
        costoOriginalUsd: 20,
        cotizacionAplicada: 1000,
      })
      await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: pBaja.idProducto,
        p_activo: false,
      })

      // N2: producto dado de baja USD sin original (legacy)
      const pBajaSinOrig = await crearProductoConStock(f, f.authenticated, {
        cantidad: 0,
      })
      await sr.from('costo_producto').insert({
        id_tenant: f.tenantId,
        id_producto: pBajaSinOrig.idProducto,
        costo: 15_000,
        moneda: 'USD',
        costo_original_usd: null,
        cotizacion_aplicada: null,
      })
      await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: pBajaSinOrig.idProducto,
        p_activo: false,
      })

      await f.authenticated.rpc('sp_set_cotizacion_manual', { p_valor: 1200, p_ip: null })

      // N3: countProductosCostoUsdVigentes coincide con el SP
      const conteo = await countProductosCostoUsdVigentes(f.authenticated, { puedeVerCostos: true })
      expect(conteo).toEqual({ revaluables: 1, omitidas: 0 })

      const { data: rev1, error: err1 } = await f.authenticated.rpc('sp_revaluar_costos_usd_vigentes')
      expect(err1).toBeNull()
      expect(rev1).toEqual({ revaluados: 1, omitidos_sin_original: 0, sin_cambios: 0 })

      // El de baja conserva su costo anterior
      const { data: cBaja } = await sr
        .from('costo_producto')
        .select('costo')
        .eq('id_producto', pBaja.idProducto)
        .is('vigente_hasta', null)
        .single()
      expect(Number(cBaja?.costo)).toBe(20_000)

      // N4: segunda ejecución informa sin_cambios
      const { data: rev2, error: err2 } = await f.authenticated.rpc('sp_revaluar_costos_usd_vigentes')
      expect(err2).toBeNull()
      expect(rev2).toEqual({ revaluados: 0, omitidos_sin_original: 0, sin_cambios: 1 })
    })

    it('N1: sin precios.editar_cotizacion + inventario.ver_costos → no-permission', async () => {
      const f = await ventaFixture('pbaja04-n1', 0)
      tenantsToClean.push(f.tenantId)
      const sinPerm = await crearUsuarioConPermisos(f, 'sin-cotiz', {
        inventario: ['ver', 'ver_costos'],
      })
      const { error } = await sinPerm.rpc('sp_revaluar_costos_usd_vigentes')
      expect(error?.message).toContain('no-permission')
    })
  })

  // ═══════════════════════════════════════════════════════════════════════════
  // REQ-PBAJA-07 — El error de carga no cuenta como pérdida
  // ═══════════════════════════════════════════════════════════════════════════
  describe('REQ-PBAJA-07 — rf_finanzas_resultados excluye error_carga', () => {
    it('Feliz + N1 + N2 + N3 + N4', async () => {
      const f = await ventaFixture('pbaja07', 2)
      tenantsToClean.push(f.tenantId)

      // Vendemos una unidad primero (N4)
      await f.authenticated.rpc('sp_registrar_venta', {
        p_lineas: [{ id_item: f.items[0], precio_unitario: PRECIO }],
        p_pagos: [{ medio: 'efectivo', monto: PRECIO, id_cuenta_destino: f.idCuenta }],
      })

      const hoy = hoyISO()
      const { data: resBase } = await f.authenticated
        .rpc('rf_finanzas_resultados', { p_desde: hoy, p_hasta: hoy })
        .single()
      const baseGanancia = Number((resBase as Record<string, unknown>).ganancia_final)

      // N1: producto dado de baja como error_carga (2 unidades * 10_000 = 20_000)
      const pErr = await crearProductoConStock(f, f.authenticated, { cantidad: 2, costo: 10_000 })
      await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: pErr.idProducto,
        p_activo: false,
        p_motivo_stock: 'error_carga',
        p_unidades_esperadas: 2,
      })

      const { data: resDespuesErr } = await f.authenticated
        .rpc('rf_finanzas_resultados', { p_desde: hoy, p_hasta: hoy })
        .single()
      expect(Number((resDespuesErr as Record<string, unknown>).bajas_inventario)).toBe(0)
      expect(Number((resDespuesErr as Record<string, unknown>).ganancia_final)).toBe(baseGanancia)

      // Feliz: producto dado de baja como perdida (2 unidades * 10_000 = 20_000)
      const pPerd = await crearProductoConStock(f, f.authenticated, { cantidad: 2, costo: 10_000 })
      await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: pPerd.idProducto,
        p_activo: false,
        p_motivo_stock: 'perdida',
        p_unidades_esperadas: 2,
      })

      const { data: resDespuesPerd } = await f.authenticated
        .rpc('rf_finanzas_resultados', { p_desde: hoy, p_hasta: hoy })
        .single()
      expect(Number((resDespuesPerd as Record<string, unknown>).bajas_inventario)).toBe(20_000)
      expect(Number((resDespuesPerd as Record<string, unknown>).ganancia_final)).toBe(
        baseGanancia - 20_000,
      )

      // N3: baja individual desde sp_registrar_ajuste_inventario (f.items[1], costo COSTO=20_000) sigue contando como pérdida
      const { error: eAj7 } = await f.authenticated.rpc('sp_registrar_ajuste_inventario', {
        p_id_item: f.items[1],
        p_cantidad_sistema: 1,
        p_cantidad_contada: 0,
        p_observaciones: 'Rotura individual',
        p_dar_de_baja: true,
      })
      expect(eAj7).toBeNull()
      const { data: resDespuesIndiv } = await f.authenticated
        .rpc('rf_finanzas_resultados', { p_desde: hoy, p_hasta: hoy })
        .single()
      expect(Number((resDespuesIndiv as Record<string, unknown>).bajas_inventario)).toBe(
        20_000 + COSTO,
      )

      // N2: unidad ya en baja con motivo_baja null sigue contando como pérdida
      const pNull = await crearProductoConStock(f, f.authenticated, { cantidad: 1, costo: 5_000 })
      await sr
        .from('item_producto')
        .update({ estado_item: 'baja', motivo_baja: null })
        .eq('id_item', pNull.items[0])

      const { data: resDespuesNull } = await f.authenticated
        .rpc('rf_finanzas_resultados', { p_desde: hoy, p_hasta: hoy })
        .single()
      expect(Number((resDespuesNull as Record<string, unknown>).bajas_inventario)).toBe(
        20_000 + COSTO + 5_000,
      )
    })
  })

  // ═══════════════════════════════════════════════════════════════════════════
  // REQ-PBAJA-08 — A un producto dado de baja no le entra stock
  // ═══════════════════════════════════════════════════════════════════════════
  describe('REQ-PBAJA-08 — No entra stock a productos dados de baja', () => {
    it('N1 + N2 + N6: sp_confirmar_ingreso rechaza producto de baja, hace rollback y es idempotente si ya confirmado', async () => {
      const f = await ventaFixture('pbaja08-ing', 0)
      tenantsToClean.push(f.tenantId)
      const pActivo = await crearProductoConStock(f, f.authenticated, { cantidad: 0 })
      const pBaja = await crearProductoConStock(f, f.authenticated, { cantidad: 0 })

      const ing = unwrapFixture(
        'ingreso insert',
        await sr
          .from('ingreso_mercaderia')
          .insert({ id_tenant: f.tenantId, tipo_ingreso: 'compra' })
          .select('id_ingreso')
          .single(),
      )
      const idIng = ing.id_ingreso
      const { error: impErr } = await f.authenticated.rpc('sp_importar_remito', {
        p_id_ingreso: idIng,
        p_moneda: 'ARS',
        p_lineas: [
          {
            esNuevo: false,
            idProducto: pActivo.idProducto,
            nombre: 'Prod Activo',
            costoUnitario: 1000,
            partes: [{ talle: null, cantidad: 1 }],
          },
          {
            esNuevo: false,
            idProducto: pBaja.idProducto,
            nombre: 'Prod Baja',
            costoUnitario: 1000,
            partes: [{ talle: null, cantidad: 1 }],
          },
        ],
      })
      expect(impErr).toBeNull()

      await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: pBaja.idProducto,
        p_activo: false,
      })

      // N1 + N2: falla con producto-dado-de-baja y rollback total
      const { error: errConf } = await f.authenticated.rpc('sp_confirmar_ingreso', {
        p_id_ingreso: idIng,
      })
      expect(errConf?.message).toContain('producto-dado-de-baja')

      const { data: ingRow } = await sr
        .from('ingreso_mercaderia')
        .select('confirmado')
        .eq('id_ingreso', idIng)
        .single()
      expect(ingRow?.confirmado).toBe(false)

      const { count: itemsCount } = await sr
        .from('item_producto')
        .select('id_item', { count: 'exact', head: true })
        .eq('id_ingreso', idIng)
      expect(itemsCount).toBe(0)

      // N6: confirmar con activo, luego dar de baja y reconfirmar → 0 (idempotente)
      await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: pBaja.idProducto,
        p_activo: true,
      })
      const { error: errOk } = await f.authenticated.rpc('sp_confirmar_ingreso', {
        p_id_ingreso: idIng,
      })
      expect(errOk).toBeNull()

      // Dar de baja pBaja (con stock) y reconfirmar ingreso
      await f.authenticated.rpc('sp_set_producto_activo', {
        p_id_producto: pBaja.idProducto,
        p_activo: false,
        p_motivo_stock: 'error_carga',
        p_unidades_esperadas: 1,
      })
      const { data: reconf, error: errReconf } = await f.authenticated.rpc(
        'sp_confirmar_ingreso',
        { p_id_ingreso: idIng },
      )
      expect(errReconf).toBeNull()
      expect(reconf).toBe(0)
    })

    it('N3: sp_crear_ingreso_completo con producto dado de baja → producto-dado-de-baja sin cabecera', async () => {
      const f = await ventaFixture('pbaja08-n3', 0)
      tenantsToClean.push(f.tenantId)
      const pBaja = await crearProductoConStock(f, f.authenticated, { cantidad: 0, activo: false })

      const { error } = await f.authenticated.rpc('sp_crear_ingreso_completo', {
        p_tipo_ingreso: 'compra',
        p_lineas: [
          {
            esNuevo: false,
            idProducto: pBaja.idProducto,
            nombre: 'Prod Baja',
            costoUnitario: 1000,
            partes: [{ talle: null, cantidad: 2 }],
          },
        ],
      })
      expect(error?.message).toContain('producto-dado-de-baja')

      const { count } = await sr
        .from('ingreso_mercaderia')
        .select('id_ingreso', { count: 'exact', head: true })
        .eq('id_tenant', f.tenantId)
      expect(count).toBe(0)
    })

    it('N4: sp_crear_stock_directo sobre producto dado de baja → producto-dado-de-baja sin unidades ni costo', async () => {
      const f = await ventaFixture('pbaja08-n4', 0)
      tenantsToClean.push(f.tenantId)
      const pBaja = await crearProductoConStock(f, f.authenticated, { cantidad: 0, activo: false })

      const { error } = await f.authenticated.rpc('sp_crear_stock_directo', {
        p_id_producto: pBaja.idProducto,
        p_costo: 5000,
        p_tipo_ingreso: 'compra',
        p_items: [{ talle: null, cantidad: 2 }],
      })
      expect(error?.message).toContain('producto-dado-de-baja')

      const { count: itemsCount } = await sr
        .from('item_producto')
        .select('id_item', { count: 'exact', head: true })
        .eq('id_producto', pBaja.idProducto)
      expect(itemsCount).toBe(0)

      const { count: costoCount } = await sr
        .from('costo_producto')
        .select('id_costo', { count: 'exact', head: true })
        .eq('id_producto', pBaja.idProducto)
      expect(costoCount).toBe(0)
    })

    it('N5: baja e ingreso simultáneos → nunca queda producto de baja con unidades disponibles de ese ingreso, sin 40P01', async () => {
      const f = await ventaFixture('pbaja08-n5', 0)
      tenantsToClean.push(f.tenantId)
      const p = await crearProductoConStock(f, f.authenticated, { cantidad: 0 })

      const [resBaja, resIng] = await Promise.all([
        f.authenticated.rpc('sp_set_producto_activo', {
          p_id_producto: p.idProducto,
          p_activo: false,
        }),
        f.authenticated.rpc('sp_crear_stock_directo', {
          p_id_producto: p.idProducto,
          p_costo: 5000,
          p_tipo_ingreso: 'compra',
          p_items: [{ talle: null, cantidad: 2 }],
        }),
      ])

      expect(resBaja.error?.message ?? '').not.toContain('40P01')
      expect(resIng.error?.message ?? '').not.toContain('40P01')

      const { data: prod } = await sr
        .from('producto')
        .select('activo')
        .eq('id_producto', p.idProducto)
        .single()
      const { count: disp } = await sr
        .from('item_producto')
        .select('id_item', { count: 'exact', head: true })
        .eq('id_producto', p.idProducto)
        .eq('estado_item', 'disponible')

      // Nunca queda un producto dado de baja con unidades disponibles
      if (!prod?.activo) {
        expect(disp).toBe(0)
      }
    })
  })
})
