import { describe, expect, test } from 'vitest'
import { createServiceRoleTestClient } from '@/lib/dal/supabase-test'
import { hoyISO } from '@/lib/utils/hoy'
import { hasTestDb, signInAs, unwrapFixture, withScopedTenant } from './_helpers'
import { ventaFixture, venderContado } from './_fixtures-ventas'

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

async function estadoItem(sr: ReturnType<typeof createServiceRoleTestClient>, idItem: string) {
  const row = unwrapFixture(
    'item estado',
    await sr.from('item_producto').select('estado_item').eq('id_item', idItem).single(),
  )
  return row.estado_item
}

async function crearOperadorConPermisos(
  sr: ReturnType<typeof createServiceRoleTestClient>,
  tenantId: string,
  prefix: string,
  permisos: Record<string, string[]>,
) {
  const rol = unwrapFixture(
    `rol ${prefix}`,
    await sr
      .from('rol')
      .insert({ id_tenant: tenantId, nombre: withScopedTenant(`rol_${prefix}`), permisos })
      .select('id_rol')
      .single(),
  )
  const email = `${withScopedTenant(prefix)}@example.com`
  const password = 'Fixture-Password-1!'
  const { data: authUser, error: authErr } = await sr.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  })
  expect(authErr).toBeNull()
  unwrapFixture(
    `usuario ${prefix}`,
    await sr
      .from('usuario')
      .insert({
        id_usuario: authUser.user!.id,
        id_tenant: tenantId,
        email,
        nombre_completo: `Op ${prefix}`,
        id_rol: rol.id_rol,
      })
      .select('id_usuario')
      .single(),
  )
  return signInAs({ email, password })
}

async function crearRevendedoraPortal(
  f: Awaited<ReturnType<typeof ventaFixture>>,
  nombre: string,
  items: string[],
) {
  const idRev = unwrapFixture(
    `sp_crear_revendedora (${nombre})`,
    await f.authenticated.rpc('sp_crear_revendedora', {
      p_nombre: nombre,
      p_apellido: 'Portal',
      p_email: `${withScopedTenant(nombre)}@test.com`,
    }),
  )
  const rolRev = unwrapFixture(
    `rolRev (${nombre})`,
    await f.serviceRole
      .from('rol')
      .insert({
        id_tenant: f.tenantId,
        nombre: 'Revendedora',
        permisos: { revendedoras: ['ver_propio', 'vender'] },
      })
      .select('id_rol')
      .single(),
  )
  const email = `${withScopedTenant(`${nombre}_auth`)}@test.com`
  const password = 'Password123!'
  const { data: user, error: errUser } = await f.serviceRole.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  })
  expect(errUser).toBeNull()
  const { error: errEnlazar } = await f.serviceRole.rpc('sp_enlazar_revendedora_usuario', {
    p_id_revendedora: idRev,
    p_id_usuario: user.user!.id,
    p_id_tenant: f.tenantId,
    p_email: email,
    p_nombre: nombre,
    p_id_rol: rolRev.id_rol,
  })
  expect(errEnlazar).toBeNull()

  const k1 = unwrapFixture(
    'crear consignacion',
    await f.authenticated.rpc('sp_crear_consignacion_revendedora_con_items', {
      p_id_revendedora: idRev,
      p_items: items,
      p_periodo_desde: hoyISO(),
    }),
  )
  const { error: errConf } = await f.authenticated.rpc('sp_confirmar_consignacion_revendedora', {
    p_id_consignacion_revendedora: k1,
  })
  expect(errConf).toBeNull()

  const portalClient = await signInAs({ email, password })
  return { idRev, k1, portalClient }
}

