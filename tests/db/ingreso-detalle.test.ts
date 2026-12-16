import { describe, expect, it } from 'vitest'
import { createServiceRoleTestClient } from '@/lib/dal/supabase-test'
import { createTenantWithUser, hasTestDb, signInAs, unwrapFixture, withScopedTenant } from './_helpers'

/**
 * A tenant holding one CONFIRMED goods receipt with a single line.
 *
 * Built in that order on purpose: the line is inserted while the receipt is
 * still open, and only then is the receipt confirmed. Inserting into a
 * confirmed receipt is exactly what the 00051 trigger rejects, so a fixture
 * that confirmed first could not build itself.
 */
async function tenantConUnIngresoConfirmado() {
  const serviceRole = createServiceRoleTestClient()

  const tenant = unwrapFixture(
    'tenant insert',
    await serviceRole
      .from('tenant')
      .insert({
        nombre_comercial: 'Fixture ingreso confirmado',
        subdominio: withScopedTenant('ingreso-confirmado'),
      })
      .select('id_tenant')
      .single(),
  )

  const categoria = unwrapFixture(
    'categoria insert',
    await serviceRole
      .from('categoria')
      .insert({ id_tenant: tenant.id_tenant, nombre: 'Fixture categoría' })
      .select('id_categoria')
      .single(),
  )

  const producto = unwrapFixture(
    'producto insert',
    await serviceRole
      .from('producto')
      .insert({
        id_tenant: tenant.id_tenant,
        id_categoria: categoria.id_categoria,
        nombre: 'Fixture producto',
      })
      .select('id_producto')
      .single(),
  )

  const ingreso = unwrapFixture(
    'ingreso insert',
    await serviceRole
      .from('ingreso_mercaderia')
      .insert({ id_tenant: tenant.id_tenant, tipo_ingreso: 'compra', confirmado: false })
      .select('id_ingreso')
      .single(),
  )

  const detalle = unwrapFixture(
    'detalle insert',
    await serviceRole
      .from('ingreso_mercaderia_detalle')
      .insert({
        id_tenant: tenant.id_tenant,
        id_ingreso: ingreso.id_ingreso,
        id_producto: producto.id_producto,
        cantidad: 1,
      })
      .select('id_detalle')
      .single(),
  )

  unwrapFixture(
    'detalle costo insert',
    await serviceRole
      .from('ingreso_detalle_costo')
      .insert({
        id_detalle: detalle.id_detalle,
        id_tenant: tenant.id_tenant,
        costo_unitario: 100,
      })
      .select('id_detalle')
      .single(),
  )

  const confirmar = await serviceRole
    .from('ingreso_mercaderia')
    .update({ confirmado: true })
    .eq('id_ingreso', ingreso.id_ingreso)
  if (confirmar.error) throw new Error(`fixture confirmar: ${confirmar.error.message}`)

  return {
    serviceRole,
    tenantId: tenant.id_tenant as string,
    ingresoId: ingreso.id_ingreso as string,
    detalleId: detalle.id_detalle as string,
  }
}

describe.skipIf(!hasTestDb)('ingreso_mercaderia_detalle — 00051 / 00065', () => {
  it('refuses to delete a single line of a confirmed receipt (00051)', async () => {
    const fx = await tenantConUnIngresoConfirmado()

    const { error } = await fx.serviceRole
      .from('ingreso_mercaderia_detalle')
      .delete()
      .eq('id_detalle', fx.detalleId)

    expect(error).not.toBeNull()
    expect(error?.message).toContain('ingreso-confirmado')
  })

  it('deletes the whole tenant even though its receipt is confirmed (00065)', async () => {
    const fx = await tenantConUnIngresoConfirmado()

    // `ingreso_mercaderia_detalle` reaches `tenant` through two cascading FKs
    // at once — its own `id_tenant` and its receipt's. Through the direct one
    // the header is still alive when the lines go, which is what used to make
    // the 00051 trigger abort this delete and left every tenant that had ever
    // confirmed a receipt impossible to remove.
    const { error } = await fx.serviceRole.from('tenant').delete().eq('id_tenant', fx.tenantId)
    expect(error).toBeNull()

    const { data } = await fx.serviceRole
      .from('ingreso_mercaderia_detalle')
      .select('id_detalle')
      .eq('id_detalle', fx.detalleId)
    expect(data).toEqual([])
  })
})

