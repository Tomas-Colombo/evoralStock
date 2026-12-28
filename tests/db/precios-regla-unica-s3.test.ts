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

describe.skipIf(!hasTestDb)('precios-regla-unica — Slice 3 (REQ-PRE-03, G0, G2, N1–N6)', () => {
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

  it('G0 y G2: precio_fijo no cambia al cambiar el costo, gana la última y al dar de baja vuelve a la anterior', async () => {
    const f = await createTenantWithUser('pru-s3-g2')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    // G0: fn_calcular_precio_con_margen con precio_fijo
    const { data: g0a } = await admin.rpc('fn_calcular_precio_con_margen', {
      p_costo: 10000,
      p_tipo_valor: 'precio_fijo',
      p_valor: 29990,
    })
    expect(Number(g0a)).toBe(29990)
    const { data: g0b } = await admin.rpc('fn_calcular_precio_con_margen', {
      p_costo: 40000,
      p_tipo_valor: 'precio_fijo',
      p_valor: 29990,
    })
    expect(Number(g0b)).toBe(29990)
    const { data: g0Null } = await admin.rpc('fn_calcular_precio_con_margen', {
      p_costo: null,
      p_tipo_valor: 'precio_fijo',
      p_valor: 29990,
    })
    expect(g0Null).toBeNull()

    const cat = unwrapFixture(
      'cat',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat G2' }).select('id_categoria').single(),
    )
    const prod = unwrapFixture(
      'prod',
      await sr
        .from('producto')
        .insert({
          id_tenant: f.tenantId,
          id_categoria: cat.id_categoria,
          nombre: withScopedTenant('g2-prod'),
          precio_venta: 30000,
          activo: true,
        })
        .select('id_producto')
        .single(),
    )
    const { error: errCosto } = await sr.from('costo_producto').insert({
      id_tenant: f.tenantId,
      id_producto: prod.id_producto,
      costo: 10000,
    })
    expect(errCosto).toBeNull()

    const { error: errCat } = await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Cat 200%',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 2,
      p_alcance: 'categoria',
      p_id_categoria: cat.id_categoria,
    })
    expect(errCat).toBeNull()

    const idFijo1 = unwrapFixture(
      'fijo1',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Fijo 30000',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'precio_fijo',
        p_valor: 30000,
        p_alcance: 'producto',
        p_id_producto: prod.id_producto,
      }),
    ) as string

    await admin.rpc('sp_recalcular_precio_venta', { p_id_producto: prod.id_producto })

    // Costo cambia a 8000, 12000 y 32000 -> no queda marcado y sigue en 30000
    for (const nuevoCosto of [8000, 12000, 32000]) {
      const { error: eSet } = await admin.rpc('sp_set_costo_producto', {
        p_id_producto: prod.id_producto,
        p_costo: nuevoCosto,
      })
      expect(eSet).toBeNull()

      const { error: eMarca } = await admin.rpc('sp_marcar_precio_desactualizado_by_producto', {
        p_id_producto: prod.id_producto,
      })
      expect(eMarca).toBeNull()

      const { data: row } = await sr
        .from('producto')
        .select('precio_venta, precio_venta_desactualizado')
        .eq('id_producto', prod.id_producto)
        .single()
      expect(Number(row?.precio_venta)).toBe(30000)
      expect(row?.precio_venta_desactualizado).toBe(false)
    }

    // Costo en 12000, segunda regla de precio fijo 34990 -> gana la última
    await admin.rpc('sp_set_costo_producto', { p_id_producto: prod.id_producto, p_costo: 12000 })
    const idFijo2 = unwrapFixture(
      'fijo2',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Fijo 34990',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'precio_fijo',
        p_valor: 34990,
        p_alcance: 'producto',
        p_id_producto: prod.id_producto,
      }),
    ) as string
    const { data: aplicado2 } = await admin.rpc('sp_recalcular_precio_venta', { p_id_producto: prod.id_producto })
    expect(Number(aplicado2)).toBe(34990)

    // Baja de 34990 -> vuelve a 30000 pendiente
    await admin.rpc('sp_baja_regla_precio', { p_id_regla: idFijo2 })
    const { data: ctrl1 } = await admin.rpc('sp_control_de_precios')
    const c1 = (ctrl1 as Array<Record<string, unknown>>).find((r) => r.id_producto === prod.id_producto)
    expect(Number(c1?.precio_venta)).toBe(34990)
    expect(Number(c1?.precio_proyectado)).toBe(30000)

    // Baja de 30000 -> resuelve categoría 200% sobre 12000 = 36000
    await admin.rpc('sp_baja_regla_precio', { p_id_regla: idFijo1 })
    const { data: ctrl2 } = await admin.rpc('sp_control_de_precios')
    const c2 = (ctrl2 as Array<Record<string, unknown>>).find((r) => r.id_producto === prod.id_producto)
    expect(Number(c2?.precio_proyectado)).toBe(36000)
  })

  it('N1, N2, N3, N4, N6: rechazos de precio_fijo en regla_precio y recargo_cuotas, monto_fijo previo y permisos', async () => {
    const f = await createTenantWithUser('pru-s3-neg')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)
    const sinCrear = await crearUsuarioConPermisos(f, 'sin-crear', { precios: ['ver', 'ver_margenes'] })
    const sinMargenes = await crearUsuarioConPermisos(f, 'sin-margenes', { precios: ['ver', 'crear'] })

    const cat = unwrapFixture(
      'cat',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat N' }).select('id_categoria').single(),
    )
    const prod = unwrapFixture(
      'prod',
      await sr
        .from('producto')
        .insert({ id_tenant: f.tenantId, id_categoria: cat.id_categoria, nombre: withScopedTenant('n-prod'), activo: true })
        .select('id_producto')
        .single(),
    )

    // N1: alcance != producto o tipo_regla != margen -> regla-precio-fijo-invalida
    const { error: eGlobal } = await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Fijo Global',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'precio_fijo',
      p_valor: 1000,
      p_alcance: 'global',
    })
    expect(eGlobal?.message).toContain('regla-precio-fijo-invalida')

    const { error: eCat } = await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Fijo Cat',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'precio_fijo',
      p_valor: 1000,
      p_alcance: 'categoria',
      p_id_categoria: cat.id_categoria,
    })
    expect(eCat?.message).toContain('regla-precio-fijo-invalida')

    const { error: eDesc } = await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Fijo Desc',
      p_tipo_regla: 'descuento',
      p_tipo_valor: 'precio_fijo',
      p_valor: 1000,
      p_alcance: 'producto',
      p_id_producto: prod.id_producto,
    })
    expect(eDesc?.message).toContain('regla-precio-fijo-invalida')

    const prov = unwrapFixture(
      'prov',
      await sr
        .from('proveedor')
        .insert({ id_tenant: f.tenantId, nombre: withScopedTenant('Prov Fijo') })
        .select('id_proveedor')
        .single(),
    )
    const { error: eProv } = await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Fijo Prov',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'precio_fijo',
      p_valor: 1000,
      p_alcance: 'proveedor',
      p_id_proveedor: prov.id_proveedor,
    })
    expect(eProv?.message).toContain('regla-precio-fijo-invalida')

    // N2: valor <= 0 (cero o negativo) -> regla-precio-fijo-invalida
    const { error: eCero } = await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Fijo Cero',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'precio_fijo',
      p_valor: 0,
      p_alcance: 'producto',
      p_id_producto: prod.id_producto,
    })
    expect(eCero?.message).toContain('regla-precio-fijo-invalida')

    const { error: eNeg } = await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Fijo Neg',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'precio_fijo',
      p_valor: -500,
      p_alcance: 'producto',
      p_id_producto: prod.id_producto,
    })
    expect(eNeg?.message).toContain('regla-precio-fijo-invalida')

    // Check directo en regla_precio
    const { error: eCheckRegla } = await sr.from('regla_precio').insert({
      id_tenant: f.tenantId,
      nombre: 'Bypass',
      tipo_regla: 'margen',
      tipo_valor: 'precio_fijo',
      valor: 1000,
      alcance: 'global',
    })
    expect(eCheckRegla?.message).toContain('regla_precio_precio_fijo_ck')

    // N3: recargo_cuotas con precio_fijo rechazado por check
    const { error: eRecargo } = await sr.from('recargo_cuotas').insert({
      id_tenant: f.tenantId,
      cuotas: 3,
      tipo_valor: 'precio_fijo',
      valor: 1000,
    })
    expect(eRecargo?.message).toContain('recargo_cuotas_sin_precio_fijo_ck')

    // N4: monto_fijo previo sigue sumando costo + valor
    const { data: montoPrev } = await admin.rpc('fn_calcular_precio_con_margen', {
      p_costo: 10000,
      p_tipo_valor: 'monto_fijo',
      p_valor: 5000,
    })
    expect(Number(montoPrev)).toBe(15000)

    // N6: sin precios.crear o sin ver_margenes -> no-permission
    const { error: eSinCrear } = await sinCrear.rpc('sp_create_regla_precio', {
      p_nombre: 'Sin Crear',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'precio_fijo',
      p_valor: 1000,
      p_alcance: 'producto',
      p_id_producto: prod.id_producto,
    })
    expect(eSinCrear?.message).toContain('no-permission')

    const { error: eSinMarg } = await sinMargenes.rpc('sp_create_regla_precio', {
      p_nombre: 'Sin Marg',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'precio_fijo',
      p_valor: 1000,
      p_alcance: 'producto',
      p_id_producto: prod.id_producto,
    })
    expect(eSinMarg?.message).toContain('no-permission')
  })
})
