import { describe, expect, it } from 'vitest'
import { createServiceRoleTestClient } from '@/lib/dal/supabase-test'
import {
  createTenantWithUser,
  hasTestDb,
  signInAs,
  unwrapFixture,
  withScopedTenant,
  type TenantFixture,
} from './_helpers'

describe.skipIf(!hasTestDb)('REQ-CORR-08 — Cancelar ingreso confirmado', () => {
  const serviceRole = createServiceRoleTestClient()

  async function createClientWithPermisos(
    fixture: TenantFixture,
    nombreRol: string,
    permisos: Record<string, string[]>,
  ) {
    const rol = unwrapFixture(
      'rol insert',
      await fixture.serviceRole
        .from('rol')
        .insert({ id_tenant: fixture.tenantId, nombre: withScopedTenant(nombreRol), permisos })
        .select('id_rol')
        .single(),
    )

    const email = `${withScopedTenant(nombreRol)}@example.com`
    const password = 'Fixture-Password-1!'
    const { data: authUser, error: authErr } = await fixture.serviceRole.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    })
    if (authErr || !authUser?.user) throw new Error(`createClientWithPermisos auth failed: ${authErr?.message}`)

    unwrapFixture(
      'usuario insert',
      await fixture.serviceRole
        .from('usuario')
        .insert({
          id_usuario: authUser.user.id,
          id_tenant: fixture.tenantId,
          email,
          nombre_completo: `Usuario ${nombreRol}`,
          id_rol: rol.id_rol,
          estado_usuario: 'activo',
        })
        .select('id_usuario')
        .single(),
    )

    return signInAs({ email, password })
  }

  async function setupIngreso(prefix: string, opts: { confirmar?: boolean; esNuevo?: boolean; cantidad?: number } = {}) {
    const fixture = await createTenantWithUser(withScopedTenant(prefix))
    const authAdmin = await signInAs(fixture)

    const categoria = unwrapFixture(
      'categoria insert',
      await serviceRole
        .from('categoria')
        .insert({ id_tenant: fixture.tenantId, nombre: 'Indumentaria', talles: ['S', 'M', 'L'] })
        .select('id_categoria')
        .single(),
    )

    const proveedor = unwrapFixture(
      'proveedor insert',
      await serviceRole
        .from('proveedor')
        .insert({ id_tenant: fixture.tenantId, nombre: 'Proveedor Test', tipo: 'mayorista' })
        .select('id_proveedor')
        .single(),
    )

    const prod = unwrapFixture(
      'producto insert',
      await serviceRole
        .from('producto')
        .insert({
          id_tenant: fixture.tenantId,
          id_categoria: categoria.id_categoria,
          nombre: 'Producto Cancelar',
          sku: `SKU-CANC-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          es_nuevo: opts.esNuevo ?? false,
        })
        .select('id_producto')
        .single(),
    )

    const ing = unwrapFixture(
      'ingreso insert',
      await serviceRole
        .from('ingreso_mercaderia')
        .insert({
          id_tenant: fixture.tenantId,
          id_proveedor: proveedor.id_proveedor,
          tipo_ingreso: 'compra',
          confirmado: false,
        })
        .select('id_ingreso')
        .single(),
    )

    const det = unwrapFixture(
      'detalle insert',
      await serviceRole
        .from('ingreso_mercaderia_detalle')
        .insert({
          id_tenant: fixture.tenantId,
          id_ingreso: ing.id_ingreso,
          id_producto: prod.id_producto,
          cantidad: opts.cantidad ?? 10,
          talle: 'M',
        })
        .select('id_detalle')
        .single(),
    )

    unwrapFixture(
      'ingreso_detalle_costo insert',
      await serviceRole
        .from('ingreso_detalle_costo')
        .insert({
          id_detalle: det.id_detalle,
          id_tenant: fixture.tenantId,
          costo_unitario: 1000,
        })
        .select('id_detalle')
        .single(),
    )

    if (opts.confirmar !== false) {
      const { error: errConf } = await authAdmin.rpc('sp_confirmar_ingreso', {
        p_id_ingreso: ing.id_ingreso,
      })
      expect(errConf).toBeNull()
    }

    return {
      ...fixture,
      authAdmin,
      idCategoria: categoria.id_categoria as string,
      idProveedor: proveedor.id_proveedor as string,
      idProducto: prod.id_producto as string,
      idIngreso: ing.id_ingreso as string,
      idDetalle: det.id_detalle as string,
    }
  }

  it('Feliz: ingreso confirmado de 10 unidades sin mover → desaparecen cabecera, líneas y unidades; auditoría cancelar', async () => {
    const t = await setupIngreso('canc-feliz', { cantidad: 10 })

    const res = await t.authAdmin.rpc('sp_cancelar_ingreso', {
      p_id_ingreso: t.idIngreso,
      p_motivo: 'cargado por error',
    })
    expect(res.error).toBeNull()
    expect(res.data).toMatchObject({ modo: 'confirmado', items_baja: 10 })

    const { data: ing } = await serviceRole
      .from('ingreso_mercaderia')
      .select('id_ingreso')
      .eq('id_ingreso', t.idIngreso)
    expect(ing).toEqual([])

    const { data: det } = await serviceRole
      .from('ingreso_mercaderia_detalle')
      .select('id_detalle')
      .eq('id_ingreso', t.idIngreso)
    expect(det).toEqual([])

    const { data: items } = await serviceRole
      .from('item_producto')
      .select('id_item')
      .eq('id_ingreso', t.idIngreso)
    expect(items).toEqual([])

    const { data: aud } = await serviceRole
      .from('auditoria')
      .select('accion')
      .eq('entidad', 'ingreso_mercaderia')
      .eq('entidad_id', t.idIngreso)
      .eq('accion', 'cancelar')
    expect(aud).toHaveLength(1)
  })

  it('Feliz con corrección: ingreso confirmado con costo corregido → se cancela y auditoría de corrección queda', async () => {
    const t = await setupIngreso('canc-corr', { cantidad: 4 })

    const resCorr = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
      p_id_ingreso: t.idIngreso,
      p_id_producto: t.idProducto,
      p_costo: 800,
      p_motivo: 'correccion previa',
    })
    expect(resCorr.error).toBeNull()

    const res = await t.authAdmin.rpc('sp_cancelar_ingreso', {
      p_id_ingreso: t.idIngreso,
    })
    expect(res.error).toBeNull()
    expect(res.data).toMatchObject({ modo: 'confirmado', items_baja: 4 })

    const { data: corrs } = await serviceRole
      .from('ingreso_detalle_costo_correccion')
      .select('id_correccion')
      .eq('id_detalle', t.idDetalle)
    expect(corrs).toEqual([])

    const { data: audCorr } = await serviceRole
      .from('auditoria')
      .select('accion')
      .eq('entidad', 'ingreso_detalle_costo_correccion')
      .eq('id_tenant', t.tenantId)
    expect(audCorr).toHaveLength(1)
  })

  it('Feliz producto nuevo: producto creado en ese ingreso (es_nuevo) se borra; uno preexistente se conserva', async () => {
    const tNuevo = await setupIngreso('canc-prod-nuevo', { esNuevo: true, cantidad: 2 })
    const res1 = await tNuevo.authAdmin.rpc('sp_cancelar_ingreso', { p_id_ingreso: tNuevo.idIngreso })
    expect(res1.error).toBeNull()
    expect(res1.data).toMatchObject({ productos_eliminados: 1 })

    const { data: pNuevo } = await serviceRole
      .from('producto')
      .select('id_producto')
      .eq('id_producto', tNuevo.idProducto)
    expect(pNuevo).toEqual([])

    const tExistente = await setupIngreso('canc-prod-exist', { esNuevo: false, cantidad: 2 })
    const res2 = await tExistente.authAdmin.rpc('sp_cancelar_ingreso', { p_id_ingreso: tExistente.idIngreso })
    expect(res2.error).toBeNull()
    expect(res2.data).toMatchObject({ productos_eliminados: 0 })

    const { data: pExist } = await serviceRole
      .from('producto')
      .select('id_producto')
      .eq('id_producto', tExistente.idProducto)
    expect(pExist).toHaveLength(1)
  })

  it('N1: alguna unidad no está disponible → ingreso-con-items-movidos, sin cambios', async () => {
    const t = await setupIngreso('canc-n1', { cantidad: 3 })

    const { data: items } = await serviceRole
      .from('item_producto')
      .select('id_item')
      .eq('id_ingreso', t.idIngreso)
      .limit(1)
    await serviceRole
      .from('item_producto')
      .update({ estado_item: 'reservado' })
      .eq('id_item', items![0].id_item)

    const res = await t.authAdmin.rpc('sp_cancelar_ingreso', { p_id_ingreso: t.idIngreso })
    expect(res.error?.message).toContain('ingreso-con-items-movidos')

    const { data: ing } = await serviceRole
      .from('ingreso_mercaderia')
      .select('id_ingreso')
      .eq('id_ingreso', t.idIngreso)
    expect(ing).toHaveLength(1)
  })

  it('N2: unidad vendida que volvió a disponible (venta anulada, FK viva) → ingreso-con-items-movidos, sin cambios', async () => {
    const t = await setupIngreso('canc-n2', { cantidad: 2 })

    const cuenta = unwrapFixture(
      'cuenta_destino insert',
      await serviceRole
        .from('cuenta_destino')
        .insert({
          id_tenant: t.tenantId,
          nombre: 'Caja',
          tipo: 'efectivo',
          activo: true,
          es_predeterminada: true,
        })
        .select('id_cuenta_destino')
        .single(),
    )

    await t.authAdmin.rpc('sp_create_regla_precio', {
      p_nombre: 'Margen',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 1.0,
      p_alcance: 'global',
    })
    await t.authAdmin.rpc('sp_recalcular_precio_venta', { p_id_producto: t.idProducto })

    const { data: items } = await serviceRole
      .from('item_producto')
      .select('id_item')
      .eq('id_ingreso', t.idIngreso)
      .limit(1)

    const { data: idVenta, error: errV } = await t.authAdmin.rpc('sp_registrar_venta', {
      p_lineas: [{ id_item: items![0].id_item, descuentos: [] }],
      p_forma_pago: 'efectivo',
      p_pagos: [{ medio: 'efectivo', id_cuenta_destino: cuenta.id_cuenta_destino, monto: 2000 }],
    })
    expect(errV).toBeNull()

    const { error: errAnul } = await t.authAdmin.rpc('sp_anular_venta', {
      p_id_venta: idVenta,
      p_motivo: 'test n2',
    })
    expect(errAnul).toBeNull()

    const res = await t.authAdmin.rpc('sp_cancelar_ingreso', { p_id_ingreso: t.idIngreso })
    expect(res.error?.message).toContain('ingreso-con-items-movidos')

    const { data: itemsDespues } = await serviceRole
      .from('item_producto')
      .select('id_item')
      .eq('id_ingreso', t.idIngreso)
    expect(itemsDespues).toHaveLength(2)
  })

  it('N3: sin eliminar ni crear → no-permission; rol con solo ver + eliminar → cancela un confirmado', async () => {
    const t = await setupIngreso('canc-n3', { cantidad: 2 })

    const sinPermiso = await createClientWithPermisos(t, 'sin-elim', {
      inventario: ['ver', 'ver_ingresos'],
    })
    const rFail = await sinPermiso.rpc('sp_cancelar_ingreso', { p_id_ingreso: t.idIngreso })
    expect(rFail.error?.message).toContain('no-permission')

    const soloEliminar = await createClientWithPermisos(t, 'solo-elim', {
      inventario: ['ver', 'eliminar'],
    })
    const rOk = await soloEliminar.rpc('sp_cancelar_ingreso', { p_id_ingreso: t.idIngreso })
    expect(rOk.error).toBeNull()
    expect(rOk.data).toMatchObject({ modo: 'confirmado', items_baja: 2 })
  })

  it('N4: ingreso de otro tenant → ingreso-not-found', async () => {
    const tA = await setupIngreso('canc-n4-a', { cantidad: 2 })
    const tB = await setupIngreso('canc-n4-b', { cantidad: 2 })

    const res = await tB.authAdmin.rpc('sp_cancelar_ingreso', { p_id_ingreso: tA.idIngreso })
    expect(res.error?.message).toContain('ingreso-not-found')
  })

  it('N5: borrar directo una línea de un ingreso confirmado → sigue rechazado con ingreso-confirmado', async () => {
    const t = await setupIngreso('canc-n5', { cantidad: 2 })

    const { error } = await serviceRole
      .from('ingreso_mercaderia_detalle')
      .delete()
      .eq('id_detalle', t.idDetalle)
    expect(error?.message).toContain('ingreso-confirmado')
  })

  it('N6: cancelar un borrador → sigue funcionando igual', async () => {
    const t = await setupIngreso('canc-n6', { confirmar: false, cantidad: 2 })

    const res = await t.authAdmin.rpc('sp_cancelar_ingreso', { p_id_ingreso: t.idIngreso })
    expect(res.error).toBeNull()
    expect(res.data).toMatchObject({ modo: 'borrador', items_baja: 0 })
  })
})