async function setupTenantIngresoConStock(
  prefix: string,
  permisosPersonalizados?: Record<string, string[]>,
) {
  const tenant = await createTenantWithUser(prefix)
  const { serviceRole } = tenant

  let auth = await signInAs(tenant)
  if (permisosPersonalizados) {
    const rolCustom = unwrapFixture(
      'rol custom',
      await serviceRole
        .from('rol')
        .insert({
          id_tenant: tenant.tenantId,
          nombre: `Rol ${prefix}`,
          permisos: permisosPersonalizados,
        })
        .select('id_rol')
        .single(),
    )
    const email = `${withScopedTenant(`${prefix}-op`)}@example.com`
    const password = 'Op-Password-1!'
    const { data: opUser, error: errOp } = await serviceRole.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    })
    if (errOp || !opUser?.user) throw new Error(`createUser op: ${errOp?.message}`)
    unwrapFixture(
      'usuario op insert',
      await serviceRole
        .from('usuario')
        .insert({
          id_usuario: opUser.user.id,
          id_tenant: tenant.tenantId,
          email,
          nombre_completo: `Op ${prefix}`,
          id_rol: rolCustom.id_rol,
        })
        .select('id_usuario')
        .single(),
    )
    auth = await signInAs({ email, password })
  }

  const proveedor = unwrapFixture(
    'proveedor insert',
    await serviceRole
      .from('proveedor')
      .insert({ id_tenant: tenant.tenantId, nombre: `Prov ${prefix}` })
      .select('id_proveedor')
      .single(),
  )

  const categoria = unwrapFixture(
    'categoria insert',
    await serviceRole
      .from('categoria')
      .insert({ id_tenant: tenant.tenantId, nombre: `Cat ${prefix}` })
      .select('id_categoria')
      .single(),
  )

  const producto = unwrapFixture(
    'producto insert',
    await serviceRole
      .from('producto')
      .insert({
        id_tenant: tenant.tenantId,
        id_categoria: categoria.id_categoria,
        nombre: `Prod ${prefix}`,
      })
      .select('id_producto')
      .single(),
  )

  return {
    tenant,
    auth,
    proveedorId: proveedor.id_proveedor as string,
    productoId: producto.id_producto as string,
  }
}

async function contarIngresosTenant(
  serviceRole: ReturnType<typeof createServiceRoleTestClient>,
  tenantId: string,
): Promise<number> {
  const { count, error } = await serviceRole
    .from('ingreso_mercaderia')
    .select('id_ingreso', { count: 'exact', head: true })
    .eq('id_tenant', tenantId)
  if (error) throw new Error(`contarIngresosTenant: ${error.message}`)
  return count ?? 0
}

