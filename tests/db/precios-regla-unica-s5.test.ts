import { afterAll, describe, expect, it } from 'vitest'
import { createServiceRoleTestClient } from '@/lib/dal/supabase-test'
import {
  createTenantWithUser,
  hasTestDb,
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
})
