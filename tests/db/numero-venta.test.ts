import { describe, expect, it, afterAll } from 'vitest'
import { createServiceRoleTestClient } from '@/lib/dal/supabase-test'
import { hoyISO } from '@/lib/utils/hoy'
import { hasTestDb, signInAsWithToken, unwrapFixture, withScopedTenant } from './_helpers'
import { PRECIO, ventaFixture, venderContado } from './_fixtures-ventas'

describe.skipIf(!hasTestDb)('Número corrido de venta (00189)', () => {
  const sr = createServiceRoleTestClient()
  const usersToClean: string[] = []

  afterAll(async () => {
    for (const u of usersToClean) {
      await sr.auth.admin.deleteUser(u)
    }
  })

  it('primera venta es 1, sigue corrido y dos tenants tienen cada uno su N° 1', async () => {
    const t1 = await ventaFixture('nv-t1', 2)
    const t2 = await ventaFixture('nv-t2', 1)

    const r1a = await venderContado(t1, { items: [t1.items[0]] })
    expect(r1a.error).toBeNull()
    const r1b = await venderContado(t1, { items: [t1.items[1]] })
    expect(r1b.error).toBeNull()
    const r2a = await venderContado(t2, { items: [t2.items[0]] })
    expect(r2a.error).toBeNull()

    const v1a = unwrapFixture(
      'v1a',
      await t1.authenticated.from('venta').select('numero').eq('id_venta', r1a.data as string).single(),
    )
    const v1b = unwrapFixture(
      'v1b',
      await t1.authenticated.from('venta').select('numero').eq('id_venta', r1b.data as string).single(),
    )
    const v2a = unwrapFixture(
      'v2a',
      await t2.authenticated.from('venta').select('numero').eq('id_venta', r2a.data as string).single(),
    )

    expect(v1a.numero).toBe(1)
    expect(v1b.numero).toBe(2)
    expect(v2a.numero).toBe(1)
  })

  it('5 ventas simultáneas del mismo tenant generan 5 números distintos sin huecos', async () => {
    const f = await ventaFixture('nv-conc', 5)

    const resultados = await Promise.all(
      f.items.map((idItem) => venderContado(f, { items: [idItem] })),
    )

    for (const r of resultados) {
      expect(r.error).toBeNull()
    }

    const ids = resultados.map((r) => r.data as string)
    const { data: ventas, error } = await f.authenticated
      .from('venta')
      .select('numero')
      .in('id_venta', ids)
      .order('numero', { ascending: true })

    expect(error).toBeNull()
    expect(ventas?.map((v) => v.numero)).toEqual([1, 2, 3, 4, 5])
  })

  it('una venta que falla no gasta número y una anulada conserva el suyo', async () => {
    const f = await ventaFixture('nv-fallo', 2)

    // Venta 1 OK -> numero 1
    const ok1 = await venderContado(f, { items: [f.items[0]] })
    expect(ok1.error).toBeNull()

    // Venta fallida por cuadre de pagos inválido -> rollback, no gasta el 2
    const fallida = await f.authenticated.rpc('sp_registrar_venta', {
      p_lineas: [{ id_item: f.items[1], descuentos: [] }],
      p_forma_pago: 'efectivo',
      p_id_cliente: f.idCliente,
      p_pagos: [{ medio: 'efectivo', id_cuenta_destino: f.idCuenta, monto: PRECIO - 1 }],
    })
    expect(fallida.error).not.toBeNull()

    // Anulamos la venta 1: conserva numero = 1
    const { error: errAnular } = await f.authenticated.rpc('sp_anular_venta', {
      p_id_venta: ok1.data as string,
      p_motivo: 'test',
    })
    expect(errAnular).toBeNull()

    const anulada = unwrapFixture(
      'venta anulada',
      await f.authenticated
        .from('venta')
        .select('numero, estado_venta')
        .eq('id_venta', ok1.data as string)
        .single(),
    )
    expect(anulada.estado_venta).toBe('anulada')
    expect(anulada.numero).toBe(1)

    // Siguiente venta válida toma el 2 (sin hueco por la fallida)
    const ok2 = await venderContado(f, { items: [f.items[1]] })
    expect(ok2.error).toBeNull()
    const v2 = unwrapFixture(
      'v2',
      await f.authenticated.from('venta').select('numero').eq('id_venta', ok2.data as string).single(),
    )
    expect(v2.numero).toBe(2)
  })

  it('un numero enviado a mano en INSERT se ignora y un UPDATE de numero se rechaza con venta-inmutable', async () => {
    const f = await ventaFixture('nv-inmut', 1)

    const manual = unwrapFixture(
      'insert manual con numero arbitrario',
      await sr
        .from('venta')
        .insert({
          id_tenant: f.tenantId,
          forma_pago: 'efectivo',
          canal: 'local',
          total: 0,
          estado_venta: 'registrada',
          numero: 999,
        })
        .select('id_venta, numero')
        .single(),
    )

    expect(manual.numero).toBe(1)

    const { error: errUpd } = await f.authenticated
      .from('venta')
      .update({ numero: 2 })
      .eq('id_venta', manual.id_venta)

    expect(errUpd).not.toBeNull()
    expect(errUpd?.message).toMatch(/^venta-inmutable/)
  })

  it('una venta de revendedor desde el portal toma el siguiente de la misma serie', async () => {
    const f = await ventaFixture('nv-rev', 2)

    // Habilitar módulo revendedoras
    const modRev = unwrapFixture(
      'modulo revendedoras',
      await sr.from('modulo').select('id_modulo').eq('codigo', 'revendedoras').single(),
    )
    const { error: errMod } = await sr.from('tenant_modulo').upsert({
      id_tenant: f.tenantId,
      id_modulo: modRev.id_modulo,
      habilitado: true,
    })
    expect(errMod).toBeNull()

    // Venta local primero -> numero 1
    const vLocal = await venderContado(f, { items: [f.items[0]] })
    expect(vLocal.error).toBeNull()

    // Crear revendedora + usuario + consignación confirmada con items[1]
    const idRev = unwrapFixture(
      'sp_crear_revendedora',
      await f.authenticated.rpc('sp_crear_revendedora', {
        p_nombre: 'Ana',
        p_apellido: 'Perez',
        p_email: `${withScopedTenant('nv-rev')}@test.com`,
      }),
    ) as string

    // Habilitar el módulo ya creó este rol; la base exige ese nombre exacto para enlazar.
    const rolRev = unwrapFixture(
      'rol revendedora',
      await sr
        .from('rol')
        .select('id_rol')
        .eq('id_tenant', f.tenantId)
        .eq('nombre', 'Revendedora')
        .single(),
    )

    const email = `${withScopedTenant('nv-rev-auth')}@test.com`
    const { data: user, error: errUser } = await sr.auth.admin.createUser({
      email,
      password: 'Password123!',
      email_confirm: true,
    })
    expect(errUser).toBeNull()
    usersToClean.push(user.user!.id)

    const { error: errEnlazar } = await sr.rpc('sp_enlazar_revendedora_usuario', {
      p_id_revendedora: idRev,
      p_id_usuario: user.user!.id,
      p_id_tenant: f.tenantId,
      p_email: email,
      p_nombre: 'Ana',
      p_id_rol: rolRev.id_rol,
    })
    expect(errEnlazar).toBeNull()

    const idCons = unwrapFixture(
      'consignacion revendedora',
      await f.authenticated.rpc('sp_crear_consignacion_revendedora_con_items', {
        p_id_revendedora: idRev,
        p_items: [f.items[1]],
        p_periodo_desde: hoyISO(),
      }),
    )
    const { error: errConf } = await f.authenticated.rpc('sp_confirmar_consignacion_revendedora', {
      p_id_consignacion_revendedora: idCons,
    })
    expect(errConf).toBeNull()

    const { client: revAuth } = await signInAsWithToken({ email, password: 'Password123!' })
    const vRev = await revAuth.rpc('sp_registrar_venta_revendedora', {
      p_items: [f.items[1]],
    })
    expect(vRev.error).toBeNull()

    const { data: ventas, error: errVentas } = await f.authenticated
      .from('venta')
      .select('id_venta, numero, canal')
      .in('id_venta', [vLocal.data as string, vRev.data as string])
      .order('numero', { ascending: true })

    expect(errVentas).toBeNull()
    expect(ventas).toEqual([
      { id_venta: vLocal.data, numero: 1, canal: 'local' },
      { id_venta: vRev.data, numero: 2, canal: 'revendedora' },
    ])
  })
})
