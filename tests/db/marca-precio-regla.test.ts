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

describe.skipIf(!hasTestDb)('producto-baja-no-vendible — Reglas de margen (REQ-PBAJA-05)', () => {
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

  async function setupProductoConProveedor(
    fixture: TenantFixture,
    admin: Awaited<ReturnType<typeof signInAs>>,
    idCategoria: string,
    idProveedor: string,
    costo: number | null,
    precioVenta: number | null,
    opts: { desactualizado?: boolean; idReglaAplicada?: string | null } = {},
  ) {
    const prod = unwrapFixture(
      'prod insert',
      await sr
        .from('producto')
        .insert({
          id_tenant: fixture.tenantId,
          id_categoria: idCategoria,
          nombre: withScopedTenant('prod'),
          precio_venta: precioVenta,
          precio_venta_desactualizado: opts.desactualizado ?? false,
          id_regla_margen_aplicada: opts.idReglaAplicada ?? null,
        })
        .select('id_producto')
        .single(),
    )

    // Vincula al proveedor mediante un ingreso confirmado
    const ing = unwrapFixture(
      'ingreso insert',
      await sr
        .from('ingreso_mercaderia')
        .insert({
          id_tenant: fixture.tenantId,
          id_proveedor: idProveedor,
          tipo_ingreso: 'compra',
        })
        .select('id_ingreso')
        .single(),
    )
    const { error: impErr } = await admin.rpc('sp_importar_remito', {
      p_id_ingreso: ing.id_ingreso,
      p_moneda: 'ARS',
      p_lineas: [
        {
          esNuevo: false,
          idProducto: prod.id_producto,
          nombre: 'Prod',
          costoUnitario: costo,
          partes: [{ talle: null, cantidad: 1 }],
        },
      ],
    })
    expect(impErr).toBeNull()
    const { error: confErr } = await admin.rpc('sp_confirmar_ingreso', {
      p_id_ingreso: ing.id_ingreso,
    })
    expect(confErr).toBeNull()

    // Reafirma estado inicial deseado tras confirmar ingreso (que puede marcar desactualizado)
    await sr
      .from('producto')
      .update({
        precio_venta: precioVenta,
        precio_venta_desactualizado: opts.desactualizado ?? false,
        id_regla_margen_aplicada: opts.idReglaAplicada ?? null,
      })
      .eq('id_producto', prod.id_producto)

    return prod.id_producto
  }

  it('Feliz (caso Glam): baja de regla de proveedor A marca productos de A y ninguno de B', async () => {
    const f = await createTenantWithUser('pbaja05-glam')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const cat = unwrapFixture(
      'cat',
      await sr
        .from('categoria')
        .insert({ id_tenant: f.tenantId, nombre: withScopedTenant('cat') })
        .select('id_categoria')
        .single(),
    )

    const provA = unwrapFixture(
      'provA',
      await sr
        .from('proveedor')
        .insert({ id_tenant: f.tenantId, nombre: withScopedTenant('ProvA'), tipo: 'mayorista' })
        .select('id_proveedor')
        .single(),
    )
    const provB = unwrapFixture(
      'provB',
      await sr
        .from('proveedor')
        .insert({ id_tenant: f.tenantId, nombre: withScopedTenant('ProvB'), tipo: 'mayorista' })
        .select('id_proveedor')
        .single(),
    )

    const pA = await setupProductoConProveedor(f, admin, cat.id_categoria, provA.id_proveedor, 1000, 1500)
    const pB = await setupProductoConProveedor(f, admin, cat.id_categoria, provB.id_proveedor, 1000, 2000)

    const { error: errGlobal } = await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Global 100%',
      p_tipo_regla: 'margen',
      p_alcance: 'global',
      p_tipo_valor: 'porcentaje',
      p_valor: 1.0,
    })
    expect(errGlobal).toBeNull()

    const { data: idReglaA } = await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Regla A 50%',
      p_tipo_regla: 'margen',
      p_alcance: 'proveedor',
      p_tipo_valor: 'porcentaje',
      p_valor: 0.5,
      p_id_proveedor: provA.id_proveedor,
    })
    const { data: idReglaB } = await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Regla B 100%',
      p_tipo_regla: 'margen',
      p_alcance: 'proveedor',
      p_tipo_valor: 'porcentaje',
      p_valor: 1.0,
      p_id_proveedor: provB.id_proveedor,
    })

    // Simulamos que ambos productos ya tenían aplicada su regla y estaban al día
    await sr
      .from('producto')
      .update({ precio_venta_desactualizado: false, id_regla_margen_aplicada: idReglaA })
      .eq('id_producto', pA)
    await sr
      .from('producto')
      .update({ precio_venta_desactualizado: false, id_regla_margen_aplicada: idReglaB })
      .eq('id_producto', pB)

    // Dar de baja regla A
    const { error: delErr } = await admin.rpc('sp_baja_regla_precio', {
      p_id_regla: idReglaA,
    })
    expect(delErr).toBeNull()

    const { data: rowA } = await sr
      .from('producto')
      .select('precio_venta_desactualizado')
      .eq('id_producto', pA)
      .single()
    const { data: rowB } = await sr
      .from('producto')
      .select('precio_venta_desactualizado')
      .eq('id_producto', pB)
      .single()

    expect(rowA?.precio_venta_desactualizado).toBe(true)
    expect(rowB?.precio_venta_desactualizado).toBe(false)
  })

  it('N1: sin precios.crear ni precios.eliminar → no-permission', async () => {
    const f = await createTenantWithUser('pbaja05-n1')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)
    const soloVer = await crearUsuarioConPermisos(f, 'solo-ver-precios', { precios: ['ver'] })

    const { data: idRegla } = await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Global 50%',
      p_tipo_regla: 'margen',
      p_alcance: 'global',
      p_tipo_valor: 'porcentaje',
      p_valor: 0.5,
    })

    const { error } = await soloVer.rpc('sp_marcar_precio_desactualizado_by_regla', {
      p_id_regla: idRegla,
    })
    expect(error?.message).toContain('no-permission')
  })

  it('N2: productos de otro tenant → no se tocan', async () => {
    const fA = await createTenantWithUser('pbaja05-n2a')
    const fB = await createTenantWithUser('pbaja05-n2b')
    tenantsToClean.push(fA.tenantId, fB.tenantId)
    const adminA = await signInAs(fA)

    const catB = unwrapFixture(
      'catB',
      await sr
        .from('categoria')
        .insert({ id_tenant: fB.tenantId, nombre: withScopedTenant('catB') })
        .select('id_categoria')
        .single(),
    )
    const prodB = unwrapFixture(
      'prodB',
      await sr
        .from('producto')
        .insert({
          id_tenant: fB.tenantId,
          id_categoria: catB.id_categoria,
          nombre: withScopedTenant('prodB'),
          precio_venta: 1000,
          precio_venta_desactualizado: false,
        })
        .select('id_producto')
        .single(),
    )

    const { data: idReglaA } = await adminA.rpc('sp_create_regla_precio', {
      p_nombre: 'Global A',
      p_tipo_regla: 'margen',
      p_alcance: 'global',
      p_tipo_valor: 'porcentaje',
      p_valor: 0.5,
    })
    expect(idReglaA).toBeTruthy()

    const { data: rowB } = await sr
      .from('producto')
      .select('precio_venta_desactualizado')
      .eq('id_producto', prodB.id_producto)
      .single()
    expect(rowB?.precio_venta_desactualizado).toBe(false)
  })

  it('N3: crear regla global cuando todos tienen regla más específica → 0 marcados', async () => {
    const f = await createTenantWithUser('pbaja05-n3')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const cat = unwrapFixture(
      'cat',
      await sr
        .from('categoria')
        .insert({ id_tenant: f.tenantId, nombre: withScopedTenant('cat') })
        .select('id_categoria')
        .single(),
    )
    const prod = unwrapFixture(
      'prod',
      await sr
        .from('producto')
        .insert({
          id_tenant: f.tenantId,
          id_categoria: cat.id_categoria,
          nombre: withScopedTenant('prod'),
          precio_venta: 1500,
          precio_venta_desactualizado: false,
        })
        .select('id_producto')
        .single(),
    )
    await admin.rpc('sp_set_costo_producto', { p_id_producto: prod.id_producto, p_costo: 1000 })
    await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Cat 50%',
      p_tipo_regla: 'margen',
      p_alcance: 'categoria',
      p_tipo_valor: 'porcentaje',
      p_valor: 0.5,
      p_id_categoria: cat.id_categoria,
    })
    await sr
      .from('producto')
      .update({ precio_venta: 1500, precio_venta_desactualizado: false })
      .eq('id_producto', prod.id_producto)

    const { data: idGlobal } = await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Global 100%',
      p_tipo_regla: 'margen',
      p_alcance: 'global',
      p_tipo_valor: 'porcentaje',
      p_valor: 1.0,
    })
    expect(idGlobal).toBeTruthy()

    const { data: row } = await sr
      .from('producto')
      .select('precio_venta_desactualizado')
      .eq('id_producto', prod.id_producto)
      .single()
    expect(row?.precio_venta_desactualizado).toBe(false)
  })

  it('N4: crear una regla y darla de baja sin aplicarla → los productos vuelven a quedar sin marca', async () => {
    const f = await createTenantWithUser('pbaja05-n4')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const cat = unwrapFixture(
      'cat',
      await sr
        .from('categoria')
        .insert({ id_tenant: f.tenantId, nombre: withScopedTenant('cat') })
        .select('id_categoria')
        .single(),
    )
    const prod = unwrapFixture(
      'prod',
      await sr
        .from('producto')
        .insert({
          id_tenant: f.tenantId,
          id_categoria: cat.id_categoria,
          nombre: withScopedTenant('prod'),
          precio_venta: 1000,
          precio_venta_desactualizado: false,
        })
        .select('id_producto')
        .single(),
    )
    await admin.rpc('sp_set_costo_producto', { p_id_producto: prod.id_producto, p_costo: 1000 })
    await sr
      .from('producto')
      .update({ precio_venta: 1000, precio_venta_desactualizado: false })
      .eq('id_producto', prod.id_producto)

    const { data: idRegla } = await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Global 50%',
      p_tipo_regla: 'margen',
      p_alcance: 'global',
      p_tipo_valor: 'porcentaje',
      p_valor: 0.5,
    })

    const { data: postAlta } = await sr
      .from('producto')
      .select('precio_venta_desactualizado')
      .eq('id_producto', prod.id_producto)
      .single()
    expect(postAlta?.precio_venta_desactualizado).toBe(true)

    await admin.rpc('sp_baja_regla_precio', { p_id_regla: idRegla })

    const { data: postBaja } = await sr
      .from('producto')
      .select('precio_venta_desactualizado')
      .eq('id_producto', prod.id_producto)
      .single()
    expect(postBaja?.precio_venta_desactualizado).toBe(false)
  })

  it('N5: producto marcado porque cambió su costo → la baja de una regla ajena no le saca la marca', async () => {
    const f = await createTenantWithUser('pbaja05-n5')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const catA = unwrapFixture(
      'catA',
      await sr
        .from('categoria')
        .insert({ id_tenant: f.tenantId, nombre: withScopedTenant('catA') })
        .select('id_categoria')
        .single(),
    )
    const catB = unwrapFixture(
      'catB',
      await sr
        .from('categoria')
        .insert({ id_tenant: f.tenantId, nombre: withScopedTenant('catB') })
        .select('id_categoria')
        .single(),
    )
    const prodA = unwrapFixture(
      'prodA',
      await sr
        .from('producto')
        .insert({
          id_tenant: f.tenantId,
          id_categoria: catA.id_categoria,
          nombre: withScopedTenant('prodA'),
          precio_venta: 1000,
          precio_venta_desactualizado: true,
        })
        .select('id_producto')
        .single(),
    )
    // Regla propia para A (precio proyectado 1200 * 1.5 = 1800 != 1000)
    const { error: errReglaA } = await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Regla A',
      p_tipo_regla: 'margen',
      p_alcance: 'categoria',
      p_tipo_valor: 'porcentaje',
      p_valor: 0.5,
      p_id_categoria: catA.id_categoria,
    })
    expect(errReglaA).toBeNull()

    // Costo distinto al precio_venta (1200 != 1000)
    await admin.rpc('sp_set_costo_producto', { p_id_producto: prodA.id_producto, p_costo: 1200 })

    const { data: idReglaB } = await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Regla B',
      p_tipo_regla: 'margen',
      p_alcance: 'categoria',
      p_tipo_valor: 'porcentaje',
      p_valor: 0.5,
      p_id_categoria: catB.id_categoria,
    })

    await admin.rpc('sp_baja_regla_precio', { p_id_regla: idReglaB })

    const { data: rowA } = await sr
      .from('producto')
      .select('precio_venta_desactualizado')
      .eq('id_producto', prodA.id_producto)
      .single()
    expect(rowA?.precio_venta_desactualizado).toBe(true)
  })

  it('N6: quien opera no tiene inventario.ver_costos → marca alcanzados y no desmarca ninguno', async () => {
    const f = await createTenantWithUser('pbaja05-n6')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)
    const sinCostos = await crearUsuarioConPermisos(f, 'precios-sin-costos', {
      precios: ['ver', 'crear', 'eliminar', 'ver_margenes'],
    })

    const cat = unwrapFixture(
      'cat',
      await sr
        .from('categoria')
        .insert({ id_tenant: f.tenantId, nombre: withScopedTenant('cat') })
        .select('id_categoria')
        .single(),
    )
    const prod = unwrapFixture(
      'prod',
      await sr
        .from('producto')
        .insert({
          id_tenant: f.tenantId,
          id_categoria: cat.id_categoria,
          nombre: withScopedTenant('prod'),
          precio_venta: 1000,
          precio_venta_desactualizado: false,
        })
        .select('id_producto')
        .single(),
    )
    await admin.rpc('sp_set_costo_producto', { p_id_producto: prod.id_producto, p_costo: 1000 })
    await sr
      .from('producto')
      .update({ precio_venta: 1000, precio_venta_desactualizado: false })
      .eq('id_producto', prod.id_producto)

    const { data: idRegla } = await sinCostos.rpc('sp_create_regla_precio', {
      p_nombre: 'Cat 50%',
      p_tipo_regla: 'margen',
      p_alcance: 'categoria',
      p_tipo_valor: 'porcentaje',
      p_valor: 0.5,
      p_id_categoria: cat.id_categoria,
    })

    const { data: postAlta } = await sr
      .from('producto')
      .select('precio_venta_desactualizado')
      .eq('id_producto', prod.id_producto)
      .single()
    expect(postAlta?.precio_venta_desactualizado).toBe(true)

    // Al dar de baja sin ver_costos, no desmarca
    await sinCostos.rpc('sp_baja_regla_precio', { p_id_regla: idRegla })
    const { data: postBaja } = await sr
      .from('producto')
      .select('precio_venta_desactualizado')
      .eq('id_producto', prod.id_producto)
      .single()
    expect(postBaja?.precio_venta_desactualizado).toBe(true)
  })

  it('N7: regla de descuento o recargo → 0 marcados', async () => {
    const f = await createTenantWithUser('pbaja05-n7')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const cat = unwrapFixture(
      'cat',
      await sr
        .from('categoria')
        .insert({ id_tenant: f.tenantId, nombre: withScopedTenant('cat') })
        .select('id_categoria')
        .single(),
    )
    const prod = unwrapFixture(
      'prod',
      await sr
        .from('producto')
        .insert({
          id_tenant: f.tenantId,
          id_categoria: cat.id_categoria,
          nombre: withScopedTenant('prod'),
          precio_venta: 1000,
          precio_venta_desactualizado: false,
        })
        .select('id_producto')
        .single(),
    )

    const { data: idDesc } = await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Desc 10%',
      p_tipo_regla: 'descuento',
      p_alcance: 'global',
      p_tipo_valor: 'porcentaje',
      p_valor: 0.1,
    })
    const { data: countMarked } = await admin.rpc('sp_marcar_precio_desactualizado_by_regla', {
      p_id_regla: idDesc,
    })
    expect(countMarked).toBe(0)

    const { data: row } = await sr
      .from('producto')
      .select('precio_venta_desactualizado')
      .eq('id_producto', prod.id_producto)
      .single()
    expect(row?.precio_venta_desactualizado).toBe(false)
  })

  it('N8: producto sin costo vigente alcanzado por la regla, con los dos permisos → conserva marca que tenía', async () => {
    const f = await createTenantWithUser('pbaja05-n8')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const cat = unwrapFixture(
      'cat',
      await sr
        .from('categoria')
        .insert({ id_tenant: f.tenantId, nombre: withScopedTenant('cat') })
        .select('id_categoria')
        .single(),
    )
    const prod = unwrapFixture(
      'prod',
      await sr
        .from('producto')
        .insert({
          id_tenant: f.tenantId,
          id_categoria: cat.id_categoria,
          nombre: withScopedTenant('prod'),
          precio_venta: null,
          precio_venta_desactualizado: false,
        })
        .select('id_producto')
        .single(),
    )

    await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Global 50%',
      p_tipo_regla: 'margen',
      p_alcance: 'global',
      p_tipo_valor: 'porcentaje',
      p_valor: 0.5,
    })

    const { data: row } = await sr
      .from('producto')
      .select('precio_venta_desactualizado')
      .eq('id_producto', prod.id_producto)
      .single()
    expect(row?.precio_venta_desactualizado).toBe(false)
  })
})
