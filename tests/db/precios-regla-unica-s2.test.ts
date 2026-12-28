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

describe.skipIf(!hasTestDb)('precios-regla-unica — Slice 2 (REQ-PRE-02, G1, N1–N4)', () => {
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

  async function crearProducto(
    tenantId: string,
    idCategoria: string,
    nombre: string,
    costo: number | null,
    precioVenta: number | null,
  ) {
    const p = unwrapFixture(
      `prod ${nombre}`,
      await sr
        .from('producto')
        .insert({
          id_tenant: tenantId,
          id_categoria: idCategoria,
          nombre: withScopedTenant(nombre),
          precio_venta: precioVenta,
          activo: true,
        })
        .select('id_producto')
        .single(),
    )
    if (costo !== null) {
      const { error } = await sr.from('costo_producto').insert({
        id_tenant: tenantId,
        id_producto: p.id_producto,
        costo,
      })
      if (error) throw new Error(error.message)
    }
    return p.id_producto as string
  }

  it('G1 a, b, f: quedar sin regla conserva precio_venta, limpia id_regla_margen_aplicada y marca en false', async () => {
    const f = await createTenantWithUser('pru-s2-g1ab')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const cat = unwrapFixture(
      'cat',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat G1' }).select('id_categoria').single(),
    )
    const idProd = await crearProducto(f.tenantId, cat.id_categoria, 'g1-prod', 10000, 30000)
    const idSinPrecio = await crearProducto(f.tenantId, cat.id_categoria, 'g1-sin-precio', 10000, null)

    const idRegla = unwrapFixture(
      'regla cat',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Cat 200%',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 2,
        p_alcance: 'categoria',
        p_id_categoria: cat.id_categoria,
      }),
    ) as string

    const { error: aplErr } = await admin.rpc('sp_aplicar_regla_margen', { p_id_regla: idRegla })
    expect(aplErr).toBeNull()

    const { data: impBaja, error: impErr } = await admin.rpc('sp_impacto_baja_regla', { p_id_regla: idRegla })
    expect(impErr).toBeNull()
    expect(impBaja).toEqual([{ quedan_sin_regla: 2, pasan_a_otra: 0, suben: 0, bajan: 0 }])

    const { error: bajaErr } = await admin.rpc('sp_baja_regla_precio', { p_id_regla: idRegla })
    expect(bajaErr).toBeNull()

    // G1 a: sin regla conserva 30000 y limpia la marca (en baja la marca queda false porque sin-regla -> false)
    const { data: ctrl } = await admin.rpc('sp_control_de_precios')
    const row = (ctrl as Array<Record<string, unknown>>).find((r) => r.id_producto === idProd)
    expect(Number(row?.precio_venta)).toBe(30000)
    expect(row?.id_regla_margen_resuelta).toBeNull()
    expect(row?.precio_proyectado).toBeNull()

    // G1 b: recalcular después de quedar sin regla conserva 30000, limpia id_regla_margen_aplicada y marca false
    const { data: recalc, error: recErr } = await admin.rpc('sp_recalcular_precio_venta', { p_id_producto: idProd })
    expect(recErr).toBeNull()
    expect(Number(recalc)).toBe(30000)

    const { data: post } = await sr
      .from('producto')
      .select('precio_venta, id_regla_margen_aplicada, precio_venta_desactualizado')
      .eq('id_producto', idProd)
      .single()
    expect(Number(post?.precio_venta)).toBe(30000)
    expect(post?.id_regla_margen_aplicada).toBeNull()
    expect(post?.precio_venta_desactualizado).toBe(false)

    // G1 f: producto sin regla y sin precio, recalcular lo deja sin precio
    await sr.from('producto').update({ precio_venta: null }).eq('id_producto', idSinPrecio)
    const { data: recalcNull, error: recNullErr } = await admin.rpc('sp_recalcular_precio_venta', {
      p_id_producto: idSinPrecio,
    })
    expect(recNullErr).toBeNull()
    expect(recalcNull).toBeNull()
  })

  it('G1 d, e: baja de regla con regla global de respaldo muestra pasan_a_otra, bajan y al aplicar actualiza', async () => {
    const f = await createTenantWithUser('pru-s2-g1de')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const cat = unwrapFixture(
      'cat',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat G1d' }).select('id_categoria').single(),
    )
    const idProd = await crearProducto(f.tenantId, cat.id_categoria, 'g1d-prod', 10000, 15000)

    const { error: errGlobal } = await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Global 100%',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 1,
      p_alcance: 'global',
    })
    expect(errGlobal).toBeNull()

    const idReglaCat = unwrapFixture(
      'regla cat',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Cat 200%',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 2,
        p_alcance: 'categoria',
        p_id_categoria: cat.id_categoria,
      }),
    ) as string

    await admin.rpc('sp_aplicar_regla_margen', { p_id_regla: idReglaCat })

    const { data: impBaja, error: impErr } = await admin.rpc('sp_impacto_baja_regla', { p_id_regla: idReglaCat })
    expect(impErr).toBeNull()
    expect(impBaja).toEqual([{ quedan_sin_regla: 0, pasan_a_otra: 1, suben: 0, bajan: 1 }])

    await admin.rpc('sp_baja_regla_precio', { p_id_regla: idReglaCat })

    const { data: ctrl } = await admin.rpc('sp_control_de_precios')
    const row = (ctrl as Array<Record<string, unknown>>).find((r) => r.id_producto === idProd)
    expect(Number(row?.precio_venta)).toBe(30000)
    expect(Number(row?.precio_proyectado)).toBe(20000)
    expect(row?.precio_venta_desactualizado).toBe(true)

    const { data: recalc } = await admin.rpc('sp_recalcular_precio_venta', { p_id_producto: idProd })
    expect(Number(recalc)).toBe(20000)
  })

  it('N1 y N2 y N3: lote mezcla con/sin regla, sp_impacto_baja_regla sin ver_costos y otro tenant', async () => {
    const f1 = await createTenantWithUser('pru-s2-n1a')
    const f2 = await createTenantWithUser('pru-s2-n1b')
    tenantsToClean.push(f1.tenantId, f2.tenantId)
    const admin1 = await signInAs(f1)
    const admin2 = await signInAs(f2)

    const sinCostos = await crearUsuarioConPermisos(f1, 'solo-margenes', {
      precios: ['ver', 'ver_margenes'],
    })
    const sinMargenes = await crearUsuarioConPermisos(f1, 'sin-margenes', {
      precios: ['ver'],
      inventario: ['ver_costos'],
    })

    const catCon = unwrapFixture(
      'catCon',
      await sr.from('categoria').insert({ id_tenant: f1.tenantId, nombre: 'Con' }).select('id_categoria').single(),
    )
    const catSin = unwrapFixture(
      'catSin',
      await sr.from('categoria').insert({ id_tenant: f1.tenantId, nombre: 'Sin' }).select('id_categoria').single(),
    )
    const idCon = await crearProducto(f1.tenantId, catCon.id_categoria, 'con-regla', 10000, 15000)
    const idSin = await crearProducto(f1.tenantId, catSin.id_categoria, 'sin-regla', 10000, 22000)

    const idRegla = unwrapFixture(
      'regla',
      await admin1.rpc('sp_create_regla_precio', {
        p_nombre: 'Cat 200%',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 2,
        p_alcance: 'categoria',
        p_id_categoria: catCon.id_categoria,
      }),
    ) as string

    // N1: lote mezcla con y sin regla
    const { data: batch, error: batchErr } = await admin1.rpc('sp_recalcular_precios_batch', {
      p_ids: [idCon, idSin],
    })
    expect(batchErr).toBeNull()
    const map = new Map((batch as Array<{ id_producto: string; precio: number }>).map((r) => [r.id_producto, Number(r.precio)]))
    expect(map.get(idCon)).toBe(30000)
    expect(map.get(idSin)).toBe(22000)

    // N2: sin ver_costos -> cantidades sin suben/bajan
    const { data: impSinCostos, error: errSinCostos } = await sinCostos.rpc('sp_impacto_baja_regla', {
      p_id_regla: idRegla,
    })
    expect(errSinCostos).toBeNull()
    expect(impSinCostos).toEqual([{ quedan_sin_regla: 1, pasan_a_otra: 0, suben: null, bajan: null }])

    // Sin ver_margenes -> no-permission
    const { error: errSinMarg } = await sinMargenes.rpc('sp_impacto_baja_regla', { p_id_regla: idRegla })
    expect(errSinMarg?.message).toContain('no-permission')

    // N3: otro tenant -> regla-not-found
    const { error: errOtro } = await admin2.rpc('sp_impacto_baja_regla', { p_id_regla: idRegla })
    expect(errOtro?.message).toContain('regla-not-found')
  })

  it('sp_marcar_precio_desactualizado_by_producto marca solo si cambia el precio y sin permisos marca igual (N4)', async () => {
    const f = await createTenantWithUser('pru-s2-marca')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)
    const soloCrearInv = await crearUsuarioConPermisos(f, 'inv-crear', {
      inventario: ['ver', 'crear'],
    })

    const cat = unwrapFixture(
      'cat',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat Marca' }).select('id_categoria').single(),
    )
    const idAlDia = await crearProducto(f.tenantId, cat.id_categoria, 'al-dia', 10000, 30000)
    const idDesact = await crearProducto(f.tenantId, cat.id_categoria, 'desact', 10000, 25000)

    const { error: errRegla } = await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Cat 200%',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 2,
      p_alcance: 'categoria',
      p_id_categoria: cat.id_categoria,
    })
    expect(errRegla).toBeNull()

    await sr.from('producto').update({ precio_venta_desactualizado: false }).in('id_producto', [idAlDia, idDesact])

    // Admin tiene ver_costos y ver_margenes: idAlDia no cambia precio -> sigue false; idDesact cambia -> true
    expect((await admin.rpc('sp_marcar_precio_desactualizado_by_producto', { p_id_producto: idAlDia })).error).toBeNull()
    expect((await admin.rpc('sp_marcar_precio_desactualizado_by_producto', { p_id_producto: idDesact })).error).toBeNull()

    const { data: prods1 } = await sr
      .from('producto')
      .select('id_producto, precio_venta_desactualizado')
      .in('id_producto', [idAlDia, idDesact])
    const m1 = new Map((prods1 ?? []).map((p) => [p.id_producto, p.precio_venta_desactualizado]))
    expect(m1.get(idAlDia)).toBe(false)
    expect(m1.get(idDesact)).toBe(true)

    // N4: sin permisos para comparar -> marca true aunque esté al día
    expect((await soloCrearInv.rpc('sp_marcar_precio_desactualizado_by_producto', { p_id_producto: idAlDia })).error).toBeNull()
    const { data: prodN4 } = await sr
      .from('producto')
      .select('precio_venta_desactualizado')
      .eq('id_producto', idAlDia)
      .single()
    expect(prodN4?.precio_venta_desactualizado).toBe(true)

    // Producto sin costo y marcado conserva la marca al refrescar y al recalcular
    const idSinCosto = await crearProducto(f.tenantId, cat.id_categoria, 'sin-costo-marcado', null, 18000)
    await sr.from('producto').update({ precio_venta_desactualizado: true }).eq('id_producto', idSinCosto)

    expect(
      (await admin.rpc('sp_marcar_precio_desactualizado_by_producto', { p_id_producto: idSinCosto })).error,
    ).toBeNull()
    const { data: scMarca } = await sr
      .from('producto')
      .select('precio_venta_desactualizado')
      .eq('id_producto', idSinCosto)
      .single()
    expect(scMarca?.precio_venta_desactualizado).toBe(true)

    await admin.rpc('sp_recalcular_precio_venta', { p_id_producto: idSinCosto })
    const { data: scRecalc } = await sr
      .from('producto')
      .select('precio_venta, precio_venta_desactualizado')
      .eq('id_producto', idSinCosto)
      .single()
    expect(Number(scRecalc?.precio_venta)).toBe(18000)
    expect(scRecalc?.precio_venta_desactualizado).toBe(true)
  })
})
