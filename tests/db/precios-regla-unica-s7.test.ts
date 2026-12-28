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

describe.skipIf(!hasTestDb)('precios-regla-unica — Slice 7 (conflictos en base y buscador > 1000)', () => {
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

  it('conflictos por producto, categoría y global con igual y mayor especificidad', async () => {
    const f = await createTenantWithUser('pru-s7-conf')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const catA = unwrapFixture(
      'cat A',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat A' }).select('id_categoria').single(),
    )
    const catB = unwrapFixture(
      'cat B',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat B' }).select('id_categoria').single(),
    )

    const pA1 = unwrapFixture(
      'pA1',
      await sr
        .from('producto')
        .insert({ id_tenant: f.tenantId, id_categoria: catA.id_categoria, nombre: 'PA1', activo: true })
        .select('id_producto')
        .single(),
    ).id_producto as string
    const pA2 = unwrapFixture(
      'pA2',
      await sr
        .from('producto')
        .insert({ id_tenant: f.tenantId, id_categoria: catA.id_categoria, nombre: 'PA2', activo: true })
        .select('id_producto')
        .single(),
    ).id_producto as string
    await sr
      .from('producto')
      .insert({ id_tenant: f.tenantId, id_categoria: catB.id_categoria, nombre: 'PB1', activo: true })

    const idGlobal = unwrapFixture(
      'rGlobal',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Global 50%',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 0.5,
        p_alcance: 'global',
      }),
    ) as string
    const idCatA = unwrapFixture(
      'rCatA',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Cat A 100%',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 1,
        p_alcance: 'categoria',
        p_id_categoria: catA.id_categoria,
      }),
    ) as string
    const idProdA1 = unwrapFixture(
      'rProdA1',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Prod A1 200%',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 2,
        p_alcance: 'producto',
        p_id_producto: pA1,
      }),
    ) as string

    // Global: pisa a rGlobal (1 prod PB1), la pisan rCatA (1 prod PA2) y rProdA1 (1 prod PA1)
    const { data: confGlobal, error: errGlobal } = await admin.rpc('rf_conflictos_regla_margen', {
      p_alcance: 'global',
      p_id_objetivo: null,
    })
    expect(errGlobal).toBeNull()
    expect(confGlobal).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ relacion: 'pisa', id_regla: idGlobal, productos: 1 }),
        expect.objectContaining({ relacion: 'la_pisan', id_regla: idCatA, productos: 1 }),
        expect.objectContaining({ relacion: 'la_pisan', id_regla: idProdA1, productos: 1 }),
      ]),
    )

    // Categoría A: pisa a rCatA (igual especificidad, 1 prod PA2), la pisa rProdA1 (mayor especificidad, 1 prod PA1)
    const { data: confCat, error: errCat } = await admin.rpc('rf_conflictos_regla_margen', {
      p_alcance: 'categoria',
      p_id_objetivo: catA.id_categoria,
    })
    expect(errCat).toBeNull()
    expect(confCat).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ relacion: 'pisa', id_regla: idCatA, productos: 1 }),
        expect.objectContaining({ relacion: 'la_pisan', id_regla: idProdA1, productos: 1 }),
      ]),
    )

    // Producto PA2 (que hoy resuelve rCatA): producto pisa a categoría
    const { data: confProd, error: errProd } = await admin.rpc('rf_conflictos_regla_margen', {
      p_alcance: 'producto',
      p_id_objetivo: pA2,
    })
    expect(errProd).toBeNull()
    expect(confProd).toEqual([
      expect.objectContaining({ relacion: 'pisa', id_regla: idCatA, productos: 1 }),
    ])
  })

  it('sin ver_margenes -> no-permission; otro tenant -> 0 filas', async () => {
    const f = await createTenantWithUser('pru-s7-perm')
    const otro = await createTenantWithUser('pru-s7-otro')
    tenantsToClean.push(f.tenantId, otro.tenantId)
    const admin = await signInAs(f)

    await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Global 50%',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 0.5,
      p_alcance: 'global',
    })

    const sinMargenes = await crearUsuarioConPermisos(f, 'sin-margenes-s7', {
      precios: ['ver', 'crear'],
    })
    const { error: errPerm } = await sinMargenes.rpc('rf_conflictos_regla_margen', {
      p_alcance: 'global',
      p_id_objetivo: null,
    })
    expect(errPerm?.message).toContain('no-permission')

    const adminOtro = await signInAs(otro)
    const { data: filasOtro, error: errOtro } = await adminOtro.rpc('rf_conflictos_regla_margen', {
      p_alcance: 'global',
      p_id_objetivo: null,
    })
    expect(errOtro).toBeNull()
    expect(filasOtro).toHaveLength(0)
  })

  it('el producto 1.200 es elegible en lectura por tandas (sin corte en 1.000)', async () => {
    const f = await createTenantWithUser('pru-s7-1200')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const cat = unwrapFixture(
      'cat 1200 s7',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat 1200' }).select('id_categoria').single(),
    )

    const batch = Array.from({ length: 1200 }, (_, i) => ({
      id_tenant: f.tenantId,
      id_categoria: cat.id_categoria,
      nombre: i === 1199 ? 'zzz-producto-1200' : `Prod ${String(i + 1).padStart(4, '0')}`,
      activo: true,
    }))
    const { error: insErr } = await sr.from('producto').insert(batch)
    if (insErr) throw new Error(insErr.message)

    // Simula la lectura por tandas con id_producto como último orden
    const todos: Array<{ id_producto: string; nombre: string }> = []
    let offset = 0
    const lote = 1000
    while (true) {
      const { data, error } = await admin
        .from('producto')
        .select('id_producto, nombre')
        .eq('activo', true)
        .order('nombre', { ascending: true })
        .order('id_producto', { ascending: true })
        .range(offset, offset + lote - 1)
      if (error) throw new Error(error.message)
      const rows = (data ?? []) as Array<{ id_producto: string; nombre: string }>
      todos.push(...rows)
      if (rows.length < lote) break
      offset += lote
    }

    expect(todos).toHaveLength(1200)
    expect(todos[1199].nombre).toBe('zzz-producto-1200')
  }, 60000)
})
