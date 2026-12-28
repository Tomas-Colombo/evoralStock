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

describe.skipIf(!hasTestDb)('precios-regla-unica — Slice 6 (REQ-PRE-06, Control de precios)', () => {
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

  async function crearProductoConCosto(
    tenantId: string,
    idCategoria: string | null,
    nombre: string,
    costo: number | null,
    precioVenta: number | null,
    opts?: { sku?: string; marcado?: boolean; resueltoAt?: string | null; reglaAplicada?: string | null },
  ) {
    const p = unwrapFixture(
      `prod ${nombre}`,
      await sr
        .from('producto')
        .insert({
          id_tenant: tenantId,
          id_categoria: idCategoria,
          nombre,
          sku: opts?.sku ?? null,
          precio_venta: precioVenta,
          precio_venta_desactualizado: opts?.marcado ?? false,
          precio_venta_resuelto_at: opts?.resueltoAt ?? null,
          id_regla_margen_aplicada: opts?.reglaAplicada ?? null,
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

  it('G6 (golden.md): regla con fecha (9/1 nada, 10/1 empezó, 10/1 aplicado, 21/1 venció)', async () => {
    const f = await createTenantWithUser('pru-s6-g6')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const cat = unwrapFixture(
      'cat g6',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat G6' }).select('id_categoria').single(),
    )

    const idRegla100 = unwrapFixture(
      'regla 100',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Cat 100%',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 1,
        p_alcance: 'categoria',
        p_id_categoria: cat.id_categoria,
      }),
    ) as string

    const ahora = Date.now()
    const hace5Dias = new Date(ahora - 5 * 86400_000).toISOString()
    const idProd = await crearProductoConCosto(f.tenantId, cat.id_categoria, 'Prod G6', 10000, 20000, {
      resueltoAt: hace5Dias,
      reglaAplicada: idRegla100,
    })

    // 9/1: regla 200% empieza mañana
    const manana = new Date(ahora + 86400_000).toISOString()
    const en11Dias = new Date(ahora + 11 * 86400_000).toISOString()
    const idRegla200 = unwrapFixture(
      'regla 200',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Cat 200% Temp',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 2,
        p_alcance: 'categoria',
        p_id_categoria: cat.id_categoria,
        p_fecha_inicio: manana,
        p_fecha_hasta: en11Dias,
      }),
    ) as string

    const { data: c9, error: e9 } = await admin.rpc('rf_control_precios', { p_filtro: 'pendientes' })
    expect(e9).toBeNull()
    expect(c9).toHaveLength(0)

    // 10/1: regla 200% ya empezó (hace 1 hora), resuelto_at fue hace 5 días
    const hace1Hora = new Date(ahora - 3600_000).toISOString()
    await sr
      .from('regla_precio')
      .update({ fecha_inicio: hace1Hora })
      .eq('id_regla', idRegla200)

    const { data: c10, error: e10 } = await admin.rpc('rf_control_precios', { p_filtro: 'pendientes' })
    expect(e10).toBeNull()
    expect(c10).toHaveLength(1)
    expect(c10[0]).toMatchObject({
      id_producto: idProd,
      motivo: 'regla-empezo',
      tipo: 'pendiente',
      id_regla_margen_resuelta: idRegla200,
    })
    expect(Number(c10[0].precio_proyectado)).toBe(30000)

    // 10/1 aplicado: resumen + sp_aplicar_precios_filtrados
    const { data: res10, error: res10Err } = await admin
      .rpc('rf_resumen_aplicar_precios_filtrados', { p_filtro: 'pendientes' })
      .single<{ total_pendientes: number; suben: number; huella: string }>()
    expect(res10Err).toBeNull()
    expect(res10!.total_pendientes).toBe(1)
    expect(res10!.suben).toBe(1)

    const { data: apl10, error: apl10Err } = await admin.rpc('sp_aplicar_precios_filtrados', {
      p_filtro: 'pendientes',
      p_huella: res10!.huella,
    })
    expect(apl10Err).toBeNull()
    expect(apl10).toBe(1)

    const { data: p10 } = await sr
      .from('producto')
      .select('precio_venta, id_regla_margen_aplicada')
      .eq('id_producto', idProd)
      .single()
    expect(Number(p10?.precio_venta)).toBe(30000)
    expect(p10?.id_regla_margen_aplicada).toBe(idRegla200)

    const { data: c10Post } = await admin.rpc('rf_control_precios', { p_filtro: 'pendientes' })
    expect(c10Post).toHaveLength(0)

    // 21/1: regla 200% venció ayer
    const hace12Dias = new Date(ahora - 12 * 86400_000).toISOString()
    const ayer = new Date(ahora - 86400_000).toISOString()
    await sr
      .from('regla_precio')
      .update({ fecha_inicio: hace12Dias, fecha_hasta: ayer })
      .eq('id_regla', idRegla200)

    const { data: c21, error: e21 } = await admin.rpc('rf_control_precios', { p_filtro: 'pendientes' })
    expect(e21).toBeNull()
    expect(c21).toHaveLength(1)
    expect(c21[0]).toMatchObject({
      id_producto: idProd,
      motivo: 'regla-vencio',
      tipo: 'pendiente',
      id_regla_margen_resuelta: idRegla100,
    })
    expect(Number(c21[0].precio_proyectado)).toBe(20000)
  })

  it('Motivos y avisos: un producto por cada motivo (N4, N7, N9) y prioridad del primero', async () => {
    const f = await createTenantWithUser('pru-s6-motivos')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const catConRegla = unwrapFixture(
      'cat regla',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Con Regla' }).select('id_categoria').single(),
    )
    const catSinRegla = unwrapFixture(
      'cat sin regla',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Sin Regla' }).select('id_categoria').single(),
    )

    const idReglaCat = unwrapFixture(
      'regla cat',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Cat 100%',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 1,
        p_alcance: 'categoria',
        p_id_categoria: catConRegla.id_categoria,
      }),
    ) as string

    const ahora = Date.now()
    const idReglaEmpezo = unwrapFixture(
      'regla empezo',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Prod Empezo',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 2,
        p_alcance: 'categoria',
        p_id_categoria: catConRegla.id_categoria,
        p_fecha_inicio: new Date(ahora - 3600_000).toISOString(),
      }),
    ) as string

    // 1. sin-precio (nulo y cero)
    const idSinPrecioNull = await crearProductoConCosto(f.tenantId, catSinRegla.id_categoria, 'A1 SinPrecioNull', 10000, null)
    const idSinPrecioCero = await crearProductoConCosto(f.tenantId, catConRegla.id_categoria, 'A2 SinPrecioCero', 10000, 0)

    // 2. regla-vencio (N7: venció hace 1 minuto)
    const idReglaVencida = unwrapFixture(
      'regla vencida',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Vencida',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 3,
        p_alcance: 'categoria',
        p_id_categoria: catSinRegla.id_categoria,
        p_fecha_hasta: new Date(ahora - 60_000).toISOString(),
      }),
    ) as string
    // Para que difiera, le ponemos una regla global vigente o categoria distinta: usamos catConRegla
    const idVencio = await crearProductoConCosto(f.tenantId, catConRegla.id_categoria, 'A3 Vencio', 10000, 40000, {
      resueltoAt: new Date(ahora - 120_000).toISOString(),
      reglaAplicada: idReglaVencida,
    })

    // 3. regla-empezo
    const idEmpezo = await crearProductoConCosto(f.tenantId, catConRegla.id_categoria, 'A4 Empezo', 10000, 20000, {
      resueltoAt: new Date(ahora - 86400_000).toISOString(),
      reglaAplicada: idReglaCat,
    })

    // 4. cambio (N4: marcado pero precio ya es el proyectado 30.000)
    const idMarcadoIgual = await crearProductoConCosto(f.tenantId, catConRegla.id_categoria, 'A5 MarcadoIgual', 10000, 30000, {
      marcado: true,
      resueltoAt: new Date(ahora).toISOString(),
      reglaAplicada: idReglaEmpezo,
    })

    // 5. bajo-costo (aviso: sin regla o precio fijo menor al costo, sin pendiente)
    const idBajoCosto = await crearProductoConCosto(f.tenantId, catSinRegla.id_categoria, 'A6 BajoCosto', 10000, 8000)
    await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Fijo 8000',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'precio_fijo',
      p_valor: 8000,
      p_alcance: 'producto',
      p_id_producto: idBajoCosto,
    })

    // 6. sin-regla (aviso)
    const idSinRegla = await crearProductoConCosto(f.tenantId, catSinRegla.id_categoria, 'A7 SinRegla', 10000, 15000)

    // 7. nada (al día)
    const idAlDia = await crearProductoConCosto(f.tenantId, catConRegla.id_categoria, 'A8 AlDia', 10000, 30000, {
      resueltoAt: new Date(ahora).toISOString(),
      reglaAplicada: idReglaEmpezo,
    })

    const { data: todos } = await admin.rpc('rf_control_precios', { p_filtro: 'todos', p_tamano: 50 })
    const porId = new Map((todos as Array<Record<string, unknown>>).map((r) => [r.id_producto as string, r]))

    expect(porId.get(idSinPrecioNull)).toMatchObject({ motivo: 'sin-precio', tipo: 'pendiente' })
    expect(porId.get(idSinPrecioCero)).toMatchObject({ motivo: 'sin-precio', tipo: 'pendiente' })
    expect(porId.get(idVencio)).toMatchObject({ motivo: 'regla-vencio', tipo: 'pendiente' })
    expect(porId.get(idEmpezo)).toMatchObject({ motivo: 'regla-empezo', tipo: 'pendiente' })
    expect(porId.get(idMarcadoIgual)).toMatchObject({ motivo: 'cambio', tipo: 'pendiente' })
    expect(porId.get(idBajoCosto)).toMatchObject({ motivo: 'bajo-costo', tipo: 'aviso' })
    expect(porId.get(idSinRegla)).toMatchObject({ motivo: 'sin-regla', tipo: 'aviso' })
    expect(porId.get(idAlDia)).toMatchObject({ motivo: null, tipo: 'nada' })

    // N9: resumen no suma avisos a desactualizados
    const { data: resumen } = await admin
      .rpc('sp_precios_resumen')
      .single<{ desactualizados: number; sin_precio: number }>()
    expect(resumen!.desactualizados).toBe(5)
    expect(resumen!.sin_precio).toBe(2)

    // N4: aplicar limpia la marca del producto marcado cuyo precio ya es proyectado
    const { data: resAplicar } = await admin
      .rpc('rf_resumen_aplicar_precios_filtrados', { p_filtro: 'cambio' })
      .single<{ total_pendientes: number; huella: string }>()
    expect(resAplicar!.total_pendientes).toBe(1)
    await admin.rpc('sp_aplicar_precios_filtrados', { p_filtro: 'cambio', p_huella: resAplicar!.huella })

    const { data: postN4 } = await sr
      .from('producto')
      .select('precio_venta, precio_venta_desactualizado')
      .eq('id_producto', idMarcadoIgual)
      .single()
    expect(Number(postN4?.precio_venta)).toBe(30000)
    expect(postN4?.precio_venta_desactualizado).toBe(false)
  })

  it('N1 y N2: 1.200 productos (incluyendo sin precio), búsqueda, paginación y Aplicar a todos sin tope', async () => {
    const f = await createTenantWithUser('pru-s6-1200')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const cat = unwrapFixture(
      'cat 1200',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat Masiva' }).select('id_categoria').single(),
    )

    await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Regla 100%',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 1,
      p_alcance: 'categoria',
      p_id_categoria: cat.id_categoria,
    })

    // Insertar 1.200 productos en tandas (1190 con precio viejo, 10 sin precio, último alfabético zzz-ultimo)
    const batchProds = Array.from({ length: 1200 }, (_, i) => {
      const idx = String(i + 1).padStart(4, '0')
      const esUltimo = i === 1199
      return {
        id_tenant: f.tenantId,
        id_categoria: cat.id_categoria,
        nombre: esUltimo ? 'zzz-ultimo-1200' : `Prod ${idx}`,
        sku: `SKU-${idx}`,
        precio_venta: i < 10 ? (i < 5 ? null : 0) : 15000,
        activo: true,
      }
    })

    const { data: insertedProds, error: insErr } = await sr
      .from('producto')
      .insert(batchProds)
      .select('id_producto')
    if (insErr) throw new Error(insErr.message)

    const costos = (insertedProds ?? []).map((p) => ({
      id_tenant: f.tenantId,
      id_producto: p.id_producto,
      costo: 10000,
    }))
    const { error: cosErr } = await sr.from('costo_producto').insert(costos)
    if (cosErr) throw new Error(cosErr.message)

    // N1: buscar zzz-ultimo-1200 y también verlo en página 24 (1200 / 50 = 24)
    const { data: busq } = await admin.rpc('rf_control_precios', {
      p_q: 'zzz-ultimo-1200',
      p_filtro: 'pendientes',
    })
    expect(busq).toHaveLength(1)
    expect(busq[0].nombre).toBe('zzz-ultimo-1200')

    const { data: pag24 } = await admin.rpc('rf_control_precios', {
      p_filtro: 'pendientes',
      p_pagina: 24,
      p_tamano: 50,
    })
    expect(pag24).toHaveLength(50)
    expect(Number(pag24[0].total_count)).toBe(1200)
    expect(pag24[49].nombre).toBe('zzz-ultimo-1200')

    // N2: resumen y aplicar a todos los 1.200
    const { data: res1200, error: resErr } = await admin
      .rpc('rf_resumen_aplicar_precios_filtrados', { p_filtro: 'pendientes' })
      .single<{ total_pendientes: number; suben: number; primer_precio: number; huella: string }>()
    expect(resErr).toBeNull()
    expect(res1200!.total_pendientes).toBe(1200)
    expect(res1200!.suben).toBe(1190)
    expect(res1200!.primer_precio).toBe(10)

    const { data: apl1200, error: aplErr } = await admin.rpc('sp_aplicar_precios_filtrados', {
      p_filtro: 'pendientes',
      p_huella: res1200!.huella,
    })
    expect(aplErr).toBeNull()
    expect(apl1200).toBe(1200)

    const { data: postResumen } = await admin
      .rpc('sp_precios_resumen')
      .single<{ desactualizados: number }>()
    expect(postResumen!.desactualizados).toBe(0)
  }, 60000)

  it('N3, N5, N6: sin ver_costos/ver_margenes, filtro inválido, revendedora y otro tenant', async () => {
    const f = await createTenantWithUser('pru-s6-perm')
    const otro = await createTenantWithUser('pru-s6-otro')
    tenantsToClean.push(f.tenantId, otro.tenantId)
    const admin = await signInAs(f)

    const cat = unwrapFixture(
      'cat perm',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat Perm' }).select('id_categoria').single(),
    )

    await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Regla 100%',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 1,
      p_alcance: 'categoria',
      p_id_categoria: cat.id_categoria,
    })

    const idSinPrecio = await crearProductoConCosto(f.tenantId, cat.id_categoria, 'P1 SinPrecio', 10000, null)
    const idMarcado = await crearProductoConCosto(f.tenantId, cat.id_categoria, 'P2 Marcado', 10000, 15000, { marcado: true })
    await crearProductoConCosto(f.tenantId, cat.id_categoria, 'P3 DifiereSinMarca', 10000, 15000)

    const soloVer = await crearUsuarioConPermisos(f, 'solo-ver-precios', {
      precios: ['ver'],
    })

    // N3: solo ve sin-precio y marcados, sin costo, proyectado ni nombre de regla
    const { data: filasSinPerm } = await soloVer.rpc('rf_control_precios', { p_filtro: 'pendientes' })
    expect(filasSinPerm).toHaveLength(2)
    for (const r of filasSinPerm as Array<Record<string, unknown>>) {
      expect([idSinPrecio, idMarcado]).toContain(r.id_producto)
      expect(r.costo_vigente).toBeNull()
      expect(r.precio_proyectado).toBeNull()
      expect(r.regla_margen_nombre).toBeNull()
      expect(r.id_regla_margen_resuelta).toBeNull()
    }

    // N3: con ver_costos sin ver_margenes, y con ver_margenes sin ver_costos
    const conCostosSinMargen = await crearUsuarioConPermisos(f, 'costos-sin-margen', {
      precios: ['ver'],
      inventario: ['ver', 'ver_costos'],
    })
    const conMargenSinCostos = await crearUsuarioConPermisos(f, 'margen-sin-costos', {
      precios: ['ver', 'ver_margenes'],
    })
    for (const cliente of [conCostosSinMargen, conMargenSinCostos]) {
      const { data: filasParciales } = await cliente.rpc('rf_control_precios', { p_filtro: 'pendientes' })
      expect(filasParciales).toHaveLength(2)
      for (const r of filasParciales as Array<Record<string, unknown>>) {
        expect([idSinPrecio, idMarcado]).toContain(r.id_producto)
        expect(r.costo_vigente).toBeNull()
        expect(r.precio_proyectado).toBeNull()
        expect(r.regla_margen_nombre).toBeNull()
        expect(r.id_regla_margen_resuelta).toBeNull()
      }
    }

    // N5: filtro inválido cae en pendientes
    const { data: filasInvalido } = await soloVer.rpc('rf_control_precios', { p_filtro: 'cualquiera' })
    expect(filasInvalido).toHaveLength(2)

    // Sin precios.ver: 0 filas
    const sinVer = await crearUsuarioConPermisos(f, 'sin-ver-precios', {
      inventario: ['ver'],
    })
    const { data: filasSinVer } = await sinVer.rpc('rf_control_precios', { p_filtro: 'todos' })
    expect(filasSinVer).toHaveLength(0)

    // Sin permisos de aplicar: resumen/aplicar dan no-permission
    const { error: errRes } = await soloVer.rpc('rf_resumen_aplicar_precios_filtrados', { p_filtro: 'pendientes' })
    expect(errRes?.message).toContain('no-permission')
    const { error: errApl } = await soloVer.rpc('sp_aplicar_precios_filtrados', { p_filtro: 'pendientes', p_huella: 'x' })
    expect(errApl?.message).toContain('no-permission')

    // N6: otro tenant no ve nada
    const adminOtro = await signInAs(otro)
    const { data: filasOtro } = await adminOtro.rpc('rf_control_precios', { p_filtro: 'todos' })
    expect(filasOtro).toHaveLength(0)
  })

  it('N8: contador, filtro de Precios y Control dan la misma cantidad (incluyendo marca, vencida y cero)', async () => {
    const f = await createTenantWithUser('pru-s6-n8')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const cat = unwrapFixture(
      'cat n8',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat N8' }).select('id_categoria').single(),
    )
    const idReglaCat = unwrapFixture(
      'regla n8',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Cat 100%',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 1,
        p_alcance: 'categoria',
        p_id_categoria: cat.id_categoria,
      }),
    ) as string
    const idVencida = unwrapFixture(
      'regla vencida n8',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Vencida N8',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 2,
        p_alcance: 'categoria',
        p_id_categoria: cat.id_categoria,
        p_fecha_hasta: new Date(Date.now() - 60_000).toISOString(),
      }),
    ) as string

    await crearProductoConCosto(f.tenantId, cat.id_categoria, 'N8 Marcado', 10000, 20000, {
      marcado: true,
      reglaAplicada: idReglaCat,
    })
    await crearProductoConCosto(f.tenantId, cat.id_categoria, 'N8 Vencida', 10000, 30000, {
      reglaAplicada: idVencida,
    })
    await crearProductoConCosto(f.tenantId, cat.id_categoria, 'N8 Cero', 10000, 0)
    await crearProductoConCosto(f.tenantId, cat.id_categoria, 'N8 AlDia', 10000, 20000, {
      reglaAplicada: idReglaCat,
    })

    const { data: resumen } = await admin
      .rpc('sp_precios_resumen')
      .single<{ desactualizados: number }>()
    const { data: control } = await admin.rpc('rf_control_precios', { p_filtro: 'pendientes' })
    const { data: ganancia } = await admin.rpc('rf_ganancia_por_producto', { p_filtro: 'desactualizado' })

    expect(resumen!.desactualizados).toBe(3)
    expect(control).toHaveLength(3)
    expect(ganancia).toHaveLength(3)
    expect(Number(ganancia[0].total_count)).toBe(3)
  })

  it('N10: cambia regla entre resumen y confirmar (incluyendo producto sin precio) -> precios-cambiaron', async () => {
    const f = await createTenantWithUser('pru-s6-n10')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const cat = unwrapFixture(
      'cat n10',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat N10' }).select('id_categoria').single(),
    )
    await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Cat 100%',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 1,
      p_alcance: 'categoria',
      p_id_categoria: cat.id_categoria,
    })

    const idSinPrecio = await crearProductoConCosto(f.tenantId, cat.id_categoria, 'N10 SinPrecio', 10000, null)

    const { data: res1 } = await admin
      .rpc('rf_resumen_aplicar_precios_filtrados', { p_filtro: 'pendientes' })
      .single<{ primer_precio: number; huella: string }>()
    expect(res1!.primer_precio).toBe(1)

    // Cambia la regla para ese producto sin precio
    await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Prod 200%',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 2,
      p_alcance: 'producto',
      p_id_producto: idSinPrecio,
    })

    const { error: aplErr } = await admin.rpc('sp_aplicar_precios_filtrados', {
      p_filtro: 'pendientes',
      p_huella: res1!.huella,
    })
    expect(aplErr?.message).toContain('precios-cambiaron')

    const { data: prod } = await sr
      .from('producto')
      .select('precio_venta')
      .eq('id_producto', idSinPrecio)
      .single()
    expect(prod?.precio_venta).toBeNull()
  })

  it('N6 (revendedora real): 0 filas en rf_control_precios, ceros en sp_precios_resumen y no-permission al aplicar', async () => {
    const f = await createTenantWithUser('pru-s6-rev')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const { data: modRev } = await sr.from('modulo').select('id_modulo').eq('codigo', 'revendedoras').single()
    await sr.from('tenant_modulo').insert({
      id_tenant: f.tenantId,
      id_modulo: modRev!.id_modulo,
      habilitado: true,
    })

    const cat = unwrapFixture(
      'cat rev',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat Rev' }).select('id_categoria').single(),
    )
    await crearProductoConCosto(f.tenantId, cat.id_categoria, 'Prod Rev', 10000, null)

    const rolRev = unwrapFixture(
      'rol rev',
      await sr
        .from('rol')
        .insert({
          id_tenant: f.tenantId,
          nombre: 'Revendedora',
          permisos: { revendedoras: ['ver_propio', 'vender'] },
        })
        .select('id_rol')
        .single(),
    )
    const revId = unwrapFixture(
      'rev',
      await admin.rpc('sp_crear_revendedora', {
        p_nombre: 'Ana',
        p_apellido: 'Test',
        p_email: 'ana_s6@example.com',
      }),
    ) as string
    const revEmail = `${withScopedTenant('rev-s6')}@example.com`
    const revPass = 'Fixture-Password-1!'
    const { data: revAuth } = await sr.auth.admin.createUser({
      email: revEmail,
      password: revPass,
      email_confirm: true,
    })
    usersToClean.push(revAuth!.user!.id)
    await sr.rpc('sp_enlazar_revendedora_usuario', {
      p_id_revendedora: revId,
      p_id_usuario: revAuth!.user!.id,
      p_id_tenant: f.tenantId,
      p_email: revEmail,
      p_nombre: 'Ana Test',
      p_id_rol: rolRev.id_rol,
    })
    const revClient = await signInAs({ email: revEmail, password: revPass })

    const { data: ctrlRev, error: errCtrl } = await revClient.rpc('rf_control_precios', { p_filtro: 'todos' })
    expect(errCtrl).toBeNull()
    expect(ctrlRev).toHaveLength(0)

    const { data: resRev, error: errRes } = await revClient.rpc('sp_precios_resumen').single()
    expect(errRes).toBeNull()
    expect(resRev).toEqual({ productos_activos: 0, desactualizados: 0, sin_precio: 0, con_regla: 0 })

    const { error: errSum } = await revClient.rpc('rf_resumen_aplicar_precios_filtrados', { p_filtro: 'pendientes' })
    expect(errSum?.message).toContain('no-permission')

    const { error: errApl } = await revClient.rpc('sp_aplicar_precios_filtrados', {
      p_filtro: 'pendientes',
      p_huella: 'x',
    })
    expect(errApl?.message).toContain('no-permission')
  })

  it('Aplicar a todos con pendientes mezclados (sube, marcado sin regla con precio, sin costo) no da precios-cambiaron y conserva precios', async () => {
    const f = await createTenantWithUser('pru-s6-mezcla')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const catConRegla = unwrapFixture(
      'cat con regla',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Con Regla' }).select('id_categoria').single(),
    )
    const catSinRegla = unwrapFixture(
      'cat sin regla',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Sin Regla' }).select('id_categoria').single(),
    )
    await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Cat 100%',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 1,
      p_alcance: 'categoria',
      p_id_categoria: catConRegla.id_categoria,
    })

    const idSube = await crearProductoConCosto(f.tenantId, catConRegla.id_categoria, 'Sube', 10000, 15000)
    const idSinReglaMarcado = await crearProductoConCosto(f.tenantId, catSinRegla.id_categoria, 'SinReglaMarcado', 10000, 18000, {
      marcado: true,
    })
    const idSinCostoMarcado = await crearProductoConCosto(f.tenantId, catConRegla.id_categoria, 'SinCostoMarcado', null, 19000, {
      marcado: true,
    })

    const { data: res, error: resErr } = await admin
      .rpc('rf_resumen_aplicar_precios_filtrados', { p_filtro: 'pendientes' })
      .single<{
        total_pendientes: number
        suben: number
        bajan: number
        primer_precio: number
        sin_cambio_regla_o_costo: number
        huella: string
      }>()
    expect(resErr).toBeNull()
    expect(res).toMatchObject({
      total_pendientes: 3,
      suben: 1,
      bajan: 0,
      primer_precio: 0,
      sin_cambio_regla_o_costo: 2,
    })

    const { error: aplErr } = await admin.rpc('sp_aplicar_precios_filtrados', {
      p_filtro: 'pendientes',
      p_huella: res!.huella,
    })
    expect(aplErr).toBeNull()

    const { data: post } = await sr
      .from('producto')
      .select('id_producto, precio_venta, precio_venta_desactualizado')
      .in('id_producto', [idSube, idSinReglaMarcado, idSinCostoMarcado])
    const porId = new Map((post ?? []).map((p) => [p.id_producto as string, p]))

    expect(Number(porId.get(idSube)?.precio_venta)).toBe(20000)
    expect(porId.get(idSube)?.precio_venta_desactualizado).toBe(false)

    expect(Number(porId.get(idSinReglaMarcado)?.precio_venta)).toBe(18000)
    expect(porId.get(idSinReglaMarcado)?.precio_venta_desactualizado).toBe(false)

    expect(Number(porId.get(idSinCostoMarcado)?.precio_venta)).toBe(19000)
    expect(porId.get(idSinCostoMarcado)?.precio_venta_desactualizado).toBe(true)
  })
})