describe.skipIf(!hasTestDb)('devoluciones-y-anulaciones (REQ-DEV-01..04)', () => {
  // ─── REQ-DEV-01 ────────────────────────────────────────────────────────────

  test('REQ-DEV-01 (G1): anular venta local con devolución previa mantiene revendida la devuelta y libera la viva', async () => {
    const f = await ventaFixture('G1AnularDev', 2)
    const [campera, jean] = f.items

    const { data: idVentaAna, error: errAna } = await venderContado(f, { items: [campera, jean] })
    expect(errAna).toBeNull()

    const detCampera = unwrapFixture(
      'detalle campera',
      await f.serviceRole
        .from('detalle_venta')
        .select('id_detalle_venta')
        .eq('id_venta', idVentaAna)
        .eq('id_item', campera)
        .single(),
    )

    const { error: errDev } = await f.authenticated.rpc('sp_registrar_devolucion_cliente', {
      p_id_detalle_venta: detCampera.id_detalle_venta,
      p_motivo: 'Talle',
      p_id_cuenta_reintegro: f.idCuenta,
      p_medio_reintegro: 'efectivo',
    })
    expect(errDev).toBeNull()

    const { error: errBea } = await venderContado(f, { items: [campera] })
    expect(errBea).toBeNull()

    const { data: resAnul, error: errAnul } = await f.authenticated.rpc('sp_anular_venta', {
      p_id_venta: idVentaAna,
      p_motivo: 'Anulación G1',
    })
    expect(errAnul).toBeNull()
    expect(resAnul?.total_reintegrado).toBe(f.precio)
    expect(resAnul?.consignaciones_reabiertas).toBe(0)

    expect(await estadoItem(f.serviceRole, campera)).toBe('vendido')
    expect(await estadoItem(f.serviceRole, jean)).toBe('disponible')
  })

  test('REQ-DEV-01 (G2): anular venta local con cambio previo mantiene revendida la original y libera la nueva', async () => {
    const f = await ventaFixture('G2AnularCambio', 2)
    const [c1, c2] = f.items

    const { data: idVentaAna, error: errAna } = await venderContado(f, { items: [c1] })
    expect(errAna).toBeNull()

    const detC1 = unwrapFixture(
      'detalle c1',
      await f.serviceRole
        .from('detalle_venta')
        .select('id_detalle_venta')
        .eq('id_venta', idVentaAna)
        .single(),
    )

    const { error: errCambio } = await f.authenticated.rpc('sp_registrar_cambio', {
      p_id_detalle_original: detC1.id_detalle_venta,
      p_id_item_entregado: c2,
      p_motivo: 'Cambio G2',
    })
    expect(errCambio).toBeNull()

    const { error: errBea } = await venderContado(f, { items: [c1] })
    expect(errBea).toBeNull()

    // Rol con SOLO el permiso de la operación (ventas.editar)
    const soloVentasEditar = await crearOperadorConPermisos(f.serviceRole, f.tenantId, 'AnulSolo', {
      ventas: ['editar'],
    })

    const { data: resAnul, error: errAnul } = await soloVentasEditar.rpc('sp_anular_venta', {
      p_id_venta: idVentaAna,
      p_motivo: 'Anulación G2',
    })
    expect(errAnul).toBeNull()
    expect(resAnul?.total_reintegrado).toBe(f.precio)

    expect(await estadoItem(f.serviceRole, c1)).toBe('vendido')
    expect(await estadoItem(f.serviceRole, c2)).toBe('disponible')
  })

  test('REQ-DEV-01 (Feliz sin reversas): anular venta devuelve todas sus prendas', async () => {
    const f = await ventaFixture('AnulSinRev', 2)
    const { data: idVenta, error: errV } = await venderContado(f)
    expect(errV).toBeNull()

    const { data: res, error } = await f.authenticated.rpc('sp_anular_venta', {
      p_id_venta: idVenta,
      p_motivo: 'Sin reversas',
    })
    expect(error).toBeNull()
    expect(res?.total_reintegrado).toBe(f.precio * 2)
    expect(await estadoItem(f.serviceRole, f.items[0])).toBe('disponible')
    expect(await estadoItem(f.serviceRole, f.items[1])).toBe('disponible')
  })

  test('REQ-DEV-01 + REQ-DEV-04 (G3 / N1): anular venta revendedora con cambio previo reabre consignación cerrada y no libera la cambiada', async () => {
    const f = await ventaFixture('G3RevAnular', 2)
    await habilitarModuloRevendedoras(f.tenantId)
    const [a1, a2] = f.items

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

    const { data: idVentaClara, error: errV1 } = await f.authenticated.rpc('sp_registrar_venta', {
      p_lineas: [{ id_item: a1 }],
      p_canal: 'revendedora',
      p_id_revendedora: idRev,
    })
    expect(errV1).toBeNull()

    const detA1 = unwrapFixture(
      'detalle A1',
      await f.serviceRole
        .from('detalle_venta')
        .select('id_detalle_venta')
        .eq('id_venta', idVentaClara)
        .single(),
    )

    const { error: errCambio } = await f.authenticated.rpc('sp_registrar_cambio', {
      p_id_detalle_original: detA1.id_detalle_venta,
      p_id_item_entregado: a2,
    })
    expect(errCambio).toBeNull()

    const { error: errDevA1 } = await f.authenticated.rpc('sp_registrar_devolucion_revendedora', {
      p_id_consignacion_revendedora: k1,
      p_items: [a1],
    })
    expect(errDevA1).toBeNull()

    const { error: errBea } = await venderContado(f, { items: [a1] })
    expect(errBea).toBeNull()

    const { error: errCerrar } = await f.authenticated.rpc('sp_cerrar_consignacion_revendedora', {
      p_id_consignacion_revendedora: k1,
    })
    expect(errCerrar).toBeNull()

    const { data: resAnul, error: errAnul } = await f.authenticated.rpc('sp_anular_venta', {
      p_id_venta: idVentaClara,
      p_motivo: 'Anulación G3',
    })
    expect(errAnul).toBeNull()
    expect(resAnul?.total_reintegrado).toBe(0)
    expect(resAnul?.consignaciones_reabiertas).toBe(1)

    expect(await estadoItem(f.serviceRole, a1)).toBe('vendido')
    expect(await estadoItem(f.serviceRole, a2)).toBe('en_revendedora')

    const k1Row = unwrapFixture(
      'k1 estado',
      await f.serviceRole
        .from('consignacion_revendedora')
        .select('estado, fecha_cierre')
        .eq('id_consignacion_revendedora', k1)
        .single(),
    )
    expect(k1Row.estado).toBe('abierta')
    expect(k1Row.fecha_cierre).toBeNull()

    const { error: errDevA2 } = await f.authenticated.rpc('sp_registrar_devolucion_revendedora', {
      p_id_consignacion_revendedora: k1,
      p_items: [a2],
    })
    expect(errDevA2).toBeNull()
    expect(await estadoItem(f.serviceRole, a2)).toBe('disponible')
  })

  test('REQ-DEV-01 N2: cambios encadenados A→B→C → al anular vuelve solo C', async () => {
    const f = await ventaFixture('Req01N2', 3)
    const [a, b, c] = f.items

    const { data: idVenta } = await venderContado(f, { items: [a] })
    const detA = unwrapFixture(
      'detA',
      await f.serviceRole
        .from('detalle_venta')
        .select('id_detalle_venta')
        .eq('id_venta', idVenta)
        .eq('id_item', a)
        .single(),
    )

    const { data: cam1, error: err1 } = await f.authenticated.rpc('sp_registrar_cambio', {
      p_id_detalle_original: detA.id_detalle_venta,
      p_id_item_entregado: b,
    })
    expect(err1).toBeNull()

    const { error: err2 } = await f.authenticated.rpc('sp_registrar_cambio', {
      p_id_detalle_original: cam1.id_detalle_nuevo,
      p_id_item_entregado: c,
    })
    expect(err2).toBeNull()

    // A es revendido para probar que no se toca
    await venderContado(f, { items: [a] })

    const { error: errAnul } = await f.authenticated.rpc('sp_anular_venta', {
      p_id_venta: idVenta,
      p_motivo: 'N2',
    })
    expect(errAnul).toBeNull()

    expect(await estadoItem(f.serviceRole, a)).toBe('vendido')
    expect(await estadoItem(f.serviceRole, b)).toBe('disponible')
    expect(await estadoItem(f.serviceRole, c)).toBe('disponible')
  })

  test('REQ-DEV-01 N3: cambio ida y vuelta A→B→A en la misma venta → al anular vuelve A una sola vez', async () => {
    const f = await ventaFixture('Req01N3', 2)
    const [a, b] = f.items

    const { data: idVenta } = await venderContado(f, { items: [a] })
    const detA = unwrapFixture(
      'detA',
      await f.serviceRole
        .from('detalle_venta')
        .select('id_detalle_venta')
        .eq('id_venta', idVenta)
        .eq('id_item', a)
        .single(),
    )

    const { data: cam1, error: err1 } = await f.authenticated.rpc('sp_registrar_cambio', {
      p_id_detalle_original: detA.id_detalle_venta,
      p_id_item_entregado: b,
    })
    expect(err1).toBeNull()

    const { error: err2 } = await f.authenticated.rpc('sp_registrar_cambio', {
      p_id_detalle_original: cam1.id_detalle_nuevo,
      p_id_item_entregado: a,
    })
    expect(err2).toBeNull()

    const { error: errAnul } = await f.authenticated.rpc('sp_anular_venta', {
      p_id_venta: idVenta,
      p_motivo: 'N3',
    })
    expect(errAnul).toBeNull()

    expect(await estadoItem(f.serviceRole, a)).toBe('disponible')
    expect(await estadoItem(f.serviceRole, b)).toBe('disponible')

    const { data: movs } = await f.serviceRole
      .from('movimiento_item')
      .select('id_movimiento')
      .eq('id_item', a)
      .eq('referencia_id', idVenta)
      .eq('referencia_tipo', 'anulacion_venta')
    expect(movs).toHaveLength(1)
  })

  test('REQ-DEV-01 N4: prenda devuelta y todavía no revendida → al anular queda como estaba sin movimiento nuevo', async () => {
    const f = await ventaFixture('Req01N4', 2)
    const [a, b] = f.items

    const { data: idVenta } = await venderContado(f, { items: [a, b] })
    const detA = unwrapFixture(
      'detA',
      await f.serviceRole
        .from('detalle_venta')
        .select('id_detalle_venta')
        .eq('id_venta', idVenta)
        .eq('id_item', a)
        .single(),
    )

    // Devolver A como fallada ('devuelto_cliente')
    const { error: errDev } = await f.authenticated.rpc('sp_registrar_devolucion_cliente', {
      p_id_detalle_venta: detA.id_detalle_venta,
      p_id_cuenta_reintegro: f.idCuenta,
      p_medio_reintegro: 'efectivo',
      p_estado_destino: 'devuelto_cliente',
    })
    expect(errDev).toBeNull()

    const { error: errAnul } = await f.authenticated.rpc('sp_anular_venta', {
      p_id_venta: idVenta,
      p_motivo: 'N4',
    })
    expect(errAnul).toBeNull()

    expect(await estadoItem(f.serviceRole, a)).toBe('devuelto_cliente')
    expect(await estadoItem(f.serviceRole, b)).toBe('disponible')

    const { data: movsA } = await f.serviceRole
      .from('movimiento_item')
      .select('id_movimiento')
      .eq('id_item', a)
      .eq('referencia_tipo', 'anulacion_venta')
    expect(movsA).toHaveLength(0)
  })

  test('REQ-DEV-01 N5: todas las líneas ya devueltas → venta anulada, ningún ítem se mueve, total_reintegrado 0', async () => {
    const f = await ventaFixture('Req01N5', 1)
    const { data: idVenta } = await venderContado(f)
    const det = unwrapFixture(
      'det',
      await f.serviceRole.from('detalle_venta').select('id_detalle_venta').eq('id_venta', idVenta).single(),
    )

    await f.authenticated.rpc('sp_registrar_devolucion_cliente', {
      p_id_detalle_venta: det.id_detalle_venta,
      p_id_cuenta_reintegro: f.idCuenta,
      p_medio_reintegro: 'efectivo',
      p_estado_destino: 'devuelto_cliente',
    })

    const { data: resAnul, error } = await f.authenticated.rpc('sp_anular_venta', {
      p_id_venta: idVenta,
      p_motivo: 'N5',
    })
    expect(error).toBeNull()
    expect(resAnul?.total_reintegrado).toBe(0)
    expect(await estadoItem(f.serviceRole, f.items[0])).toBe('devuelto_cliente')

    const ventaRow = unwrapFixture(
      'venta anulada',
      await f.serviceRole.from('venta').select('estado_venta').eq('id_venta', idVenta).single(),
    )
    expect(ventaRow.estado_venta).toBe('anulada')
  })

  test('REQ-DEV-01 N6: segunda anulación es idempotente (total_reintegrado 0, sin movimientos)', async () => {
    const f = await ventaFixture('Req01N6', 1)
    const { data: idVenta } = await venderContado(f)

    const { error: err1 } = await f.authenticated.rpc('sp_anular_venta', { p_id_venta: idVenta })
    expect(err1).toBeNull()

    const { data: res2, error: err2 } = await f.authenticated.rpc('sp_anular_venta', { p_id_venta: idVenta })
    expect(err2).toBeNull()
    expect(res2?.total_reintegrado).toBe(0)
    expect(res2?.consignaciones_reabiertas).toBe(0)

    const { data: movs } = await f.serviceRole
      .from('movimiento_item')
      .select('id_movimiento')
      .eq('id_item', f.items[0])
      .eq('referencia_tipo', 'anulacion_venta')
    expect(movs).toHaveLength(1)
  })

  test('REQ-DEV-01 N8: anular venta de otro tenant responde venta-not-found', async () => {
    const f1 = await ventaFixture('Req01N8A', 1)
    const f2 = await ventaFixture('Req01N8B', 1)
    const { data: idVenta1 } = await venderContado(f1)

    const { error } = await f2.authenticated.rpc('sp_anular_venta', { p_id_venta: idVenta1 })
    expect(error?.message).toContain('venta-not-found')
  })

  // ─── REQ-DEV-02 ────────────────────────────────────────────────────────────

  test('REQ-DEV-02 (por defecto / N7): la devolución del cliente repone la prenda a disponible', async () => {
    const f = await ventaFixture('DevRepone', 1)
    const { data: idVenta, error: errV } = await venderContado(f)
    expect(errV).toBeNull()

    const det = unwrapFixture(
      'detalle_venta',
      await f.serviceRole.from('detalle_venta').select('id_detalle_venta').eq('id_venta', idVenta).single(),
    )

    const { data, error } = await f.authenticated.rpc('sp_registrar_devolucion_cliente', {
      p_id_detalle_venta: det.id_detalle_venta,
      p_motivo: 'No le gustó',
      p_id_cuenta_reintegro: f.idCuenta,
      p_medio_reintegro: 'efectivo',
    })
    expect(error).toBeNull()
    expect(data?.reintegro).toBe(f.precio)
    expect(data?.estado_item).toBe('disponible')
    expect(await estadoItem(f.serviceRole, f.items[0])).toBe('disponible')

    const { data: movs } = await f.serviceRole
      .from('movimiento_item')
      .select('referencia_tipo, estado_hasta')
      .eq('id_item', f.items[0])
      .eq('referencia_id', det.id_detalle_venta)
    expect(movs).toHaveLength(1)
    expect(movs![0].referencia_tipo).toBe('devolucion_cliente')
    expect(movs![0].estado_hasta).toBe('disponible')
  })

  test('REQ-DEV-02 (G5): devolución con p_estado_destino devuelto_cliente deja en revisión', async () => {
    const f = await ventaFixture('Req02G5', 1)
    const { data: idVenta } = await venderContado(f)
    const det = unwrapFixture(
      'det',
      await f.serviceRole.from('detalle_venta').select('id_detalle_venta').eq('id_venta', idVenta).single(),
    )

    const { data, error } = await f.authenticated.rpc('sp_registrar_devolucion_cliente', {
      p_id_detalle_venta: det.id_detalle_venta,
      p_motivo: 'Fallada',
      p_id_cuenta_reintegro: f.idCuenta,
      p_medio_reintegro: 'efectivo',
      p_estado_destino: 'devuelto_cliente',
    })
    expect(error).toBeNull()
    expect(data?.estado_item).toBe('devuelto_cliente')
    expect(await estadoItem(f.serviceRole, f.items[0])).toBe('devuelto_cliente')
  })

  test('REQ-DEV-02 N1: p_estado_destino inválido o null responde invalid-transition', async () => {
    const f = await ventaFixture('Req02N1', 1)
    const { data: idVenta } = await venderContado(f)
    const det = unwrapFixture(
      'det',
      await f.serviceRole.from('detalle_venta').select('id_detalle_venta').eq('id_venta', idVenta).single(),
    )

    for (const destino of ['vendido', 'baja', 'devuelto', 'reservado', 'en_revendedora', null]) {
      const { error } = await f.authenticated.rpc('sp_registrar_devolucion_cliente', {
        p_id_detalle_venta: det.id_detalle_venta,
        p_id_cuenta_reintegro: f.idCuenta,
        p_medio_reintegro: 'efectivo',
        p_estado_destino: destino,
      })
      expect(error?.message, `destino=${destino}`).toContain('invalid-transition')
    }
    expect(await estadoItem(f.serviceRole, f.items[0])).toBe('vendido')
  })

  test('REQ-DEV-02 N2: devolver la misma línea dos veces responde detalle-ya-devuelto incluso si ya se revendió', async () => {
    const f = await ventaFixture('Req02N2', 1)
    const { data: idVenta } = await venderContado(f)
    const det = unwrapFixture(
      'det',
      await f.serviceRole.from('detalle_venta').select('id_detalle_venta').eq('id_venta', idVenta).single(),
    )

    const { error: err1 } = await f.authenticated.rpc('sp_registrar_devolucion_cliente', {
      p_id_detalle_venta: det.id_detalle_venta,
      p_id_cuenta_reintegro: f.idCuenta,
      p_medio_reintegro: 'efectivo',
    })
    expect(err1).toBeNull()

    // Sin revender (ítem está disponible, no vendido)
    const { error: err2 } = await f.authenticated.rpc('sp_registrar_devolucion_cliente', {
      p_id_detalle_venta: det.id_detalle_venta,
      p_id_cuenta_reintegro: f.idCuenta,
      p_medio_reintegro: 'efectivo',
    })
    expect(err2?.message).toContain('detalle-ya-devuelto')

    // Revendida (ítem vuelve a vendido en otra venta)
    await venderContado(f)
    const { error: err3 } = await f.authenticated.rpc('sp_registrar_devolucion_cliente', {
      p_id_detalle_venta: det.id_detalle_venta,
      p_id_cuenta_reintegro: f.idCuenta,
      p_medio_reintegro: 'efectivo',
    })
    expect(err3?.message).toContain('detalle-ya-devuelto')
  })

  test('REQ-DEV-02 N3: operador sin ventas.editar responde no-permission', async () => {
    const f = await ventaFixture('Req02N3', 1)
    const { data: idVenta } = await venderContado(f)
    const det = unwrapFixture(
      'det',
      await f.serviceRole.from('detalle_venta').select('id_detalle_venta').eq('id_venta', idVenta).single(),
    )

    const sinPermiso = await crearOperadorConPermisos(f.serviceRole, f.tenantId, 'SinEdit', {
      ventas: ['ver'],
    })

    const { error } = await sinPermiso.rpc('sp_registrar_devolucion_cliente', {
      p_id_detalle_venta: det.id_detalle_venta,
      p_id_cuenta_reintegro: f.idCuenta,
      p_medio_reintegro: 'efectivo',
    })
    expect(error?.message).toContain('no-permission')
  })

  test('REQ-DEV-02 N4: devolución sobre venta de revendedora responde devolucion-venta-revendedora', async () => {
    const f = await ventaFixture('Req02N4', 1)
    await habilitarModuloRevendedoras(f.tenantId)
    const { data: idRev } = await f.authenticated.rpc('sp_crear_revendedora', {
      p_nombre: 'Clara',
      p_apellido: 'N4',
    })
    const { data: k1 } = await f.authenticated.rpc('sp_crear_consignacion_revendedora_con_items', {
      p_id_revendedora: idRev,
      p_items: [f.items[0]],
      p_periodo_desde: hoyISO(),
    })
    await f.authenticated.rpc('sp_confirmar_consignacion_revendedora', {
      p_id_consignacion_revendedora: k1,
    })
    const { data: idVenta } = await f.authenticated.rpc('sp_registrar_venta', {
      p_lineas: [{ id_item: f.items[0] }],
      p_canal: 'revendedora',
      p_id_revendedora: idRev,
    })
    const det = unwrapFixture(
      'det',
      await f.serviceRole.from('detalle_venta').select('id_detalle_venta').eq('id_venta', idVenta).single(),
    )

    const { error } = await f.authenticated.rpc('sp_registrar_devolucion_cliente', {
      p_id_detalle_venta: det.id_detalle_venta,
    })
    expect(error?.message).toContain('devolucion-venta-revendedora')
  })

  test('REQ-DEV-02 N5: línea de otro tenant responde detalle-venta-not-found', async () => {
    const f1 = await ventaFixture('Req02N5A', 1)
    const f2 = await ventaFixture('Req02N5B', 1)
    const { data: idVenta1 } = await venderContado(f1)
    const det1 = unwrapFixture(
      'det1',
      await f1.serviceRole.from('detalle_venta').select('id_detalle_venta').eq('id_venta', idVenta1).single(),
    )

    const { error } = await f2.authenticated.rpc('sp_registrar_devolucion_cliente', {
      p_id_detalle_venta: det1.id_detalle_venta,
    })
    expect(error?.message).toContain('detalle-venta-not-found')
  })

  test('REQ-DEV-02 N6: prenda en consignación devuelta queda disponible y sella devolucion_venta_costo', async () => {
    const f = await ventaFixture('Req02N6', 1, { tipoIngreso: 'consignacion' })
    const { data: idVenta } = await venderContado(f)
    const det = unwrapFixture(
      'det',
      await f.serviceRole.from('detalle_venta').select('id_detalle_venta').eq('id_venta', idVenta).single(),
    )

    const { data, error } = await f.authenticated.rpc('sp_registrar_devolucion_cliente', {
      p_id_detalle_venta: det.id_detalle_venta,
      p_id_cuenta_reintegro: f.idCuenta,
      p_medio_reintegro: 'efectivo',
    })
    expect(error).toBeNull()
    expect(data?.estado_item).toBe('disponible')
    expect(await estadoItem(f.serviceRole, f.items[0])).toBe('disponible')

    const devRow = unwrapFixture(
      'devolucion_venta',
      await f.serviceRole
        .from('devolucion_venta')
        .select('id_devolucion')
        .eq('id_venta', idVenta)
        .single(),
    )
    const { data: devCosto } = await f.serviceRole
      .from('devolucion_venta_costo')
      .select('costo_recuperado')
      .eq('id_devolucion', devRow.id_devolucion)
    expect(devCosto).toHaveLength(1)
    expect(devCosto![0].costo_recuperado).toBe(f.costo)
  })

  // ─── REQ-DEV-03 ────────────────────────────────────────────────────────────

  test('REQ-DEV-03 (G6): cambio en local con p_estado_original devuelto_cliente deja la original en revisión', async () => {
    const f = await ventaFixture('Req03G6', 2)
    const [c1, c2] = f.items
    const { data: idVenta } = await venderContado(f, { items: [c1] })
    const det = unwrapFixture(
      'det',
      await f.serviceRole.from('detalle_venta').select('id_detalle_venta').eq('id_venta', idVenta).single(),
    )

    const { data, error } = await f.authenticated.rpc('sp_registrar_cambio', {
      p_id_detalle_original: det.id_detalle_venta,
      p_id_item_entregado: c2,
      p_motivo: 'Fallada',
      p_estado_original: 'devuelto_cliente',
    })
    expect(error).toBeNull()
    expect(data?.consignaciones_reabiertas).toBe(0)
    expect(await estadoItem(f.serviceRole, c1)).toBe('devuelto_cliente')
    expect(await estadoItem(f.serviceRole, c2)).toBe('vendido')
  })

  test('REQ-DEV-03 N1: p_estado_original inválido o null responde invalid-transition', async () => {
    const f = await ventaFixture('Req03N1', 2)
    const [c1, c2] = f.items
    const { data: idVenta } = await venderContado(f, { items: [c1] })
    const det = unwrapFixture(
      'det',
      await f.serviceRole.from('detalle_venta').select('id_detalle_venta').eq('id_venta', idVenta).single(),
    )

    for (const estado of ['vendido', 'baja', 'devuelto', 'reservado', 'en_revendedora', null]) {
      const { error } = await f.authenticated.rpc('sp_registrar_cambio', {
        p_id_detalle_original: det.id_detalle_venta,
        p_id_item_entregado: c2,
        p_estado_original: estado,
      })
      expect(error?.message, `estado=${estado}`).toContain('invalid-transition')
    }
  })

  test('REQ-DEV-03 N2: cambio en venta de revendedora con devuelto_cliente responde invalid-transition', async () => {
    const f = await ventaFixture('Req03N2', 2)
    await habilitarModuloRevendedoras(f.tenantId)
    const [a1, a2] = f.items
    const { data: idRev } = await f.authenticated.rpc('sp_crear_revendedora', {
      p_nombre: 'Clara',
      p_apellido: 'Req03N2',
    })
    const { data: k1 } = await f.authenticated.rpc('sp_crear_consignacion_revendedora_con_items', {
      p_id_revendedora: idRev,
      p_items: [a1, a2],
      p_periodo_desde: hoyISO(),
    })
    await f.authenticated.rpc('sp_confirmar_consignacion_revendedora', {
      p_id_consignacion_revendedora: k1,
    })
    const { data: idVenta } = await f.authenticated.rpc('sp_registrar_venta', {
      p_lineas: [{ id_item: a1 }],
      p_canal: 'revendedora',
      p_id_revendedora: idRev,
    })
    const det = unwrapFixture(
      'det',
      await f.serviceRole.from('detalle_venta').select('id_detalle_venta').eq('id_venta', idVenta).single(),
    )

    const { error } = await f.authenticated.rpc('sp_registrar_cambio', {
      p_id_detalle_original: det.id_detalle_venta,
      p_id_item_entregado: a2,
      p_estado_original: 'devuelto_cliente',
    })
    expect(error?.message).toContain('invalid-transition')
  })

  // ─── REQ-DEV-04 ────────────────────────────────────────────────────────────

  test('REQ-DEV-04 (G4): cambio sobre consignación cerrada reabre la consignación y permite devolver la prenda', async () => {
    const f = await ventaFixture('G4RevCambio', 2)
    await habilitarModuloRevendedoras(f.tenantId)
    const [a1, a3] = f.items

    const { data: idRev } = await f.authenticated.rpc('sp_crear_revendedora', {
      p_nombre: 'Clara',
      p_apellido: 'G4',
    })

    const { data: k1 } = await f.authenticated.rpc('sp_crear_consignacion_revendedora_con_items', {
      p_id_revendedora: idRev,
      p_items: [a1],
      p_periodo_desde: hoyISO(),
    })
    await f.authenticated.rpc('sp_confirmar_consignacion_revendedora', {
      p_id_consignacion_revendedora: k1,
    })

    const { data: idVenta, error: errV } = await f.authenticated.rpc('sp_registrar_venta', {
      p_lineas: [{ id_item: a1 }],
      p_canal: 'revendedora',
      p_id_revendedora: idRev,
    })
    expect(errV).toBeNull()

    const { error: errCerrar } = await f.authenticated.rpc('sp_cerrar_consignacion_revendedora', {
      p_id_consignacion_revendedora: k1,
    })
    expect(errCerrar).toBeNull()

    const { data: k2 } = await f.authenticated.rpc('sp_crear_consignacion_revendedora_con_items', {
      p_id_revendedora: idRev,
      p_items: [a3],
      p_periodo_desde: hoyISO(),
    })
    await f.authenticated.rpc('sp_confirmar_consignacion_revendedora', {
      p_id_consignacion_revendedora: k2,
    })

    const detA1 = unwrapFixture(
      'detalle A1',
      await f.serviceRole.from('detalle_venta').select('id_detalle_venta').eq('id_venta', idVenta).single(),
    )

    const { data: resCambio, error: errCambio } = await f.authenticated.rpc('sp_registrar_cambio', {
      p_id_detalle_original: detA1.id_detalle_venta,
      p_id_item_entregado: a3,
    })
    expect(errCambio).toBeNull()
    expect(resCambio?.consignaciones_reabiertas).toBe(1)

    expect(await estadoItem(f.serviceRole, a1)).toBe('en_revendedora')
    expect(await estadoItem(f.serviceRole, a3)).toBe('vendido')

    const k1Row = unwrapFixture(
      'k1 estado',
      await f.serviceRole
        .from('consignacion_revendedora')
        .select('estado, fecha_cierre')
        .eq('id_consignacion_revendedora', k1)
        .single(),
    )
    expect(k1Row.estado).toBe('abierta')
    expect(k1Row.fecha_cierre).toBeNull()

    const { error: errDevA1 } = await f.authenticated.rpc('sp_registrar_devolucion_revendedora', {
      p_id_consignacion_revendedora: k1,
      p_items: [a1],
    })
    expect(errDevA1).toBeNull()
    expect(await estadoItem(f.serviceRole, a1)).toBe('disponible')
  })

  test('REQ-DEV-04 N1: consignación abierta → no cambia, no se audita reabrir, consignaciones_reabiertas 0', async () => {
    // Dos prendas y se vende una: con una sola, la consignación se cierra al
    // vender la última (00187) y ya no sería el caso "abierta".
    const f = await ventaFixture('Req04N1', 2)
    await habilitarModuloRevendedoras(f.tenantId)
    const { data: idRev } = await f.authenticated.rpc('sp_crear_revendedora', {
      p_nombre: 'Clara',
      p_apellido: 'N1',
    })
    const { data: k1 } = await f.authenticated.rpc('sp_crear_consignacion_revendedora_con_items', {
      p_id_revendedora: idRev,
      p_items: f.items,
      p_periodo_desde: hoyISO(),
    })
    await f.authenticated.rpc('sp_confirmar_consignacion_revendedora', {
      p_id_consignacion_revendedora: k1,
    })
    const { data: idVenta } = await f.authenticated.rpc('sp_registrar_venta', {
      p_lineas: [{ id_item: f.items[0] }],
      p_canal: 'revendedora',
      p_id_revendedora: idRev,
    })

    const { data: res, error } = await f.authenticated.rpc('sp_anular_venta', { p_id_venta: idVenta })
    expect(error).toBeNull()
    expect(res?.consignaciones_reabiertas).toBe(0)

    const { data: aud } = await f.serviceRole
      .from('auditoria')
      .select('id_auditoria')
      .eq('entidad', 'consignacion_revendedora')
      .eq('entidad_id', k1)
      .eq('accion', 'reabrir')
    expect(aud).toHaveLength(0)
  })

  test('REQ-DEV-04 N2: dos prendas de la misma consignación cerrada → se reabre y audita una sola vez', async () => {
    const f = await ventaFixture('Req04N2', 2)
    await habilitarModuloRevendedoras(f.tenantId)
    const { data: idRev } = await f.authenticated.rpc('sp_crear_revendedora', {
      p_nombre: 'Clara',
      p_apellido: 'N2',
    })
    const { data: k1 } = await f.authenticated.rpc('sp_crear_consignacion_revendedora_con_items', {
      p_id_revendedora: idRev,
      p_items: f.items,
      p_periodo_desde: hoyISO(),
    })
    await f.authenticated.rpc('sp_confirmar_consignacion_revendedora', {
      p_id_consignacion_revendedora: k1,
    })
    const { data: idVenta } = await f.authenticated.rpc('sp_registrar_venta', {
      p_lineas: f.items.map((id_item) => ({ id_item })),
      p_canal: 'revendedora',
      p_id_revendedora: idRev,
    })
    await f.authenticated.rpc('sp_cerrar_consignacion_revendedora', {
      p_id_consignacion_revendedora: k1,
    })

    const { data: res, error } = await f.authenticated.rpc('sp_anular_venta', { p_id_venta: idVenta })
    expect(error).toBeNull()
    expect(res?.consignaciones_reabiertas).toBe(1)

    const { data: aud } = await f.serviceRole
      .from('auditoria')
      .select('id_auditoria')
      .eq('entidad', 'consignacion_revendedora')
      .eq('entidad_id', k1)
      .eq('accion', 'reabrir')
    expect(aud).toHaveLength(1)
  })

  test('REQ-DEV-04 N3: prendas de dos consignaciones cerradas → se reabren las dos', async () => {
    const f = await ventaFixture('Req04N3', 2)
    await habilitarModuloRevendedoras(f.tenantId)
    const { data: idRev } = await f.authenticated.rpc('sp_crear_revendedora', {
      p_nombre: 'Clara',
      p_apellido: 'N3',
    })
    const { data: k1 } = await f.authenticated.rpc('sp_crear_consignacion_revendedora_con_items', {
      p_id_revendedora: idRev,
      p_items: [f.items[0]],
      p_periodo_desde: hoyISO(),
    })
    await f.authenticated.rpc('sp_confirmar_consignacion_revendedora', {
      p_id_consignacion_revendedora: k1,
    })
    const { data: k2 } = await f.authenticated.rpc('sp_crear_consignacion_revendedora_con_items', {
      p_id_revendedora: idRev,
      p_items: [f.items[1]],
      p_periodo_desde: hoyISO(),
    })
    await f.authenticated.rpc('sp_confirmar_consignacion_revendedora', {
      p_id_consignacion_revendedora: k2,
    })

    const { data: idVenta } = await f.authenticated.rpc('sp_registrar_venta', {
      p_lineas: f.items.map((id_item) => ({ id_item })),
      p_canal: 'revendedora',
      p_id_revendedora: idRev,
    })
    await f.authenticated.rpc('sp_cerrar_consignacion_revendedora', { p_id_consignacion_revendedora: k1 })
    await f.authenticated.rpc('sp_cerrar_consignacion_revendedora', { p_id_consignacion_revendedora: k2 })

    const { data: res, error } = await f.authenticated.rpc('sp_anular_venta', { p_id_venta: idVenta })
    expect(error).toBeNull()
    expect(res?.consignaciones_reabiertas).toBe(2)
  })

  test('REQ-DEV-04 N4: revendedora anula su propia venta desde el portal → también se reabre', async () => {
    const f = await ventaFixture('Req04N4', 1)
    await habilitarModuloRevendedoras(f.tenantId)
    const { k1, portalClient } = await crearRevendedoraPortal(f, 'PortalN4', [f.items[0]])

    const { data: idVenta, error: errV } = await portalClient.rpc('sp_registrar_venta_revendedora', {
      p_items: [f.items[0]],
    })
    expect(errV).toBeNull()

    await f.authenticated.rpc('sp_cerrar_consignacion_revendedora', { p_id_consignacion_revendedora: k1 })

    const { data: res, error: errAnul } = await portalClient.rpc('sp_anular_venta_revendedora', {
      p_id_venta: idVenta,
      p_motivo: 'Portal N4',
    })
    expect(errAnul).toBeNull()
    expect(res?.consignaciones_reabiertas).toBe(1)

    const k1Row = unwrapFixture(
      'k1',
      await f.serviceRole
        .from('consignacion_revendedora')
        .select('estado, fecha_cierre')
        .eq('id_consignacion_revendedora', k1)
        .single(),
    )
    expect(k1Row.estado).toBe('abierta')
    expect(k1Row.fecha_cierre).toBeNull()
  })

  test('REQ-DEV-04 N5: revendedora dada de baja → se reabre igual y el local puede registrar la devolución', async () => {
    const f = await ventaFixture('Req04N5', 1)
    await habilitarModuloRevendedoras(f.tenantId)
    const { data: idRev } = await f.authenticated.rpc('sp_crear_revendedora', {
      p_nombre: 'Clara',
      p_apellido: 'N5',
    })
    const { data: k1 } = await f.authenticated.rpc('sp_crear_consignacion_revendedora_con_items', {
      p_id_revendedora: idRev,
      p_items: [f.items[0]],
      p_periodo_desde: hoyISO(),
    })
    await f.authenticated.rpc('sp_confirmar_consignacion_revendedora', {
      p_id_consignacion_revendedora: k1,
    })
    const { data: idVenta } = await f.authenticated.rpc('sp_registrar_venta', {
      p_lineas: [{ id_item: f.items[0] }],
      p_canal: 'revendedora',
      p_id_revendedora: idRev,
    })
    await f.authenticated.rpc('sp_cerrar_consignacion_revendedora', { p_id_consignacion_revendedora: k1 })

    // Dar de baja lógica a la revendedora
    await f.serviceRole.from('revendedora').update({ activo: false }).eq('id_revendedora', idRev)

    const { data: res, error } = await f.authenticated.rpc('sp_anular_venta', { p_id_venta: idVenta })
    expect(error).toBeNull()
    expect(res?.consignaciones_reabiertas).toBe(1)

    const { error: errDev } = await f.authenticated.rpc('sp_registrar_devolucion_revendedora', {
      p_id_consignacion_revendedora: k1,
      p_items: [f.items[0]],
    })
    expect(errDev).toBeNull()
    expect(await estadoItem(f.serviceRole, f.items[0])).toBe('disponible')
  })

  test('REQ-DEV-04 N6: rol con solo ventas.editar sin permisos de revendedoras → reabre la consignación igual', async () => {
    const f = await ventaFixture('Req04N6', 1)
    await habilitarModuloRevendedoras(f.tenantId)
    const { data: idRev } = await f.authenticated.rpc('sp_crear_revendedora', {
      p_nombre: 'Clara',
      p_apellido: 'N6',
    })
    const { data: k1 } = await f.authenticated.rpc('sp_crear_consignacion_revendedora_con_items', {
      p_id_revendedora: idRev,
      p_items: [f.items[0]],
      p_periodo_desde: hoyISO(),
    })
    await f.authenticated.rpc('sp_confirmar_consignacion_revendedora', {
      p_id_consignacion_revendedora: k1,
    })
    const { data: idVenta } = await f.authenticated.rpc('sp_registrar_venta', {
      p_lineas: [{ id_item: f.items[0] }],
      p_canal: 'revendedora',
      p_id_revendedora: idRev,
    })
    await f.authenticated.rpc('sp_cerrar_consignacion_revendedora', { p_id_consignacion_revendedora: k1 })

    const soloVentasEditar = await crearOperadorConPermisos(f.serviceRole, f.tenantId, 'SoloVEdit', {
      ventas: ['editar'],
    })

    const { data: res, error } = await soloVentasEditar.rpc('sp_anular_venta', { p_id_venta: idVenta })
    expect(error).toBeNull()
    expect(res?.consignaciones_reabiertas).toBe(1)

    const k1Row = unwrapFixture(
      'k1',
      await f.serviceRole
        .from('consignacion_revendedora')
        .select('estado, fecha_cierre')
        .eq('id_consignacion_revendedora', k1)
        .single(),
    )
    expect(k1Row.estado).toBe('abierta')
    expect(k1Row.fecha_cierre).toBeNull()
  })

  test('REQ-DEV-04 N7: si no puede leer o actualizar la consignación, falla cerrada con consignacion-not-found', async () => {
    const f = await ventaFixture('Req04N7', 1)
    await habilitarModuloRevendedoras(f.tenantId)
    const { data: idRev } = await f.authenticated.rpc('sp_crear_revendedora', {
      p_nombre: 'Clara',
      p_apellido: 'N7',
    })
    const { data: k1 } = await f.authenticated.rpc('sp_crear_consignacion_revendedora_con_items', {
      p_id_revendedora: idRev,
      p_items: [f.items[0]],
      p_periodo_desde: hoyISO(),
    })
    await f.authenticated.rpc('sp_confirmar_consignacion_revendedora', {
      p_id_consignacion_revendedora: k1,
    })
    const { data: idVenta } = await f.authenticated.rpc('sp_registrar_venta', {
      p_lineas: [{ id_item: f.items[0] }],
      p_canal: 'revendedora',
      p_id_revendedora: idRev,
    })
    await f.authenticated.rpc('sp_cerrar_consignacion_revendedora', { p_id_consignacion_revendedora: k1 })

    // Simular que el detalle de consignación no es legible/actualizable (borrando el detalle)
    await f.serviceRole
      .from('consignacion_revendedora_detalle')
      .delete()
      .eq('id_consignacion_revendedora', k1)

    const { error } = await f.authenticated.rpc('sp_anular_venta', { p_id_venta: idVenta })
    expect(error?.message).toContain('consignacion-not-found')

    // Toda la operación hizo rollback: la venta sigue registrada y el ítem sigue vendido
    const ventaRow = unwrapFixture(
      'venta',
      await f.serviceRole.from('venta').select('estado_venta').eq('id_venta', idVenta).single(),
    )
    expect(ventaRow.estado_venta).toBe('registrada')
    expect(await estadoItem(f.serviceRole, f.items[0])).toBe('vendido')
  })

  test('REQ-DEV.md §5: queda una sola función por nombre (sin ambigüedad PostgREST entre firmas)', async () => {
    const f = await ventaFixture('Req05Uniq', 2)
    const { data: idVenta } = await venderContado(f, { items: [f.items[0]] })
    const det = unwrapFixture(
      'det',
      await f.serviceRole.from('detalle_venta').select('id_detalle_venta').eq('id_venta', idVenta).single(),
    )

    // Si hubiera dos sobrecargas, PostgREST respondería PGRST203 (Could not choose the best candidate function)
    const { error: errCam } = await f.authenticated.rpc('sp_registrar_cambio', {
      p_id_detalle_original: det.id_detalle_venta,
      p_id_item_entregado: f.items[1],
    })
    expect(errCam).toBeNull()

    const { error: errAnul } = await f.authenticated.rpc('sp_anular_venta', { p_id_venta: idVenta })
    expect(errAnul).toBeNull()
  })
})