describe.skipIf(!hasTestDb)('sp_crear_ingreso_con_stock — 00180', () => {
  it('1. caso feliz con 2 talles y costo: 1 ingreso confirmado, 2 detalles, 2 costos y N ítems', async () => {
    const fx = await setupTenantIngresoConStock('ing-stock-ok')

    const { data: itemsCreados, error } = await fx.auth.rpc('sp_crear_ingreso_con_stock', {
      p_id_proveedor: fx.proveedorId,
      p_id_producto: fx.productoId,
      p_tipo_ingreso: 'compra',
      p_observaciones: 'Alta inicial',
      p_items: [
        { talle: 'S', cantidad: 2 },
        { talle: 'M', cantidad: 3 },
      ],
      p_costo_unitario: 1500,
    })

    expect(error).toBeNull()
    expect(itemsCreados).toBe(5)

    const { data: ingresos } = await fx.tenant.serviceRole
      .from('ingreso_mercaderia')
      .select('id_ingreso, confirmado')
      .eq('id_tenant', fx.tenant.tenantId)
    expect(ingresos).toHaveLength(1)
    expect(ingresos![0].confirmado).toBe(true)

    const idIngreso = ingresos![0].id_ingreso
    const { data: detalles } = await fx.tenant.serviceRole
      .from('ingreso_mercaderia_detalle')
      .select('id_detalle, talle, cantidad')
      .eq('id_ingreso', idIngreso)
    expect(detalles).toHaveLength(2)

    const idsDetalle = detalles!.map((d) => d.id_detalle)
    const { data: costos } = await fx.tenant.serviceRole
      .from('ingreso_detalle_costo')
      .select('id_detalle, costo_unitario')
      .in('id_detalle', idsDetalle)
    expect(costos).toHaveLength(2)
    expect(costos!.every((c) => Number(c.costo_unitario) === 1500)).toBe(true)

    const { count: countItems } = await fx.tenant.serviceRole
      .from('item_producto')
      .select('id_item', { count: 'exact', head: true })
      .eq('id_ingreso', idIngreso)
    expect(countItems).toBe(itemsCreados)
  })

  it('2. sin costo: no crea filas en ingreso_detalle_costo', async () => {
    const fx = await setupTenantIngresoConStock('ing-stock-sincosto')

    const { data: itemsCreados, error } = await fx.auth.rpc('sp_crear_ingreso_con_stock', {
      p_id_proveedor: fx.proveedorId,
      p_id_producto: fx.productoId,
      p_items: [{ talle: 'U', cantidad: 2 }],
      p_costo_unitario: null,
    })

    expect(error).toBeNull()
    expect(itemsCreados).toBe(2)

    const { data: detalles } = await fx.tenant.serviceRole
      .from('ingreso_mercaderia_detalle')
      .select('id_detalle')
      .eq('id_tenant', fx.tenant.tenantId)
    expect(detalles).toHaveLength(1)

    const { data: costos } = await fx.tenant.serviceRole
      .from('ingreso_detalle_costo')
      .select('id_detalle')
      .eq('id_detalle', detalles![0].id_detalle)
    expect(costos).toEqual([])
  })

  it('3 & 6. proveedor de otro tenant -> proveedor-not-found y no queda ningún ingreso', async () => {
    const fxA = await setupTenantIngresoConStock('ing-stock-prov-a')
    const fxB = await setupTenantIngresoConStock('ing-stock-prov-b')

    const antes = await contarIngresosTenant(fxA.tenant.serviceRole, fxA.tenant.tenantId)
    const { error } = await fxA.auth.rpc('sp_crear_ingreso_con_stock', {
      p_id_proveedor: fxB.proveedorId,
      p_id_producto: fxA.productoId,
      p_items: [{ talle: 'M', cantidad: 1 }],
    })
    const despues = await contarIngresosTenant(fxA.tenant.serviceRole, fxA.tenant.tenantId)

    expect(error).not.toBeNull()
    expect(error?.message).toContain('proveedor-not-found')
    expect(despues).toBe(antes)
  })

  it('4 & 6. producto de otro tenant -> producto-not-found y no queda ningún ingreso', async () => {
    const fxA = await setupTenantIngresoConStock('ing-stock-prod-a')
    const fxB = await setupTenantIngresoConStock('ing-stock-prod-b')

    const antes = await contarIngresosTenant(fxA.tenant.serviceRole, fxA.tenant.tenantId)
    const { error } = await fxA.auth.rpc('sp_crear_ingreso_con_stock', {
      p_id_proveedor: fxA.proveedorId,
      p_id_producto: fxB.productoId,
      p_items: [{ talle: 'M', cantidad: 1 }],
    })
    const despues = await contarIngresosTenant(fxA.tenant.serviceRole, fxA.tenant.tenantId)

    expect(error).not.toBeNull()
    expect(error?.message).toContain('producto-not-found')
    expect(despues).toBe(antes)
  })

  it('5 & 6. p_items vacío -> items-vacios; cantidad 0 -> cantidad-invalida, sin borrador residual', async () => {
    const fx = await setupTenantIngresoConStock('ing-stock-valid')

    const antesVacio = await contarIngresosTenant(fx.tenant.serviceRole, fx.tenant.tenantId)
    const { error: errVacio } = await fx.auth.rpc('sp_crear_ingreso_con_stock', {
      p_id_proveedor: fx.proveedorId,
      p_id_producto: fx.productoId,
      p_items: [],
    })
    const despuesVacio = await contarIngresosTenant(fx.tenant.serviceRole, fx.tenant.tenantId)

    expect(errVacio).not.toBeNull()
    expect(errVacio?.message).toContain('items-vacios')
    expect(despuesVacio).toBe(antesVacio)

    const { error: errCant } = await fx.auth.rpc('sp_crear_ingreso_con_stock', {
      p_id_proveedor: fx.proveedorId,
      p_id_producto: fx.productoId,
      p_items: [{ talle: 'S', cantidad: 0 }],
    })
    const despuesCant = await contarIngresosTenant(fx.tenant.serviceRole, fx.tenant.tenantId)

    expect(errCant).not.toBeNull()
    expect(errCant?.message).toContain('cantidad-invalida')
    expect(despuesCant).toBe(antesVacio)
  })

  it('7. costo sin inventario.cargar_costos -> no-permission', async () => {
    const fx = await setupTenantIngresoConStock('ing-stock-noperm', {
      inventario: ['ver', 'crear'],
    })

    const antes = await contarIngresosTenant(fx.tenant.serviceRole, fx.tenant.tenantId)
    const { error } = await fx.auth.rpc('sp_crear_ingreso_con_stock', {
      p_id_proveedor: fx.proveedorId,
      p_id_producto: fx.productoId,
      p_items: [{ talle: 'S', cantidad: 1 }],
      p_costo_unitario: 500,
    })
    const despues = await contarIngresosTenant(fx.tenant.serviceRole, fx.tenant.tenantId)

    expect(error).not.toBeNull()
    expect(error?.message).toContain('no-permission')
    expect(despues).toBe(antes)
  })
})
