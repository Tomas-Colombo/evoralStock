import { afterAll, describe, expect, it } from 'vitest'
import { createServiceRoleTestClient } from '@/lib/dal/supabase-test'
import { conflictosDeReglaMargen } from '@/lib/precios/dominio/conflictosRegla'
import { precioConRegla } from '@/lib/precios/dominio/vistaPreviaRegla'
import {
  createTenantWithUser,
  hasTestDb,
  runPsql,
  signInAs,
  unwrapFixture,
  withScopedTenant,
  type TenantFixture,
} from './_helpers'

describe.skipIf(!hasTestDb)('precios-regla-unica — Slice 1 (REQ-PRE-01, N1–N8)', () => {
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

  it('G0: fn_calcular_precio_con_margen redondea a 2 decimales y sp_recalcular_precio_venta devuelve/audita redondeado', async () => {
    const f = await createTenantWithUser('pru-g0')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const { data: f1 } = await admin.rpc('fn_calcular_precio_con_margen', {
      p_costo: 10000,
      p_tipo_valor: 'porcentaje',
      p_valor: 2,
    })
    expect(Number(f1)).toBe(30000)

    const { data: f2 } = await admin.rpc('fn_calcular_precio_con_margen', {
      p_costo: 1234.5,
      p_tipo_valor: 'porcentaje',
      p_valor: 0.35,
    })
    expect(Number(f2)).toBe(1666.58)

    const { data: f3 } = await admin.rpc('fn_calcular_precio_con_margen', {
      p_costo: 10000,
      p_tipo_valor: 'monto_fijo',
      p_valor: 5000,
    })
    expect(Number(f3)).toBe(15000)

    const cat = unwrapFixture(
      'cat g0',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'G0' }).select('id_categoria').single(),
    )
    const idProd = await crearProductoConCosto(f.tenantId, cat.id_categoria, 'g0-redondeo', 1234.5, 1000)
    await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Margen 35%',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 0.35,
      p_alcance: 'producto',
      p_id_producto: idProd,
    })

    const { data: recalc, error: recalcErr } = await admin.rpc('sp_recalcular_precio_venta', {
      p_id_producto: idProd,
    })
    expect(recalcErr).toBeNull()
    expect(Number(recalc)).toBe(1666.58)

    const { data: aud } = await sr
      .from('auditoria')
      .select('cambios')
      .eq('id_tenant', f.tenantId)
      .eq('entidad_id', idProd)
      .eq('accion', 'recalcular_precio')
      .single()
    expect(Number((aud?.cambios as { precio_nuevo: number }).precio_nuevo)).toBe(1666.58)
  })

  it('N1: listas cerradas de llamadores en pg_proc sin contar comentarios', () => {
    const queryLlamadores = (fnName: string) =>
      `SELECT coalesce(string_agg(n.nspname || '.' || p.proname, ',' ORDER BY n.nspname, p.proname), '') FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ('public', 'interno') AND p.proname <> '${fnName}' AND regexp_replace(regexp_replace(p.prosrc, '/[*][^*]*[*]+([^/*][^*]*[*]+)*/', '', 'g'), '--[^' || chr(10) || ']*', '', 'g') ~ ('(^|[^a-z0-9_])' || '${fnName}' || '([^a-z0-9_]|$)')`

    expect(runPsql(queryLlamadores('fn_calcular_precio_con_margen'))).toBe(
      'interno.fn_precios_proyectados,public.fn_sellar_precio_inicial',
    )
    expect(runPsql(queryLlamadores('resolver_regla_margen'))).toBe(
      'public.fn_sellar_precio_inicial,public.sp_marcar_precio_desactualizado_by_regla',
    )
    expect(runPsql(queryLlamadores('fn_resolver_reglas_margen'))).toBe(
      'interno.fn_precios_proyectados,public.resolver_regla_margen',
    )

    const conExtra = runPsql(
      `BEGIN; CREATE FUNCTION public.tmp_n1_probe() RETURNS numeric LANGUAGE sql AS 'SELECT fn_calcular_precio_con_margen(1, ''porcentaje'', 1)'; ${queryLlamadores('fn_calcular_precio_con_margen')}; ROLLBACK;`,
    )
    expect(conExtra).toContain('public.tmp_n1_probe')
    expect(conExtra).not.toBe('interno.fn_precios_proyectados,public.fn_sellar_precio_inicial')
  })

  it('N3: paridad descuento (precioConRegla vs snapshot) y orden de reglas (producto > categoria > proveedor > global)', async () => {
    const f = await createTenantWithUser('pru-n3')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const cat = unwrapFixture(
      'cat n3',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'N3' }).select('id_categoria').single(),
    )
    const prov = unwrapFixture(
      'prov n3',
      await sr
        .from('proveedor')
        .insert({ id_tenant: f.tenantId, nombre: 'Prov N3' })
        .select('id_proveedor')
        .single(),
    )
    const ing = unwrapFixture(
      'ing n3',
      await sr
        .from('ingreso_mercaderia')
        .insert({
          id_tenant: f.tenantId,
          id_proveedor: prov.id_proveedor,
          tipo_ingreso: 'compra',
        })
        .select('id_ingreso')
        .single(),
    )
    const idProd = await crearProductoConCosto(f.tenantId, cat.id_categoria, 'n3-prod', 10000, 1234.5)
    const idProdSinCat = await crearProductoConCosto(f.tenantId, cat.id_categoria, 'n3-prod-2', 10000, 1234.5)

    const { error: impErr } = await admin.rpc('sp_importar_remito', {
      p_id_ingreso: ing.id_ingreso,
      p_moneda: 'ARS',
      p_lineas: [
        {
          esNuevo: false,
          idProducto: idProd,
          nombre: 'N3 Prod 1',
          costoUnitario: 10000,
          partes: [{ talle: null, cantidad: 1 }],
        },
        {
          esNuevo: false,
          idProducto: idProdSinCat,
          nombre: 'N3 Prod 2',
          costoUnitario: 10000,
          partes: [{ talle: null, cantidad: 1 }],
        },
      ],
    })
    expect(impErr).toBeNull()
    const { error: confErr } = await admin.rpc('sp_confirmar_ingreso', { p_id_ingreso: ing.id_ingreso })
    expect(confErr).toBeNull()

    const { error: updPrecioErr } = await sr
      .from('producto')
      .update({ precio_venta: 1234.5 })
      .in('id_producto', [idProd, idProdSinCat])
    expect(updPrecioErr).toBeNull()

    const idDescPct = unwrapFixture(
      'desc pct',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Desc 15%',
        p_tipo_regla: 'descuento',
        p_tipo_valor: 'porcentaje',
        p_valor: 0.15,
        p_alcance: 'producto',
        p_id_producto: idProd,
      }),
    ) as string
    const idDescMonto = unwrapFixture(
      'desc monto',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Desc 200',
        p_tipo_regla: 'descuento',
        p_tipo_valor: 'monto_fijo',
        p_valor: 200,
        p_alcance: 'producto',
        p_id_producto: idProd,
      }),
    ) as string

    const { data: snapPct, error: errPct } = await admin.rpc('sp_calcular_precio_venta_snapshot', {
      p_id_producto: idProd,
      p_forma_pago: 'efectivo',
      p_ids_descuentos: [idDescPct],
    })
    expect(errPct).toBeNull()
    expect(
      precioConRegla({
        tipoRegla: 'descuento',
        tipoValor: 'porcentaje',
        valor: 0.15,
        costo: null,
        precio: 1234.5,
      }),
    ).toBe(Number((snapPct as { precio_final: number }).precio_final))

    const { data: snapMonto, error: errMonto } = await admin.rpc('sp_calcular_precio_venta_snapshot', {
      p_id_producto: idProd,
      p_forma_pago: 'efectivo',
      p_ids_descuentos: [idDescMonto],
    })
    expect(errMonto).toBeNull()
    expect(
      precioConRegla({
        tipoRegla: 'descuento',
        tipoValor: 'monto_fijo',
        valor: 200,
        costo: null,
        precio: 1234.5,
      }),
    ).toBe(Number((snapMonto as { precio_final: number }).precio_final))

    const catOtra = unwrapFixture(
      'cat otra',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'N3 Otra' }).select('id_categoria').single(),
    )
    const { error: catProd2Err } = await sr
      .from('producto')
      .update({ id_categoria: catOtra.id_categoria })
      .eq('id_producto', idProdSinCat)
    expect(catProd2Err).toBeNull()

    const idProdSoloGlobal = await crearProductoConCosto(
      f.tenantId,
      catOtra.id_categoria,
      'n3-solo-global',
      10000,
      1234.5,
    )
    const rGlobal = unwrapFixture(
      'r global',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Global',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 0.5,
        p_alcance: 'global',
      }),
    ) as string
    const reglasVigentes: Array<{ id: string; nombre: string; alcance: 'producto' | 'categoria' | 'proveedor' | 'global' }> = [
      { id: rGlobal, nombre: 'Global', alcance: 'global' },
    ]
    let reglaActual = rGlobal
    expect((await admin.rpc('resolver_regla_margen', { p_id_producto: idProd })).data?.id_regla).toBe(reglaActual)
    expect((await admin.rpc('resolver_regla_margen', { p_id_producto: idProdSoloGlobal })).data?.id_regla).toBe(rGlobal)

    const confGlobalMismoAlcance = conflictosDeReglaMargen({
      alcance: 'global',
      idObjetivo: '',
      productos: [{ id: idProdSoloGlobal, idCategoria: catOtra.id_categoria, idReglaMargen: rGlobal }],
      reglas: reglasVigentes,
    })
    expect(confGlobalMismoAlcance?.pisa.map((c) => c.regla.id)).toEqual([rGlobal])
    expect(confGlobalMismoAlcance?.laPisan).toEqual([])
    const rGlobalMismo = unwrapFixture(
      'r global mismo',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Global Mismo',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 0.52,
        p_alcance: 'global',
      }),
    ) as string
    reglasVigentes.push({ id: rGlobalMismo, nombre: 'Global Mismo', alcance: 'global' })
    reglaActual = rGlobalMismo
    expect((await admin.rpc('resolver_regla_margen', { p_id_producto: idProdSoloGlobal })).data?.id_regla).toBe(
      rGlobalMismo,
    )

    expect(
      conflictosDeReglaMargen({
        alcance: 'proveedor',
        idObjetivo: prov.id_proveedor,
        productos: [{ id: idProd, idCategoria: cat.id_categoria, idReglaMargen: reglaActual }],
        reglas: reglasVigentes,
      }),
    ).toBeNull()
    const rProv = unwrapFixture(
      'r prov',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Prov',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 0.6,
        p_alcance: 'proveedor',
        p_id_proveedor: prov.id_proveedor,
      }),
    ) as string
    reglasVigentes.push({ id: rProv, nombre: 'Prov', alcance: 'proveedor' })
    reglaActual = rProv
    expect((await admin.rpc('resolver_regla_margen', { p_id_producto: idProd })).data?.id_regla).toBe(rProv)
    expect((await admin.rpc('resolver_regla_margen', { p_id_producto: idProdSinCat })).data?.id_regla).toBe(rProv)

    const confCatSobreProv = conflictosDeReglaMargen({
      alcance: 'categoria',
      idObjetivo: cat.id_categoria,
      productos: [{ id: idProd, idCategoria: cat.id_categoria, idReglaMargen: reglaActual }],
      reglas: reglasVigentes,
    })
    expect(confCatSobreProv?.pisa.map((c) => c.regla.id)).toEqual([rProv])
    expect(confCatSobreProv?.laPisan).toEqual([])
    const rCat = unwrapFixture(
      'r cat',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Cat',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 0.7,
        p_alcance: 'categoria',
        p_id_categoria: cat.id_categoria,
      }),
    ) as string
    reglasVigentes.push({ id: rCat, nombre: 'Cat', alcance: 'categoria' })
    reglaActual = rCat
    expect((await admin.rpc('resolver_regla_margen', { p_id_producto: idProd })).data?.id_regla).toBe(rCat)

    const confGlobalBajoCat = conflictosDeReglaMargen({
      alcance: 'global',
      idObjetivo: '',
      productos: [{ id: idProd, idCategoria: cat.id_categoria, idReglaMargen: reglaActual }],
      reglas: reglasVigentes,
    })
    expect(confGlobalBajoCat?.pisa).toEqual([])
    expect(confGlobalBajoCat?.laPisan.map((c) => c.regla.id)).toEqual([rCat])
    unwrapFixture(
      'r global 2',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Global 2',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 0.55,
        p_alcance: 'global',
      }),
    )
    expect((await admin.rpc('resolver_regla_margen', { p_id_producto: idProd })).data?.id_regla).toBe(rCat)

    const confCatMismoAlcance = conflictosDeReglaMargen({
      alcance: 'categoria',
      idObjetivo: cat.id_categoria,
      productos: [{ id: idProd, idCategoria: cat.id_categoria, idReglaMargen: rCat }],
      reglas: reglasVigentes,
    })
    expect(confCatMismoAlcance?.pisa.map((c) => c.regla.id)).toEqual([rCat])
    expect(confCatMismoAlcance?.laPisan).toEqual([])
    const rCatMismo = unwrapFixture(
      'r cat mismo',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Cat Mismo',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 0.72,
        p_alcance: 'categoria',
        p_id_categoria: cat.id_categoria,
      }),
    ) as string
    reglasVigentes.push({ id: rCatMismo, nombre: 'Cat Mismo', alcance: 'categoria' })
    reglaActual = rCatMismo
    expect((await admin.rpc('resolver_regla_margen', { p_id_producto: idProd })).data?.id_regla).toBe(rCatMismo)

    const confProdSobreCat = conflictosDeReglaMargen({
      alcance: 'producto',
      idObjetivo: idProd,
      productos: [{ id: idProd, idCategoria: cat.id_categoria, idReglaMargen: reglaActual }],
      reglas: reglasVigentes,
    })
    expect(confProdSobreCat?.pisa.map((c) => c.regla.id)).toEqual([rCatMismo])
    expect(confProdSobreCat?.laPisan).toEqual([])
    const rProd = unwrapFixture(
      'r prod',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Prod',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 0.8,
        p_alcance: 'producto',
        p_id_producto: idProd,
      }),
    ) as string
    reglasVigentes.push({ id: rProd, nombre: 'Prod', alcance: 'producto' })
    reglaActual = rProd
    expect((await admin.rpc('resolver_regla_margen', { p_id_producto: idProd })).data?.id_regla).toBe(rProd)

    const confCatBajoProd = conflictosDeReglaMargen({
      alcance: 'categoria',
      idObjetivo: cat.id_categoria,
      productos: [{ id: idProd, idCategoria: cat.id_categoria, idReglaMargen: reglaActual }],
      reglas: reglasVigentes,
    })
    expect(confCatBajoProd?.pisa).toEqual([])
    expect(confCatBajoProd?.laPisan.map((c) => c.regla.id)).toEqual([rProd])
    unwrapFixture(
      'r cat 2',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'Cat 2',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 0.75,
        p_alcance: 'categoria',
        p_id_categoria: cat.id_categoria,
      }),
    )
    expect((await admin.rpc('resolver_regla_margen', { p_id_producto: idProd })).data?.id_regla).toBe(rProd)
  })

  it('N4 y N5: lote ignora otro tenant (null sin modificar) y deduplica p_ids repetidos', async () => {
    const fA = await createTenantWithUser('pru-n45-a')
    const fB = await createTenantWithUser('pru-n45-b')
    tenantsToClean.push(fA.tenantId, fB.tenantId)
    const adminA = await signInAs(fA)

    const catA = unwrapFixture(
      'cat a',
      await sr.from('categoria').insert({ id_tenant: fA.tenantId, nombre: 'A' }).select('id_categoria').single(),
    )
    const catB = unwrapFixture(
      'cat b',
      await sr.from('categoria').insert({ id_tenant: fB.tenantId, nombre: 'B' }).select('id_categoria').single(),
    )
    const prodA = await crearProductoConCosto(fA.tenantId, catA.id_categoria, 'a', 10000, 15000)
    const prodB = await crearProductoConCosto(fB.tenantId, catB.id_categoria, 'b', 10000, 15000)

    await adminA.rpc('sp_create_regla_precio', {
      p_nombre: 'A 100%',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 1,
      p_alcance: 'producto',
      p_id_producto: prodA,
    })

    const { data: batch, error: batchErr } = await adminA.rpc('sp_recalcular_precios_batch', {
      p_ids: [prodA, prodA, prodB],
    })
    expect(batchErr).toBeNull()
    expect(batch).toHaveLength(2)

    const map = new Map(
      (batch as Array<{ id_producto: string; precio: number | string | null }>).map((r) => [
        r.id_producto,
        r.precio == null ? null : Number(r.precio),
      ]),
    )
    expect(map.get(prodA)).toBe(20000)
    expect(map.get(prodB)).toBeNull()

    const { data: prodBAfter } = await sr.from('producto').select('precio_venta').eq('id_producto', prodB).single()
    expect(Number(prodBAfter?.precio_venta)).toBe(15000)

    const { count: audCount } = await sr
      .from('auditoria')
      .select('*', { count: 'exact', head: true })
      .eq('id_tenant', fA.tenantId)
      .eq('entidad_id', prodA)
      .eq('accion', 'recalcular_precio')
    expect(audCount).toBe(1)
  })

  it('N6: sin ver_costos o sin ver_margenes → Control proyectado nulo, lote no-permission, impacto sigue contando', async () => {
    const f = await createTenantWithUser('pru-n6')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const cat = unwrapFixture(
      'cat n6',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'N6' }).select('id_categoria').single(),
    )
    const idProd = await crearProductoConCosto(f.tenantId, cat.id_categoria, 'n6-prod', 10000, 15000)
    const idRegla = unwrapFixture(
      'regla n6',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'N6 100%',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 1,
        p_alcance: 'categoria',
        p_id_categoria: cat.id_categoria,
      }),
    ) as string

    const sinMargenes = await crearUsuarioConPermisos(f, 'sin-margenes', {
      precios: ['ver', 'editar'],
      inventario: ['ver', 'ver_costos'],
    })
    const sinCostos = await crearUsuarioConPermisos(f, 'sin-costos', {
      precios: ['ver', 'editar', 'ver_margenes'],
      inventario: ['ver'],
    })

    const { data: ctrlSinMargen, error: errCtrl1 } = await sinMargenes.rpc('sp_control_de_precios')
    expect(errCtrl1).toBeNull()
    expect(Number(ctrlSinMargen?.[0]?.costo_vigente)).toBe(10000)
    expect(ctrlSinMargen?.[0]?.precio_proyectado).toBeNull()

    const { data: ctrlSinCosto, error: errCtrl2 } = await sinCostos.rpc('sp_control_de_precios')
    expect(errCtrl2).toBeNull()
    expect(ctrlSinCosto?.[0]?.costo_vigente).toBeNull()
    expect(ctrlSinCosto?.[0]?.precio_proyectado).toBeNull()

    const { error: batchErr1 } = await sinMargenes.rpc('sp_recalcular_precios_batch', { p_ids: [idProd] })
    expect(batchErr1?.message).toContain('no-permission')

    const { error: batchErr2 } = await sinCostos.rpc('sp_recalcular_precios_batch', { p_ids: [idProd] })
    expect(batchErr2?.message).toContain('no-permission')

    const { data: impSinCostos, error: impErr } = await sinCostos.rpc('sp_impacto_regla_margen', {
      p_id_regla: idRegla,
    })
    expect(impErr).toBeNull()
    expect(impSinCostos).toEqual([
      expect.objectContaining({
        id_categoria: cat.id_categoria,
        productos: 1,
        cambian: null,
        suben: null,
        bajan: null,
        sin_costo: null,
      }),
    ])
  })

  it('N7: aplicar dos veces no modifica ni vuelve a auditar', async () => {
    const f = await createTenantWithUser('pru-n7')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const cat = unwrapFixture(
      'cat n7',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'N7' }).select('id_categoria').single(),
    )
    const idProd = await crearProductoConCosto(f.tenantId, cat.id_categoria, 'n7-prod', 10000, 15000)
    await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'N7 100%',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 1,
      p_alcance: 'producto',
      p_id_producto: idProd,
    })

    const { error: err1 } = await admin.rpc('sp_recalcular_precio_venta', { p_id_producto: idProd })
    expect(err1).toBeNull()

    const { data: p1 } = await sr
      .from('producto')
      .select('precio_venta_resuelto_at')
      .eq('id_producto', idProd)
      .single()

    await new Promise((r) => setTimeout(r, 30))

    const { data: res2, error: err2 } = await admin.rpc('sp_recalcular_precio_venta', { p_id_producto: idProd })
    expect(err2).toBeNull()
    expect(Number(res2)).toBe(20000)

    const { data: p2 } = await sr
      .from('producto')
      .select('precio_venta_resuelto_at')
      .eq('id_producto', idProd)
      .single()
    expect(p2?.precio_venta_resuelto_at).toBe(p1?.precio_venta_resuelto_at)

    const { count: audCount } = await sr
      .from('auditoria')
      .select('*', { count: 'exact', head: true })
      .eq('id_tenant', f.tenantId)
      .eq('entidad_id', idProd)
      .eq('accion', 'recalcular_precio')
    expect(audCount).toBe(1)
  })

  it('N8: dos aplicaciones simultáneas en orden inverso terminan sin 40P01', async () => {
    const f = await createTenantWithUser('pru-n8')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const cat = unwrapFixture(
      'cat n8',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'N8' }).select('id_categoria').single(),
    )
    const ids: string[] = []
    for (let i = 0; i < 6; i++) {
      ids.push(await crearProductoConCosto(f.tenantId, cat.id_categoria, `n8-${i}`, 10000, 12000))
    }
    unwrapFixture(
      'regla n8',
      await admin.rpc('sp_create_regla_precio', {
        p_nombre: 'N8 100%',
        p_tipo_regla: 'margen',
        p_tipo_valor: 'porcentaje',
        p_valor: 1,
        p_alcance: 'categoria',
        p_id_categoria: cat.id_categoria,
      }),
    )

    const [r1, r2] = await Promise.all([
      admin.rpc('sp_recalcular_precios_batch', { p_ids: ids }),
      admin.rpc('sp_recalcular_precios_batch', { p_ids: [...ids].reverse() }),
    ])
    expect(r1.error).toBeNull()
    expect(r2.error).toBeNull()

    const { data: prodsFin } = await sr
      .from('producto')
      .select('id_producto, precio_venta')
      .in('id_producto', ids)
    expect(prodsFin).toHaveLength(6)
    for (const p of prodsFin ?? []) {
      expect(Number(p.precio_venta)).toBe(20000)
    }

    const { data: auds } = await sr
      .from('auditoria')
      .select('entidad_id')
      .eq('id_tenant', f.tenantId)
      .eq('accion', 'recalcular_precio')
      .in('entidad_id', ids)
    const conteo = new Map<string, number>()
    for (const a of auds ?? []) {
      conteo.set(a.entidad_id, (conteo.get(a.entidad_id) ?? 0) + 1)
    }
    for (const id of ids) {
      expect(conteo.get(id)).toBe(1)
    }
  })
})