describe.skipIf(!hasTestDb)('cierre automático de la consignación de un revendedor (00187)', () => {
  type Fixture = Awaited<ReturnType<typeof ventaFixture>>

  async function entregar(f: Fixture, items: string[]) {
    await habilitarModuloRevendedoras(f.tenantId)
    const idRev = unwrapFixture(
      'crear revendedor',
      await f.authenticated.rpc('sp_crear_revendedora', { p_nombre: 'Ana', p_apellido: 'Cierre' }),
    )
    const idConsig = unwrapFixture(
      'crear consignacion',
      await f.authenticated.rpc('sp_crear_consignacion_revendedora_con_items', {
        p_id_revendedora: idRev,
        p_items: items,
        p_periodo_desde: hoyISO(),
      }),
    )
    const { error } = await f.authenticated.rpc('sp_confirmar_consignacion_revendedora', {
      p_id_consignacion_revendedora: idConsig,
    })
    expect(error).toBeNull()
    return { idRev: idRev as string, idConsig: idConsig as string }
  }

  async function vender(
    cliente: Fixture['authenticated'],
    idRev: string,
    items: string[],
  ): Promise<string> {
    return unwrapFixture(
      'venta revendedora',
      await cliente.rpc('sp_registrar_venta', {
        p_lineas: items.map((id_item) => ({ id_item })),
        p_canal: 'revendedora',
        p_id_revendedora: idRev,
      }),
    )
  }

  async function devolver(f: Fixture, idConsig: string, items: string[], destino = 'disponible') {
    const { error } = await f.authenticated.rpc('sp_registrar_devolucion_revendedora', {
      p_id_consignacion_revendedora: idConsig,
      p_items: items,
      p_estado_destino: destino,
    })
    expect(error).toBeNull()
  }

  async function consignacion(f: Fixture, idConsig: string) {
    return unwrapFixture(
      'consignacion',
      await f.serviceRole
        .from('consignacion_revendedora')
        .select('estado, fecha_cierre')
        .eq('id_consignacion_revendedora', idConsig)
        .single(),
    )
  }

  async function cierresAuditados(f: Fixture, idConsig: string) {
    const { data, error } = await f.serviceRole
      .from('auditoria')
      .select('id_usuario, cambios')
      .eq('entidad', 'consignacion_revendedora')
      .eq('entidad_id', idConsig)
      .eq('accion', 'cerrar')
    expect(error).toBeNull()
    return data!
  }

  test('sigue abierta mientras quede una prenda y se cierra al vender la última', async () => {
    const f = await ventaFixture('CierreVenta', 2)
    const { idRev, idConsig } = await entregar(f, f.items)

    await vender(f.authenticated, idRev, [f.items[0]])
    expect(await consignacion(f, idConsig)).toEqual({ estado: 'abierta', fecha_cierre: null })
    expect(await cierresAuditados(f, idConsig)).toHaveLength(0)

    await vender(f.authenticated, idRev, [f.items[1]])
    const cerrada = await consignacion(f, idConsig)
    expect(cerrada.estado).toBe('cerrada')
    expect(cerrada.fecha_cierre).not.toBeNull()

    const cierres = await cierresAuditados(f, idConsig)
    expect(cierres).toHaveLength(1)
    expect(cierres[0].cambios).toEqual({ automatico: true })
    expect(cierres[0].id_usuario).toBeTruthy()
  })

  test('devolver todo junto, o dar de baja lo último, también la cierra una sola vez', async () => {
    const f = await ventaFixture('CierreDev', 3)
    const { idConsig: conDevolucion } = await entregar(f, [f.items[0], f.items[1]])
    const { idConsig: conBaja } = await entregar(f, [f.items[2]])

    await devolver(f, conDevolucion, [f.items[0], f.items[1]])
    await devolver(f, conBaja, [f.items[2]], 'baja')

    for (const id of [conDevolucion, conBaja]) {
      expect((await consignacion(f, id)).estado).toBe('cerrada')
      expect(await cierresAuditados(f, id)).toHaveLength(1)
    }
  })

  test('vaciar una consignación no cierra otra del mismo revendedor', async () => {
    const f = await ventaFixture('CierreOtra', 2)
    const { idRev, idConsig: vacia } = await entregar(f, [f.items[0]])
    const conPrenda = unwrapFixture(
      'segunda consignacion',
      await f.authenticated.rpc('sp_crear_consignacion_revendedora_con_items', {
        p_id_revendedora: idRev,
        p_items: [f.items[1]],
        p_periodo_desde: hoyISO(),
      }),
    ) as string
    const { error } = await f.authenticated.rpc('sp_confirmar_consignacion_revendedora', {
      p_id_consignacion_revendedora: conPrenda,
    })
    expect(error).toBeNull()

    await vender(f.authenticated, idRev, [f.items[0]])
    expect((await consignacion(f, vacia)).estado).toBe('cerrada')
    expect((await consignacion(f, conPrenda)).estado).toBe('abierta')
  })

  test('se cierra igual si vende una empleada sin permiso sobre revendedores', async () => {
    const f = await ventaFixture('CierreEmpleada', 1)
    const { idRev, idConsig } = await entregar(f, f.items)
    const empleada = await crearOperadorConPermisos(f.serviceRole, f.tenantId, 'SoloVende', {
      ventas: ['ver', 'crear'],
    })

    await vender(empleada, idRev, f.items)
    expect((await consignacion(f, idConsig)).estado).toBe('cerrada')
  })

  test('se cierra al vender desde el portal del revendedor', async () => {
    const f = await ventaFixture('CierrePortal', 1)
    await habilitarModuloRevendedoras(f.tenantId)
    const { k1, portalClient } = await crearRevendedoraPortal(f, 'PortalCierre', f.items)

    const { error } = await portalClient.rpc('sp_registrar_venta_revendedora', { p_items: f.items })
    expect(error).toBeNull()
    expect((await consignacion(f, k1)).estado).toBe('cerrada')
  })

  test('anular la venta la reabre y devolver la prenda la vuelve a cerrar', async () => {
    const f = await ventaFixture('CierreReabre', 1)
    const { idRev, idConsig } = await entregar(f, f.items)
    const idVenta = await vender(f.authenticated, idRev, f.items)
    expect((await consignacion(f, idConsig)).estado).toBe('cerrada')

    const { data, error } = await f.authenticated.rpc('sp_anular_venta', { p_id_venta: idVenta })
    expect(error).toBeNull()
    expect(data?.consignaciones_reabiertas).toBe(1)
    expect(await consignacion(f, idConsig)).toEqual({ estado: 'abierta', fecha_cierre: null })

    await devolver(f, idConsig, f.items)
    expect((await consignacion(f, idConsig)).estado).toBe('cerrada')
  })
})
