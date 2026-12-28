import { afterAll, describe, expect, it } from 'vitest'
import { createServiceRoleTestClient } from '@/lib/dal/supabase-test'
import {
  createTenantWithUser,
  hasTestDb,
  runPsql,
  signInAs,
  unwrapFixture,
  withScopedTenant,
  type TenantFixture,
} from './_helpers'

describe.skipIf(!hasTestDb)('precios-regla-unica — Slice 5 (núcleo costos y dólar)', () => {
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
    if (authErr || !authUser?.user) throw new Error(`auth failed: ${authErr?.message}`)
    usersToClean.push(authUser.user.id)

    const { error: usrErr } = await sr.from('usuario').insert({
      id_usuario: authUser.user.id,
      id_tenant: fixture.tenantId,
      email,
      nombre_completo: `User ${nombreRol}`,
      id_rol: rol.id_rol,
      estado_usuario: 'activo',
    })
    if (usrErr) throw new Error(`usuario failed: ${usrErr.message}`)

    return signInAs({ email, password })
  }

  it('producto con costo vigente que cambia: un solo vigente, anterior cerrado, unidades actualizadas y una auditoría', async () => {
    const f = await createTenantWithUser('pru-s5-unico')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const cat = unwrapFixture(
      'cat',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat' }).select('id_categoria').single(),
    )
    const prod = unwrapFixture(
      'prod',
      await sr
        .from('producto')
        .insert({
          id_tenant: f.tenantId,
          id_categoria: cat.id_categoria,
          nombre: withScopedTenant('prod-unico'),
          precio_venta: 2000,
          activo: true,
        })
        .select('id_producto')
        .single(),
    )

    const ingRes = await admin.rpc('sp_crear_ingreso_completo', {
      p_tipo_ingreso: 'compra',
      p_moneda: 'ARS',
      p_lineas: [{ idProducto: prod.id_producto, nombre: 'p', partes: [{ talle: null, cantidad: 2 }], costoUnitario: 1000 }],
    })
    expect(ingRes.error).toBeNull()

    const { data: nuevoIdCosto, error: errAplicar } = await admin.rpc('sp_aplicar_ultimo_costo', {
      p_id_producto: prod.id_producto,
      p_costo: 1500,
      p_moneda: 'ARS',
      p_motivo: 'ajuste-test',
    })
    expect(errAplicar).toBeNull()
    expect(nuevoIdCosto).toBeTruthy()

    const { data: costos } = await sr
      .from('costo_producto')
      .select('id_costo, costo, vigente_hasta')
      .eq('id_producto', prod.id_producto)
      .order('created_at', { ascending: true })
    expect(costos).toHaveLength(2)
    const vigentes = (costos ?? []).filter((c) => c.vigente_hasta === null)
    const cerrados = (costos ?? []).filter((c) => c.vigente_hasta !== null)
    expect(vigentes).toHaveLength(1)
    expect(Number(vigentes[0]?.costo)).toBe(1500)
    expect(cerrados).toHaveLength(1)
    expect(Number(cerrados[0]?.costo)).toBe(1000)

    const { data: items } = await sr
      .from('item_producto')
      .select('id_item')
      .eq('id_producto', prod.id_producto)
    const { data: itemCostos } = await sr
      .from('item_costo')
      .select('costo_ingreso')
      .in('id_item', (items ?? []).map((i) => i.id_item))
    expect(itemCostos).toHaveLength(2)
    for (const ic of itemCostos ?? []) {
      expect(Number(ic.costo_ingreso)).toBe(1500)
    }

    const { data: auds } = await sr
      .from('auditoria')
      .select('id_auditoria, cambios')
      .eq('id_tenant', f.tenantId)
      .eq('entidad', 'costo_producto')
      .eq('entidad_id', String(nuevoIdCosto))
      .eq('accion', 'crear')
    expect(auds).toHaveLength(1)
    expect(Number((auds?.[0]?.cambios as { costo_anterior: number }).costo_anterior)).toBe(1000)
    expect(Number((auds?.[0]?.cambios as { costo_nuevo: number }).costo_nuevo)).toBe(1500)
  })

  it('lote con productos que cambian, iguales y sin costo previo', async () => {
    const f = await createTenantWithUser('pru-s5-lote')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const cat = unwrapFixture(
      'cat',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat' }).select('id_categoria').single(),
    )
    const insertProd = async (nombre: string) =>
      unwrapFixture(
        nombre,
        await sr
          .from('producto')
          .insert({
            id_tenant: f.tenantId,
            id_categoria: cat.id_categoria,
            nombre: withScopedTenant(nombre),
            precio_venta: 5000,
            activo: true,
          })
          .select('id_producto')
          .single(),
      )

    const pCambia = await insertProd('lote-cambia')
    const pIgual = await insertProd('lote-igual')
    const pSinCosto = await insertProd('lote-sin-costo')

    await sr.from('costo_producto').insert([
      { id_tenant: f.tenantId, id_producto: pCambia.id_producto, costo: 1000, moneda: 'ARS' },
      { id_tenant: f.tenantId, id_producto: pIgual.id_producto, costo: 2000, moneda: 'ARS' },
    ])

    const ingRes = await admin.rpc('sp_crear_ingreso_completo', {
      p_tipo_ingreso: 'compra',
      p_moneda: 'ARS',
      p_lineas: [
        { idProducto: pCambia.id_producto, nombre: 'cambia', partes: [{ talle: null, cantidad: 1 }], costoUnitario: 1500 },
        { idProducto: pIgual.id_producto, nombre: 'igual', partes: [{ talle: null, cantidad: 1 }], costoUnitario: 2000 },
        { idProducto: pSinCosto.id_producto, nombre: 'sin', partes: [{ talle: null, cantidad: 1 }], costoUnitario: 3000 },
      ],
    })
    expect(ingRes.error).toBeNull()

    const { data: cCambia } = await sr.from('costo_producto').select('costo, vigente_hasta').eq('id_producto', pCambia.id_producto)
    expect(cCambia).toHaveLength(2)
    expect(Number(cCambia?.find((c) => c.vigente_hasta === null)?.costo)).toBe(1500)

    const { data: cIgual } = await sr.from('costo_producto').select('costo, vigente_hasta').eq('id_producto', pIgual.id_producto)
    expect(cIgual).toHaveLength(1)
    expect(Number(cIgual?.[0]?.costo)).toBe(2000)

    const { data: cSin } = await sr.from('costo_producto').select('costo, vigente_hasta').eq('id_producto', pSinCosto.id_producto)
    expect(cSin).toHaveLength(1)
    expect(Number(cSin?.[0]?.costo)).toBe(3000)

    const { data: auds } = await sr
      .from('auditoria')
      .select('cambios')
      .eq('id_tenant', f.tenantId)
      .eq('entidad', 'costo_producto')
      .eq('accion', 'crear')
    const prodAuds = (auds ?? []).map((a) => (a.cambios as { id_producto: string }).id_producto)
    expect(prodAuds).toContain(pCambia.id_producto)
    expect(prodAuds).toContain(pSinCosto.id_producto)
    expect(prodAuds).not.toContain(pIgual.id_producto)
  })

  it('corregir un costo USD a la vez que se revalúa: no se pierde la corrección', async () => {
    const f = await createTenantWithUser('pru-s5-conc-usd')
    tenantsToClean.push(f.tenantId)
    const adminA = await signInAs(f)
    const adminB = await signInAs(f)

    const cat = unwrapFixture(
      'cat',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat' }).select('id_categoria').single(),
    )
    const hoy = new Date().toISOString().slice(0, 10)
    await sr.from('cotizacion_dolar').insert({
      id_tenant: f.tenantId,
      fecha: hoy,
      fecha_valor: hoy,
      valor: 1000,
      origen: 'bcra',
      desactualizada: false,
    })

    const p1 = unwrapFixture(
      'p1',
      await sr
        .from('producto')
        .insert({ id_tenant: f.tenantId, id_categoria: cat.id_categoria, nombre: withScopedTenant('usd-1'), precio_venta: 20000, activo: true })
        .select('id_producto')
        .single(),
    )
    const p2 = unwrapFixture(
      'p2',
      await sr
        .from('producto')
        .insert({ id_tenant: f.tenantId, id_categoria: cat.id_categoria, nombre: withScopedTenant('usd-2'), precio_venta: 40000, activo: true })
        .select('id_producto')
        .single(),
    )

    for (let i = 0; i < 4; i++) {
      await sr.from('costo_producto').update({ vigente_hasta: new Date().toISOString() }).eq('id_tenant', f.tenantId).is('vigente_hasta', null)
      await sr.from('costo_producto').insert([
        { id_tenant: f.tenantId, id_producto: p1.id_producto, costo: 10000, moneda: 'USD', costo_original_usd: 10, cotizacion_aplicada: 1000, cotizacion_fecha_valor: hoy },
        { id_tenant: f.tenantId, id_producto: p2.id_producto, costo: 20000, moneda: 'USD', costo_original_usd: 20, cotizacion_aplicada: 1000, cotizacion_fecha_valor: hoy },
      ])
      await sr.from('cotizacion_dolar').update({ valor: 1200 + i * 10 }).eq('id_tenant', f.tenantId).eq('fecha', hoy).eq('origen', 'bcra')

      const cotizNueva = 1200 + i * 10
      const nuevoUsd = 15 + i
      const nuevoArs = nuevoUsd * cotizNueva

      const [r1, r2] = await Promise.all([
        adminA.rpc('sp_revaluar_costos_usd_vigentes', {
          p_actualizar_precio: false,
          p_cotizacion_esperada: cotizNueva,
        }),
        adminB.rpc('sp_set_costo_producto', {
          p_id_producto: p1.id_producto,
          p_costo: nuevoArs,
          p_moneda: 'USD',
          p_motivo: 'correccion-concurrente',
          p_costo_original_usd: nuevoUsd,
          p_cotizacion_aplicada: cotizNueva,
          p_cotizacion_fecha_valor: hoy,
        }),
      ])
      expect(r1.error).toBeNull()
      expect(r2.error).toBeNull()

      const { data: vigenteP1 } = await sr
        .from('costo_producto')
        .select('costo, costo_original_usd')
        .eq('id_producto', p1.id_producto)
        .is('vigente_hasta', null)
        .single()
      expect(Number(vigenteP1?.costo)).toBe(nuevoArs)
      expect(Number(vigenteP1?.costo_original_usd)).toBe(nuevoUsd)
    }
  })

  it('usuario con inventario.cargar_costos sin inventario.crear ni precios.editar_cotizacion: mismo resultado que antes', async () => {
    const f = await createTenantWithUser('pru-s5-perm')
    tenantsToClean.push(f.tenantId)
    const soloCargar = await crearUsuarioConPermisos(f, 'solo-cargar', {
      inventario: ['ver', 'ver_costos', 'cargar_costos'],
    })

    const cat = unwrapFixture(
      'cat',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat' }).select('id_categoria').single(),
    )
    const prod = unwrapFixture(
      'prod',
      await sr
        .from('producto')
        .insert({ id_tenant: f.tenantId, id_categoria: cat.id_categoria, nombre: withScopedTenant('prod-perm'), precio_venta: 2000, activo: true })
        .select('id_producto')
        .single(),
    )
    const { data: costoIni } = await sr
      .from('costo_producto')
      .insert({ id_tenant: f.tenantId, id_producto: prod.id_producto, costo: 1000, moneda: 'ARS' })
      .select('id_costo')
      .single()

    const { data: igualRes, error: igualErr } = await soloCargar.rpc('sp_aplicar_ultimo_costo', {
      p_id_producto: prod.id_producto,
      p_costo: 1000,
      p_moneda: 'ARS',
    })
    expect(igualErr).toBeNull()
    expect(igualRes).toBe(costoIni?.id_costo)

    const { error: cambioErr } = await soloCargar.rpc('sp_aplicar_ultimo_costo', {
      p_id_producto: prod.id_producto,
      p_costo: 1500,
      p_moneda: 'ARS',
    })
    expect(cambioErr).not.toBeNull()
    expect(cambioErr?.code).toBe('42501')
    expect(cambioErr?.message).toContain('no-permission')
  })

  it('N6 y N7: rechazo por cotizacion_esperada y huella en revaluación USD, y casilla destildada', async () => {
    const f = await createTenantWithUser('pru-s5-g5')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const catMargen = unwrapFixture(
      'cat margen',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Margen' }).select('id_categoria').single(),
    )
    const catFijo = unwrapFixture(
      'cat fijo',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Fijo' }).select('id_categoria').single(),
    )
    const catSinRegla = unwrapFixture(
      'cat sin regla',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'SinRegla' }).select('id_categoria').single(),
    )

    const insertProd = async (idCat: string, nombre: string, precio: number) =>
      unwrapFixture(
        nombre,
        await sr
          .from('producto')
          .insert({ id_tenant: f.tenantId, id_categoria: idCat, nombre: withScopedTenant(nombre), precio_venta: precio, activo: true })
          .select('id_producto')
          .single(),
      )

    const pSube = await insertProd(catMargen.id_categoria, 'g5-sube', 15000)
    const pBaja = await insertProd(catMargen.id_categoria, 'g5-baja', 50000)
    const pFijoDebajo = await insertProd(catFijo.id_categoria, 'g5-fijo-debajo', 5000)
    const pSinRegla = await insertProd(catSinRegla.id_categoria, 'g5-sin-regla', 20000)
    const pIgual = await insertProd(catMargen.id_categoria, 'g5-igual', 18000)

    const r1 = await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Margen 50%',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 0.5,
      p_alcance: 'categoria',
      p_id_categoria: catMargen.id_categoria,
    })
    expect(r1.error).toBeNull()
    const r2 = await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Fijo 5000',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'precio_fijo',
      p_valor: 5000,
      p_alcance: 'producto',
      p_id_producto: pFijoDebajo.id_producto,
    })
    expect(r2.error).toBeNull()

    const hoy = new Date().toISOString().slice(0, 10)
    await sr.from('cotizacion_dolar').insert({
      id_tenant: f.tenantId,
      fecha: hoy,
      fecha_valor: hoy,
      valor: 1200,
      origen: 'bcra',
      desactualizada: false,
    })

    unwrapFixture(
      'insert costos g5',
      await sr.from('costo_producto').insert([
        { id_tenant: f.tenantId, id_producto: pSube.id_producto, costo: 10000, moneda: 'USD', costo_original_usd: 10, cotizacion_aplicada: 1000, cotizacion_fecha_valor: hoy },
        { id_tenant: f.tenantId, id_producto: pBaja.id_producto, costo: 10000, moneda: 'USD', costo_original_usd: 10, cotizacion_aplicada: 1000, cotizacion_fecha_valor: hoy },
        { id_tenant: f.tenantId, id_producto: pFijoDebajo.id_producto, costo: 10000, moneda: 'USD', costo_original_usd: 10, cotizacion_aplicada: 1000, cotizacion_fecha_valor: hoy },
        { id_tenant: f.tenantId, id_producto: pSinRegla.id_producto, costo: 10000, moneda: 'USD', costo_original_usd: 10, cotizacion_aplicada: 1000, cotizacion_fecha_valor: hoy },
        { id_tenant: f.tenantId, id_producto: pIgual.id_producto, costo: 12000, moneda: 'USD', costo_original_usd: 10, cotizacion_aplicada: 1200, cotizacion_fecha_valor: hoy },
      ]).select('id_costo'),
    )

    const { data: prevRows, error: prevErr } = await admin.rpc('rf_previsualizar_revaluacion_usd')
    expect(prevErr).toBeNull()
    const prev = (prevRows as Array<Record<string, unknown>>)?.[0]
    expect(prev?.costos_cambian).toBe(4)
    expect(prev?.precios_suben).toBe(1)
    expect(prev?.precios_bajan).toBe(1)
    expect(prev?.con_precio_fijo).toBe(1)
    expect(prev?.sin_regla).toBe(1)
    expect(prev?.debajo_del_costo).toBe(1)
    expect(prev?.omitidos).toBe(0)
    expect(Number(prev?.cotizacion)).toBe(1200)
    expect(typeof prev?.huella).toBe('string')

    // N6: cotizacion_esperada distinta -> precios-cambiaron incluso con actualizar_precio = false
    const { error: n6Err } = await admin.rpc('sp_revaluar_costos_usd_vigentes', {
      p_actualizar_precio: false,
      p_huella_precios: null,
      p_cotizacion_esperada: 1100,
    })
    expect(n6Err?.message).toContain('precios-cambiaron')

    // N7 (G7b): huella vieja con actualizar_precio = true -> precios-cambiaron y rollback total
    const { error: g7bErr } = await admin.rpc('sp_revaluar_costos_usd_vigentes', {
      p_actualizar_precio: true,
      p_huella_precios: 'huella-vieja',
      p_cotizacion_esperada: 1200,
    })
    expect(g7bErr?.message).toContain('precios-cambiaron')

    // G5 con casilla tildada -> aplica costos y precios en un paso
    const { data: revalOk, error: revalErr } = await admin.rpc('sp_revaluar_costos_usd_vigentes', {
      p_actualizar_precio: true,
      p_huella_precios: String(prev?.huella),
      p_cotizacion_esperada: 1200,
    })
    expect(revalErr).toBeNull()
    expect(revalOk).toEqual({ revaluados: 4, omitidos_sin_original: 0, sin_cambios: 1 })

    const { data: pSubePost } = await sr.from('producto').select('precio_venta, precio_venta_desactualizado').eq('id_producto', pSube.id_producto).single()
    const { data: pBajaPost } = await sr.from('producto').select('precio_venta, precio_venta_desactualizado').eq('id_producto', pBaja.id_producto).single()
    expect(Number(pSubePost?.precio_venta)).toBe(18000)
    expect(pSubePost?.precio_venta_desactualizado).toBe(false)
    expect(Number(pBajaPost?.precio_venta)).toBe(18000)
    expect(pBajaPost?.precio_venta_desactualizado).toBe(false)

    // G7b con casilla destildada: sube dólar a 1300, huella vieja se ignora y precios quedan pendientes
    await sr.from('cotizacion_dolar').update({ valor: 1300 }).eq('id_tenant', f.tenantId).eq('fecha', hoy).eq('origen', 'bcra')
    const { data: revalDest, error: revalDestErr } = await admin.rpc('sp_revaluar_costos_usd_vigentes', {
      p_actualizar_precio: false,
      p_huella_precios: 'huella-vieja',
      p_cotizacion_esperada: 1300,
    })
    expect(revalDestErr).toBeNull()
    expect((revalDest as { revaluados: number }).revaluados).toBe(5)

    const { data: pSubePend } = await sr.from('producto').select('precio_venta, precio_venta_desactualizado').eq('id_producto', pSube.id_producto).single()
    expect(Number(pSubePend?.precio_venta)).toBe(18000)
    expect(pSubePend?.precio_venta_desactualizado).toBe(true)
  })

  it('N1: permisos de revaluación USD (sin editar_cotizacion/ver_costos falla; sin editar precios devuelve nulas y deja pendiente)', async () => {
    const f = await createTenantWithUser('pru-s5-n1-usd')
    tenantsToClean.push(f.tenantId)
    const soloCotizSinCostos = await crearUsuarioConPermisos(f, 'cotiz-sin-costos', {
      precios: ['ver', 'editar_cotizacion'],
    })
    const cotizYCostosSinPrecios = await crearUsuarioConPermisos(f, 'cotiz-sin-precios', {
      precios: ['ver', 'editar_cotizacion'],
      inventario: ['ver', 'ver_costos'],
    })

    const cat = unwrapFixture(
      'cat',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat' }).select('id_categoria').single(),
    )
    const prod = unwrapFixture(
      'prod',
      await sr
        .from('producto')
        .insert({ id_tenant: f.tenantId, id_categoria: cat.id_categoria, nombre: withScopedTenant('n1-usd'), precio_venta: 15000, activo: true })
        .select('id_producto')
        .single(),
    )
    const hoy = new Date().toISOString().slice(0, 10)
    await sr.from('cotizacion_dolar').insert({
      id_tenant: f.tenantId,
      fecha: hoy,
      fecha_valor: hoy,
      valor: 1200,
      origen: 'bcra',
      desactualizada: false,
    })
    await sr.from('costo_producto').insert({
      id_tenant: f.tenantId,
      id_producto: prod.id_producto,
      costo: 10000,
      moneda: 'USD',
      costo_original_usd: 10,
      cotizacion_aplicada: 1000,
      cotizacion_fecha_valor: hoy,
    })

    const { error: errSinCostos } = await soloCotizSinCostos.rpc('rf_previsualizar_revaluacion_usd')
    expect(errSinCostos?.code).toBe('42501')

    const { data: prevSinPrecios, error: errSinPrecios } = await cotizYCostosSinPrecios.rpc('rf_previsualizar_revaluacion_usd')
    expect(errSinPrecios).toBeNull()
    const row = (prevSinPrecios as Array<Record<string, unknown>>)?.[0]
    expect(row?.costos_cambian).toBe(1)
    expect(row?.precios_suben).toBeNull()
    expect(row?.precios_bajan).toBeNull()
    expect(row?.huella).toBeNull()

    const { error: revalSinPreciosErr } = await cotizYCostosSinPrecios.rpc('sp_revaluar_costos_usd_vigentes', {
      p_actualizar_precio: true,
      p_cotizacion_esperada: 1200,
    })
    expect(revalSinPreciosErr).toBeNull()
    const { data: prodPost } = await sr.from('producto').select('precio_venta, precio_venta_desactualizado').eq('id_producto', prod.id_producto).single()
    expect(Number(prodPost?.precio_venta)).toBe(15000)
    expect(prodPost?.precio_venta_desactualizado).toBe(true)
  })

  it('N8: revaluar USD y confirmar ingreso en paralelo sobre los mismos productos termina sin 40P01', async () => {
    const f = await createTenantWithUser('pru-s5-n8')
    tenantsToClean.push(f.tenantId)
    const adminA = await signInAs(f)
    const adminB = await signInAs(f)

    const cat = unwrapFixture(
      'cat',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat' }).select('id_categoria').single(),
    )
    const p1 = unwrapFixture(
      'p1',
      await sr.from('producto').insert({ id_tenant: f.tenantId, id_categoria: cat.id_categoria, nombre: withScopedTenant('n8-1'), precio_venta: 15000, activo: true }).select('id_producto').single(),
    )
    const p2 = unwrapFixture(
      'p2',
      await sr.from('producto').insert({ id_tenant: f.tenantId, id_categoria: cat.id_categoria, nombre: withScopedTenant('n8-2'), precio_venta: 15000, activo: true }).select('id_producto').single(),
    )
    const hoy = new Date().toISOString().slice(0, 10)
    await sr.from('cotizacion_dolar').insert({
      id_tenant: f.tenantId,
      fecha: hoy,
      fecha_valor: hoy,
      valor: 1200,
      origen: 'bcra',
      desactualizada: false,
    })
    await sr.from('costo_producto').insert([
      { id_tenant: f.tenantId, id_producto: p1.id_producto, costo: 10000, moneda: 'USD', costo_original_usd: 10, cotizacion_aplicada: 1000, cotizacion_fecha_valor: hoy },
      { id_tenant: f.tenantId, id_producto: p2.id_producto, costo: 10000, moneda: 'USD', costo_original_usd: 10, cotizacion_aplicada: 1000, cotizacion_fecha_valor: hoy },
    ])

    const [rReval, rIng] = await Promise.all([
      adminA.rpc('sp_revaluar_costos_usd_vigentes', {
        p_actualizar_precio: false,
        p_cotizacion_esperada: 1200,
      }),
      adminB.rpc('sp_crear_ingreso_completo', {
        p_tipo_ingreso: 'compra',
        p_moneda: 'ARS',
        p_lineas: [
          { idProducto: p2.id_producto, nombre: 'n8-2', partes: [{ talle: null, cantidad: 1 }], costoUnitario: 14000 },
          { idProducto: p1.id_producto, nombre: 'n8-1', partes: [{ talle: null, cantidad: 1 }], costoUnitario: 14000 },
        ],
      }),
    ])
    expect(rReval.error?.code).not.toBe('40P01')
    expect(rIng.error?.code).not.toBe('40P01')
    expect(rReval.error).toBeNull()
    expect(rIng.error).toBeNull()
  })

  it('G5 y N4 (golden.md): U1..U6 y P1 con resumen 5/2/0/2/1/1/1, costos/precios finales y segunda ejecución sin cambios', async () => {
    const f = await createTenantWithUser('pru-s5-golden-g5')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const cat200 = unwrapFixture('cat200', await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat200' }).select('id_categoria').single())
    const catSin = unwrapFixture('catSin', await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'CatSin' }).select('id_categoria').single())
    const catMonto = unwrapFixture('catMonto', await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'CatMonto' }).select('id_categoria').single())

    const insertProd = async (idCat: string, nombre: string, precio: number) =>
      unwrapFixture(
        nombre,
        await sr
          .from('producto')
          .insert({ id_tenant: f.tenantId, id_categoria: idCat, nombre: withScopedTenant(nombre), precio_venta: precio, activo: true })
          .select('id_producto')
          .single(),
      )

    const u1 = await insertProd(cat200.id_categoria, 'U1', 30000)
    const u2 = await insertProd(catSin.id_categoria, 'U2', 50000)
    const u3 = await insertProd(catSin.id_categoria, 'U3', 12000)
    const u4 = await insertProd(catSin.id_categoria, 'U4', 11000)
    const u5 = await insertProd(cat200.id_categoria, 'U5', 27000)
    const u6 = await insertProd(catMonto.id_categoria, 'U6', 15000)
    const p1 = await insertProd(cat200.id_categoria, 'P1', 21000)

    const reglas = await Promise.all([
      admin.rpc('sp_create_regla_precio', { p_nombre: '200%', p_tipo_regla: 'margen', p_tipo_valor: 'porcentaje', p_valor: 2, p_alcance: 'categoria', p_id_categoria: cat200.id_categoria }),
      admin.rpc('sp_create_regla_precio', { p_nombre: 'Fijo 50k', p_tipo_regla: 'margen', p_tipo_valor: 'precio_fijo', p_valor: 50000, p_alcance: 'producto', p_id_producto: u2.id_producto }),
      admin.rpc('sp_create_regla_precio', { p_nombre: 'Fijo 11k', p_tipo_regla: 'margen', p_tipo_valor: 'precio_fijo', p_valor: 11000, p_alcance: 'producto', p_id_producto: u4.id_producto }),
      admin.rpc('sp_create_regla_precio', { p_nombre: 'Monto 5k', p_tipo_regla: 'margen', p_tipo_valor: 'monto_fijo', p_valor: 5000, p_alcance: 'categoria', p_id_categoria: catMonto.id_categoria }),
    ])
    for (const r of reglas) expect(r.error).toBeNull()

    const hoy = new Date().toISOString().slice(0, 10)
    await sr.from('cotizacion_dolar').insert({
      id_tenant: f.tenantId,
      fecha: hoy,
      fecha_valor: hoy,
      valor: 1200,
      origen: 'bcra',
      desactualizada: false,
    })

    unwrapFixture(
      'costos g5 golden',
      await sr
        .from('costo_producto')
        .insert([
          { id_tenant: f.tenantId, id_producto: u1.id_producto, costo: 10000, moneda: 'USD', costo_original_usd: 10, cotizacion_aplicada: 1000, cotizacion_fecha_valor: hoy },
          { id_tenant: f.tenantId, id_producto: u2.id_producto, costo: 20000, moneda: 'USD', costo_original_usd: 20, cotizacion_aplicada: 1000, cotizacion_fecha_valor: hoy },
          { id_tenant: f.tenantId, id_producto: u3.id_producto, costo: 5000, moneda: 'USD', costo_original_usd: 5, cotizacion_aplicada: 1000, cotizacion_fecha_valor: hoy },
          { id_tenant: f.tenantId, id_producto: u4.id_producto, costo: 10000, moneda: 'USD', costo_original_usd: 10, cotizacion_aplicada: 1000, cotizacion_fecha_valor: hoy },
          { id_tenant: f.tenantId, id_producto: u6.id_producto, costo: 10000, moneda: 'USD', costo_original_usd: 10, cotizacion_aplicada: 1000, cotizacion_fecha_valor: hoy },
          { id_tenant: f.tenantId, id_producto: p1.id_producto, costo: 7000, moneda: 'ARS' },
        ])
        .select('id_costo'),
    )

    try {
      runPsql(
        [
          'alter table costo_producto drop constraint if exists costo_producto_moneda_metadatos_check;',
          `insert into costo_producto (id_tenant, id_producto, costo, moneda, costo_original_usd) values ('${f.tenantId}', '${u5.id_producto}', 9000, 'USD', null);`,
          "alter table costo_producto add constraint costo_producto_moneda_metadatos_check check ((moneda = 'USD' and costo_original_usd is not null and cotizacion_aplicada is not null and cotizacion_fecha_valor is not null and costo = round(costo_original_usd * cotizacion_aplicada, 2)) or (moneda = 'ARS' and costo_original_usd is null and cotizacion_aplicada is null and cotizacion_fecha_valor is null)) not valid;",
        ].join(' '),
      )
    } catch (err) {
      runPsql(
        "alter table costo_producto drop constraint if exists costo_producto_moneda_metadatos_check; alter table costo_producto add constraint costo_producto_moneda_metadatos_check check ((moneda = 'USD' and costo_original_usd is not null and cotizacion_aplicada is not null and cotizacion_fecha_valor is not null and costo = round(costo_original_usd * cotizacion_aplicada, 2)) or (moneda = 'ARS' and costo_original_usd is null and cotizacion_aplicada is null and cotizacion_fecha_valor is null)) not valid;",
      )
      throw err
    }

    const { data: prevRows, error: prevErr } = await admin.rpc('rf_previsualizar_revaluacion_usd')
    expect(prevErr).toBeNull()
    const prev = (prevRows as Array<Record<string, unknown>>)?.[0]
    expect(prev?.costos_cambian).toBe(5)
    expect(prev?.precios_suben).toBe(2)
    expect(prev?.precios_bajan).toBe(0)
    expect(prev?.con_precio_fijo).toBe(2)
    expect(prev?.sin_regla).toBe(1)
    expect(prev?.debajo_del_costo).toBe(1)
    expect(prev?.omitidos).toBe(1)

    const { data: revalOk, error: revalErr } = await admin.rpc('sp_revaluar_costos_usd_vigentes', {
      p_actualizar_precio: true,
      p_huella_precios: String(prev?.huella),
      p_cotizacion_esperada: 1200,
    })
    expect(revalErr).toBeNull()
    expect(revalOk).toEqual({ revaluados: 5, omitidos_sin_original: 1, sin_cambios: 0 })

    const ids7 = [u1.id_producto, u2.id_producto, u3.id_producto, u4.id_producto, u5.id_producto, u6.id_producto, p1.id_producto]
    const { data: prodsPost } = await sr.from('producto').select('id_producto, precio_venta').in('id_producto', ids7)
    const { data: costosPost } = await sr.from('costo_producto').select('id_producto, costo').in('id_producto', ids7).is('vigente_hasta', null)
    const precioDe = (id: string) => Number(prodsPost?.find((x) => x.id_producto === id)?.precio_venta)
    const costoDe = (id: string) => Number(costosPost?.find((x) => x.id_producto === id)?.costo)

    expect(costoDe(u1.id_producto)).toBe(12000)
    expect(precioDe(u1.id_producto)).toBe(36000)
    expect(costoDe(u2.id_producto)).toBe(24000)
    expect(precioDe(u2.id_producto)).toBe(50000)
    expect(costoDe(u3.id_producto)).toBe(6000)
    expect(precioDe(u3.id_producto)).toBe(12000)
    expect(costoDe(u4.id_producto)).toBe(12000)
    expect(precioDe(u4.id_producto)).toBe(11000)
    expect(costoDe(u5.id_producto)).toBe(9000)
    expect(precioDe(u5.id_producto)).toBe(27000)
    expect(costoDe(u6.id_producto)).toBe(12000)
    expect(precioDe(u6.id_producto)).toBe(17000)
    expect(costoDe(p1.id_producto)).toBe(7000)
    expect(precioDe(p1.id_producto)).toBe(21000)

    // N4: segunda ejecución con la misma cotización -> 0 costos, 0 precios y ninguna auditoría nueva
    const { count: audAntes } = await sr
      .from('auditoria')
      .select('id_auditoria', { count: 'exact', head: true })
      .eq('id_tenant', f.tenantId)
    const { data: reval2, error: reval2Err } = await admin.rpc('sp_revaluar_costos_usd_vigentes', {
      p_actualizar_precio: true,
      p_huella_precios: String((await admin.rpc('rf_previsualizar_revaluacion_usd')).data?.[0]?.huella),
      p_cotizacion_esperada: 1200,
    })
    expect(reval2Err).toBeNull()
    expect(reval2).toEqual({ revaluados: 0, omitidos_sin_original: 1, sin_cambios: 5 })
    const { count: audDespues } = await sr
      .from('auditoria')
      .select('id_auditoria', { count: 'exact', head: true })
      .eq('id_tenant', f.tenantId)
    expect(audDespues).toBe(audAntes)
  })

  it('G7 b (golden.md): U1 30.000 -> 36.000, dólar pasa a 1.300, tildada y destildada rechazan con precios-cambiaron y nuevo resumen da 39.000', async () => {
    const f = await createTenantWithUser('pru-s5-g7b')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const cat = unwrapFixture('cat', await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat200' }).select('id_categoria').single())
    const u1 = unwrapFixture(
      'U1',
      await sr.from('producto').insert({ id_tenant: f.tenantId, id_categoria: cat.id_categoria, nombre: withScopedTenant('U1'), precio_venta: 30000, activo: true }).select('id_producto').single(),
    )
    const r = await admin.rpc('sp_create_regla_precio', { p_nombre: '200%', p_tipo_regla: 'margen', p_tipo_valor: 'porcentaje', p_valor: 2, p_alcance: 'categoria', p_id_categoria: cat.id_categoria })
    expect(r.error).toBeNull()

    const hoy = new Date().toISOString().slice(0, 10)
    await sr.from('cotizacion_dolar').insert({ id_tenant: f.tenantId, fecha: hoy, fecha_valor: hoy, valor: 1200, origen: 'bcra', desactualizada: false })
    unwrapFixture(
      'costo U1',
      await sr
        .from('costo_producto')
        .insert({ id_tenant: f.tenantId, id_producto: u1.id_producto, costo: 10000, moneda: 'USD', costo_original_usd: 10, cotizacion_aplicada: 1000, cotizacion_fecha_valor: hoy })
        .select('id_costo'),
    )

    const { data: prev1200 } = await admin.rpc('rf_previsualizar_precios', { p_ids: [u1.id_producto], p_revaluar_usd: true })
    expect(Number(prev1200?.[0]?.precio_anterior)).toBe(30000)
    expect(Number(prev1200?.[0]?.precio_nuevo)).toBe(36000)
    const { data: res1200 } = await admin.rpc('rf_previsualizar_revaluacion_usd')
    const huella1200 = String(res1200?.[0]?.huella)

    await sr.from('cotizacion_dolar').update({ valor: 1300 }).eq('id_tenant', f.tenantId).eq('fecha', hoy).eq('origen', 'bcra')

    const { error: errTildada } = await admin.rpc('sp_revaluar_costos_usd_vigentes', {
      p_actualizar_precio: true,
      p_huella_precios: huella1200,
      p_cotizacion_esperada: 1200,
    })
    expect(errTildada?.message).toContain('precios-cambiaron')

    const { error: errDestildada } = await admin.rpc('sp_revaluar_costos_usd_vigentes', {
      p_actualizar_precio: false,
      p_huella_precios: null,
      p_cotizacion_esperada: 1200,
    })
    expect(errDestildada?.message).toContain('precios-cambiaron')

    const { data: u1Post } = await sr.from('producto').select('precio_venta').eq('id_producto', u1.id_producto).single()
    const { data: cPost } = await sr.from('costo_producto').select('costo').eq('id_producto', u1.id_producto).is('vigente_hasta', null).single()
    expect(Number(cPost?.costo)).toBe(10000)
    expect(Number(u1Post?.precio_venta)).toBe(30000)

    const { data: prev1300 } = await admin.rpc('rf_previsualizar_precios', { p_ids: [u1.id_producto], p_revaluar_usd: true })
    expect(Number(prev1300?.[0]?.costo_nuevo)).toBe(13000)
    expect(Number(prev1300?.[0]?.precio_nuevo)).toBe(39000)
  })
})
