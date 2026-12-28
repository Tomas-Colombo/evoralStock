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

describe.skipIf(!hasTestDb)('precios-regla-unica — Slice 4 (REQ-PRE-04, G1c, G3, G4, G4bis, G7, N1–N11)', () => {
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

  it('G1 c, G3, N9 (G7 a, c, d) y N10: sp_set_costo_producto con vista previa, huella y permisos', async () => {
    const f = await createTenantWithUser('pru-s4-g3')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)
    const sinPrecios = await crearUsuarioConPermisos(f, 'inv-sin-precios', {
      inventario: ['ver', 'crear', 'cargar_costos', 'ver_costos'],
    })

    const cat = unwrapFixture(
      'cat',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat G3' }).select('id_categoria').single(),
    )
    const idProd = await crearProducto(f.tenantId, cat.id_categoria, 'g3-prod', 10000, 30000)
    const idSinRegla = await crearProducto(f.tenantId, cat.id_categoria, 'g1c-prod', 10000, 30000)

    const { error: errRegla } = await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Cat 200%',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 2,
      p_alcance: 'categoria',
      p_id_categoria: cat.id_categoria,
    })
    expect(errRegla).toBeNull()

    // G1 c: sin regla, costo pasa a 12000 con casilla tildada -> precio sigue en 30000
    const catSin = unwrapFixture(
      'catSin',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat Sin' }).select('id_categoria').single(),
    )
    await sr.from('producto').update({ id_categoria: catSin.id_categoria }).eq('id_producto', idSinRegla)
    const { data: prevG1c } = await admin.rpc('rf_previsualizar_precios', {
      p_ids: [idSinRegla],
      p_costos: [12000],
    })
    expect(prevG1c?.[0]?.cambia).toBe(false)
    expect(prevG1c?.[0]?.estado).toBe('sin-regla')
    const { error: errG1c } = await admin.rpc('sp_set_costo_producto', {
      p_id_producto: idSinRegla,
      p_costo: 12000,
      p_actualizar_precio: true,
      p_huella_precios: prevG1c?.[0]?.huella,
    })
    expect(errG1c).toBeNull()
    const { data: pG1c } = await sr.from('producto').select('precio_venta, precio_venta_desactualizado').eq('id_producto', idSinRegla).single()
    expect(Number(pG1c?.precio_venta)).toBe(30000)
    expect(pG1c?.precio_venta_desactualizado).toBe(false)

    // N10: huella nula o inventada con p_actualizar_precio = true -> precios-cambiaron, sin cambios
    const { error: errNula } = await admin.rpc('sp_set_costo_producto', {
      p_id_producto: idProd,
      p_costo: 8000,
      p_actualizar_precio: true,
      p_huella_precios: null,
    })
    expect(errNula?.message).toContain('precios-cambiaron')
    const { error: errInv } = await admin.rpc('sp_set_costo_producto', {
      p_id_producto: idProd,
      p_costo: 8000,
      p_actualizar_precio: true,
      p_huella_precios: 'huella-inventada',
    })
    expect(errInv?.message).toContain('precios-cambiaron')

    // G3 tildada: 10000 -> 8000, vista previa 24000, guardado 24000 al día
    const { data: prevG3, error: prevErr } = await admin.rpc('rf_previsualizar_precios', {
      p_ids: [idProd],
      p_costos: [8000],
    })
    expect(prevErr).toBeNull()
    expect(Number(prevG3?.[0]?.precio_anterior)).toBe(30000)
    expect(Number(prevG3?.[0]?.precio_nuevo)).toBe(24000)
    expect(prevG3?.[0]?.cambia).toBe(true)

    const { error: setErr } = await admin.rpc('sp_set_costo_producto', {
      p_id_producto: idProd,
      p_costo: 8000,
      p_actualizar_precio: true,
      p_huella_precios: prevG3?.[0]?.huella,
    })
    expect(setErr).toBeNull()
    const { data: postTild } = await sr
      .from('producto')
      .select('precio_venta, precio_venta_desactualizado')
      .eq('id_producto', idProd)
      .single()
    expect(Number(postTild?.precio_venta)).toBe(24000)
    expect(postTild?.precio_venta_desactualizado).toBe(false)

    // Volver a 10000 / 30000 para probar G7 a, c, d y G3 destildada / sin permiso
    await admin.rpc('sp_set_costo_producto', { p_id_producto: idProd, p_costo: 10000 })
    await admin.rpc('sp_recalcular_precio_venta', { p_id_producto: idProd })

    // G7 c: otra persona cambia el nombre del producto -> huella sigue válida, se aplica 24000
    const { data: prevG7c } = await admin.rpc('rf_previsualizar_precios', {
      p_ids: [idProd],
      p_costos: [8000],
    })
    await sr.from('producto').update({ nombre: withScopedTenant('g3-renombrado') }).eq('id_producto', idProd)
    const { error: errG7c } = await admin.rpc('sp_set_costo_producto', {
      p_id_producto: idProd,
      p_costo: 8000,
      p_actualizar_precio: true,
      p_huella_precios: prevG7c?.[0]?.huella,
    })
    expect(errG7c).toBeNull()
    const { data: pG7c } = await sr.from('producto').select('precio_venta').eq('id_producto', idProd).single()
    expect(Number(pG7c?.precio_venta)).toBe(24000)

    // Volver a 10000 / 30000 para G7 a y G7 d
    await admin.rpc('sp_set_costo_producto', { p_id_producto: idProd, p_costo: 10000 })
    await admin.rpc('sp_recalcular_precio_venta', { p_id_producto: idProd })

    const { data: prevG7a } = await admin.rpc('rf_previsualizar_precios', {
      p_ids: [idProd],
      p_costos: [8000],
    })
    expect(Number(prevG7a?.[0]?.precio_nuevo)).toBe(24000)

    // Otra persona crea regla de 150% que gana
    await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Cat 150%',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 1.5,
      p_alcance: 'categoria',
      p_id_categoria: cat.id_categoria,
    })

    // G7 a: rechaza precios-cambiaron, costo sigue 10000 y precio sigue 30000 (N2)
    const { error: errG7a } = await admin.rpc('sp_set_costo_producto', {
      p_id_producto: idProd,
      p_costo: 8000,
      p_actualizar_precio: true,
      p_huella_precios: prevG7a?.[0]?.huella,
    })
    expect(errG7a?.message).toContain('precios-cambiaron')
    const { data: cpA } = await sr
      .from('costo_producto')
      .select('costo')
      .eq('id_producto', idProd)
      .is('vigente_hasta', null)
      .single()
    expect(Number(cpA?.costo)).toBe(10000)

    const { data: prevG7aNuevo } = await admin.rpc('rf_previsualizar_precios', {
      p_ids: [idProd],
      p_costos: [8000],
    })
    expect(Number(prevG7aNuevo?.[0]?.precio_nuevo)).toBe(20000)

    // G7 d y G3 destildada: guarda costo 8000, precio 30000 pendiente a 20000
    const { error: errG7d } = await admin.rpc('sp_set_costo_producto', {
      p_id_producto: idProd,
      p_costo: 8000,
      p_actualizar_precio: false,
    })
    expect(errG7d).toBeNull()
    const { data: pG7d } = await sr
      .from('producto')
      .select('precio_venta, precio_venta_desactualizado')
      .eq('id_producto', idProd)
      .single()
    expect(Number(pG7d?.precio_venta)).toBe(30000)
    expect(pG7d?.precio_venta_desactualizado).toBe(true)

    // N1 y G3 sin permiso de precios: p_actualizar_precio = true forzado guarda costo, ignora huella y marca pendiente
    const { error: errN1 } = await sinPrecios.rpc('sp_set_costo_producto', {
      p_id_producto: idProd,
      p_costo: 9000,
      p_actualizar_precio: true,
      p_huella_precios: null,
    })
    expect(errN1).toBeNull()
    const { data: pN1 } = await sr
      .from('producto')
      .select('precio_venta, precio_venta_desactualizado')
      .eq('id_producto', idProd)
      .single()
    expect(Number(pN1?.precio_venta)).toBe(30000)
    expect(pN1?.precio_venta_desactualizado).toBe(true)
  })

  it('G4, G4 bis, N3, N4, N5, N7, N8, N11: ingresos, borrador, proveedor y vista previa', async () => {
    const f1 = await createTenantWithUser('pru-s4-g4a')
    const f2 = await createTenantWithUser('pru-s4-g4b')
    tenantsToClean.push(f1.tenantId, f2.tenantId)
    const admin = await signInAs(f1)
    const admin2 = await signInAs(f2)
    const sinComparar = await crearUsuarioConPermisos(f1, 'inv-sin-comp', {
      inventario: ['ver', 'crear', 'cargar_costos'],
    })

    const catA = unwrapFixture(
      'catA',
      await sr.from('categoria').insert({ id_tenant: f1.tenantId, nombre: 'Cat A' }).select('id_categoria').single(),
    )
    const catSin = unwrapFixture(
      'catSin',
      await sr.from('categoria').insert({ id_tenant: f1.tenantId, nombre: 'Cat Sin' }).select('id_categoria').single(),
    )
    const catD = unwrapFixture(
      'catD',
      await sr.from('categoria').insert({ id_tenant: f1.tenantId, nombre: 'Cat D' }).select('id_categoria').single(),
    )
    const provP = unwrapFixture(
      'provP',
      await sr.from('proveedor').insert({ id_tenant: f1.tenantId, nombre: 'Prov P' }).select('id_proveedor').single(),
    )

    const idA = await crearProducto(f1.tenantId, catA.id_categoria, 'g4-A', 10000, 30000)
    const idB = await crearProducto(f1.tenantId, catA.id_categoria, 'g4-B', 10000, 30000)
    const idC = await crearProducto(f1.tenantId, catSin.id_categoria, 'g4-C', 5000, 15000)
    const idD = await crearProducto(f1.tenantId, catD.id_categoria, 'g4-D', null, null)
    const idE = await crearProducto(f1.tenantId, catA.id_categoria, 'g4-E', 7000, 21000)
    const idF = await crearProducto(f1.tenantId, catSin.id_categoria, 'g4-F', 10000, 20000)
    const idH = await crearProducto(f1.tenantId, catSin.id_categoria, 'g4bis-H', 10000, 25000)

    await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Cat A 200%',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 2,
      p_alcance: 'categoria',
      p_id_categoria: catA.id_categoria,
    })
    await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Cat D 100%',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 1,
      p_alcance: 'categoria',
      p_id_categoria: catD.id_categoria,
    })
    await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'B Fijo 30000',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'precio_fijo',
      p_valor: 30000,
      p_alcance: 'producto',
      p_id_producto: idB,
    })
    await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Global 100%',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 1,
      p_alcance: 'global',
    })
    await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Prov P 150%',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 1.5,
      p_alcance: 'proveedor',
      p_id_proveedor: provP.id_proveedor,
    })
    // B usa precio_fijo=30000; F y H prueban proveedor vs global.

    // N8: otro tenant ve 0 filas
    const { data: otroPrev } = await admin2.rpc('rf_previsualizar_precios', {
      p_ids: [idA, idB],
      p_costos: [11000, 12000],
    })
    expect(otroPrev).toEqual([])

    // G4 vista previa con proveedor P
    const { data: prevG4, error: prevG4Err } = await admin.rpc('rf_previsualizar_precios', {
      p_ids: [idA, idB, idD, idE, idF],
      p_costos: [11000, 12000, 4000, 7000, 10000],
      p_simular_proveedor: true,
      p_id_proveedor: provP.id_proveedor,
    })
    expect(prevG4Err).toBeNull()
    const porId = new Map<string, Record<string, unknown>>(
      (prevG4 ?? []).map((r: Record<string, unknown>) => [String(r.id_producto), r]),
    )
    expect(Number(porId.get(idA)?.precio_nuevo)).toBe(33000)
    expect(porId.get(idA)?.cambia).toBe(true)
    expect(porId.get(idB)?.cambia).toBe(false) // N3: precio fijo no cambia
    expect(Number(porId.get(idD)?.precio_nuevo)).toBe(8000)
    expect(porId.get(idD)?.es_primer_precio).toBe(true)
    expect(porId.get(idE)?.cambia).toBe(false)
    expect(Number(porId.get(idF)?.precio_nuevo)).toBe(25000)
    expect(porId.get(idF)?.cambia).toBe(true)

    const huellaG4 = (prevG4?.[0] as Record<string, unknown>)?.huella as string

    // N4: borrador con sp_importar_remito no aplica precios hasta confirmar
    const ingBorr = unwrapFixture(
      'ing borr',
      await sr
        .from('ingreso_mercaderia')
        .insert({
          id_tenant: f1.tenantId,
          id_proveedor: provP.id_proveedor,
          tipo_ingreso: 'compra',
          confirmado: false,
        })
        .select('id_ingreso')
        .single(),
    )
    const { error: impErr } = await admin.rpc('sp_importar_remito', {
      p_id_ingreso: ingBorr.id_ingreso,
      p_moneda: 'ARS',
      p_lineas: [
        { idProducto: idA, nombre: 'A', partes: [{ talle: null, cantidad: 1 }], costoUnitario: 11000 },
        { idProducto: idB, nombre: 'B', partes: [{ talle: null, cantidad: 1 }], costoUnitario: 12000 },
        { idProducto: idD, nombre: 'D', partes: [{ talle: null, cantidad: 1 }], costoUnitario: 4000 },
        { idProducto: idE, nombre: 'E', partes: [{ talle: null, cantidad: 1 }], costoUnitario: 7000 },
        { idProducto: idF, nombre: 'F', partes: [{ talle: null, cantidad: 1 }], costoUnitario: 10000 },
      ],
    })
    expect(impErr).toBeNull()
    const { data: preConf } = await sr.from('producto').select('precio_venta').eq('id_producto', idA).single()
    expect(Number(preConf?.precio_venta)).toBe(30000)

    // Vista previa del borrador desde la base (sin pasar p_ids ni p_costos)
    const { data: prevBorr, error: prevBorrErr } = await admin.rpc('rf_previsualizar_precios', {
      p_id_ingreso: ingBorr.id_ingreso,
    })
    expect(prevBorrErr).toBeNull()
    expect(prevBorr?.length).toBeGreaterThan(0)
    expect((prevBorr?.[0] as Record<string, unknown>)?.huella).toBe(huellaG4)

    // Confirmar borrador con p_actualizar_precio = true
    const { error: confErr } = await admin.rpc('sp_confirmar_ingreso', {
      p_id_ingreso: ingBorr.id_ingreso,
      p_actualizar_precio: true,
      p_huella_precios: huellaG4,
    })
    expect(confErr).toBeNull()

    const { data: postG4 } = await sr
      .from('producto')
      .select('id_producto, precio_venta, precio_venta_desactualizado')
      .in('id_producto', [idA, idB, idD, idE, idF])
    const postMap = new Map((postG4 ?? []).map((p) => [p.id_producto, p]))
    expect(Number(postMap.get(idA)?.precio_venta)).toBe(33000)
    expect(Number(postMap.get(idB)?.precio_venta)).toBe(30000)
    expect(postMap.get(idB)?.precio_venta_desactualizado).toBe(false)
    expect(Number(postMap.get(idD)?.precio_venta)).toBe(8000)
    expect(Number(postMap.get(idE)?.precio_venta)).toBe(21000)
    expect(Number(postMap.get(idF)?.precio_venta)).toBe(25000)

    // N7: confirmar segunda vez es idempotente y no falla
    const { data: conf2, error: conf2Err } = await admin.rpc('sp_confirmar_ingreso', {
      p_id_ingreso: ingBorr.id_ingreso,
      p_actualizar_precio: true,
      p_huella_precios: huellaG4,
    })
    expect(conf2Err).toBeNull()
    expect(conf2).toBe(0)

    // G4 bis: producto H con ingreso previo de P (25000), ahora nuevo ingreso SIN proveedor -> global 100% = 20000
    await admin.rpc('sp_crear_ingreso_completo', {
      p_id_proveedor: provP.id_proveedor,
      p_tipo_ingreso: 'compra',
      p_lineas: [{ idProducto: idH, nombre: 'H', partes: [{ talle: null, cantidad: 1 }], costoUnitario: 10000 }],
      p_actualizar_precio: false,
    })
    const { data: prevG4bis } = await admin.rpc('rf_previsualizar_precios', {
      p_ids: [idH],
      p_costos: [10000],
      p_simular_proveedor: true,
      p_id_proveedor: null,
    })
    expect(Number(prevG4bis?.[0]?.precio_nuevo)).toBe(20000)
    const { error: g4bisErr } = await admin.rpc('sp_crear_ingreso_completo', {
      p_id_proveedor: null,
      p_tipo_ingreso: 'compra',
      p_lineas: [{ idProducto: idH, nombre: 'H', partes: [{ talle: null, cantidad: 1 }], costoUnitario: 10000 }],
      p_actualizar_precio: true,
      p_huella_precios: prevG4bis?.[0]?.huella,
    })
    expect(g4bisErr).toBeNull()
    const { data: postH } = await sr.from('producto').select('precio_venta').eq('id_producto', idH).single()
    expect(Number(postH?.precio_venta)).toBe(20000)

    // N11: sin permisos para comparar, producto cuyo costo no cambió -> no se marca
    await sr.from('producto').update({ precio_venta_desactualizado: false }).eq('id_producto', idE)
    const { error: n11Err } = await sinComparar.rpc('sp_crear_ingreso_completo', {
      p_id_proveedor: null,
      p_tipo_ingreso: 'compra',
      p_lineas: [{ idProducto: idE, nombre: 'E', partes: [{ talle: null, cantidad: 1 }], costoUnitario: 7000 }],
      p_actualizar_precio: false,
    })
    expect(n11Err).toBeNull()
    const { data: pN11 } = await sr.from('producto').select('precio_venta_desactualizado').eq('id_producto', idE).single()
    expect(pN11?.precio_venta_desactualizado).toBe(false)

    // N5: borrador con fecha anterior a otro ingreso del mismo producto -> usa el proveedor del más reciente
    const ingViejo = unwrapFixture(
      'ing viejo',
      await sr
        .from('ingreso_mercaderia')
        .insert({
          id_tenant: f1.tenantId,
          id_proveedor: null,
          tipo_ingreso: 'compra',
          fecha: '2020-01-01T00:00:00Z',
          confirmado: false,
        })
        .select('id_ingreso')
        .single(),
    )
    await admin.rpc('sp_importar_remito', {
      p_id_ingreso: ingViejo.id_ingreso,
      p_moneda: 'ARS',
      p_lineas: [{ idProducto: idF, nombre: 'F', partes: [{ talle: null, cantidad: 1 }], costoUnitario: 10000 }],
    })
    // idF tuvo el ingreso ingBorr de provP en fecha actual (> 2020-01-01), así que aunque ingViejo no tenga proveedor, gana provP (25000)
    const { data: prevN5 } = await admin.rpc('rf_previsualizar_precios', {
      p_id_ingreso: ingViejo.id_ingreso,
    })
    expect(prevN5?.[0]?.cambia).toBe(false)
    expect(Number(prevN5?.[0]?.precio_nuevo)).toBe(25000)
    await admin.rpc('sp_confirmar_ingreso', {
      p_id_ingreso: ingViejo.id_ingreso,
      p_actualizar_precio: true,
      p_huella_precios: prevN5?.[0]?.huella,
    })
    const { data: postN5 } = await sr.from('producto').select('precio_venta').eq('id_producto', idF).single()
    expect(Number(postN5?.precio_venta)).toBe(25000)
  })

  it('N6, concurrencia (sin 40P01), completar, corregir desde ingreso y reactivar USD', async () => {
    const f = await createTenantWithUser('pru-s4-misc')
    tenantsToClean.push(f.tenantId)
    const admin = await signInAs(f)

    const cat = unwrapFixture(
      'cat',
      await sr.from('categoria').insert({ id_tenant: f.tenantId, nombre: 'Cat Misc' }).select('id_categoria').single(),
    )
    await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Cat 100%',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 1,
      p_alcance: 'categoria',
      p_id_categoria: cat.id_categoria,
    })

    // N6: 200 productos en una sola consulta de vista previa
    const prods200 = unwrapFixture(
      '200 prods',
      await sr
        .from('producto')
        .insert(
          Array.from({ length: 200 }, (_, i) => ({
            id_tenant: f.tenantId,
            id_categoria: cat.id_categoria,
            nombre: withScopedTenant(`p200-${i}`),
            precio_venta: 1000,
            activo: true,
          })),
        )
        .select('id_producto'),
    )
    const ids200 = prods200.map((p) => p.id_producto as string)
    const { data: prev200, error: err200 } = await admin.rpc('rf_previsualizar_precios', {
      p_ids: ids200,
      p_costos: ids200.map(() => 600),
    })
    expect(err200).toBeNull()
    expect(prev200?.length).toBe(200)

    // Concurrencia: dos ingresos simultáneos con los mismos productos en distinto orden, repetido 4 veces, sin 40P01
    const p1 = ids200[0]
    const p2 = ids200[1]
    const p3 = ids200[2]
    for (let ronda = 0; ronda < 4; ronda++) {
      const cA = 1000 + ronda * 100
      const cB = 1100 + ronda * 100
      const [r1, r2] = await Promise.all([
        admin.rpc('sp_crear_ingreso_completo', {
          p_tipo_ingreso: 'compra',
          p_lineas: [
            { idProducto: p1, nombre: 'p1', partes: [{ talle: null, cantidad: 1 }], costoUnitario: cA },
            { idProducto: p2, nombre: 'p2', partes: [{ talle: null, cantidad: 1 }], costoUnitario: cA },
            { idProducto: p3, nombre: 'p3', partes: [{ talle: null, cantidad: 1 }], costoUnitario: cA },
          ],
          p_actualizar_precio: false,
        }),
        admin.rpc('sp_crear_ingreso_completo', {
          p_tipo_ingreso: 'compra',
          p_lineas: [
            { idProducto: p3, nombre: 'p3', partes: [{ talle: null, cantidad: 1 }], costoUnitario: cB },
            { idProducto: p2, nombre: 'p2', partes: [{ talle: null, cantidad: 1 }], costoUnitario: cB },
            { idProducto: p1, nombre: 'p1', partes: [{ talle: null, cantidad: 1 }], costoUnitario: cB },
          ],
          p_actualizar_precio: false,
        }),
      ])
      expect(r1.error).toBeNull()
      expect(r2.error).toBeNull()
    }

    // Completar costo pendiente y corregir desde ingreso
    const pComp = ids200[3]
    const ingPend = await admin.rpc('sp_crear_ingreso_completo', {
      p_tipo_ingreso: 'compra',
      p_lineas: [{ idProducto: pComp, nombre: 'pComp', partes: [{ talle: null, cantidad: 1 }], costoUnitario: null }],
    })
    expect(ingPend.error).toBeNull()
    const idIngPend = (ingPend.data as { id_ingreso: string }).id_ingreso
    const det = unwrapFixture(
      'det',
      await sr.from('ingreso_mercaderia_detalle').select('id_detalle').eq('id_ingreso', idIngPend).single(),
    )
    const { data: prevComp } = await admin.rpc('rf_previsualizar_precios', {
      p_ids: [pComp],
      p_costos: [2500],
    })
    expect(Number(prevComp?.[0]?.precio_nuevo)).toBe(5000)
    const { error: compErr } = await admin.rpc('sp_completar_costo_ingreso', {
      p_id_ingreso: idIngPend,
      p_lineas: [{ id_detalle: det.id_detalle, costo_unitario: 2500 }],
      p_actualizar_precio: true,
      p_huella_precios: prevComp?.[0]?.huella,
    })
    expect(compErr).toBeNull()
    const { data: pPostComp } = await sr.from('producto').select('precio_venta').eq('id_producto', pComp).single()
    expect(Number(pPostComp?.precio_venta)).toBe(5000)

    const { data: prevCorr } = await admin.rpc('rf_previsualizar_precios', {
      p_id_ingreso: idIngPend,
      p_ids: [pComp],
      p_costos: [3000],
    })
    expect(Number(prevCorr?.[0]?.precio_nuevo)).toBe(6000)
    const { error: corrErr } = await admin.rpc('sp_corregir_costo_ingreso_producto', {
      p_id_ingreso: idIngPend,
      p_id_producto: pComp,
      p_costo: 3000,
      p_actualizar_precio: true,
      p_huella_precios: prevCorr?.[0]?.huella,
    })
    expect(corrErr).toBeNull()
    const { data: pPostCorr } = await sr.from('producto').select('precio_venta').eq('id_producto', pComp).single()
    expect(Number(pPostCorr?.precio_venta)).toBe(6000)

    // Completar y corregir en USD + reactivar producto en USD con vista previa y huella
    const hoy = new Date().toISOString().slice(0, 10)
    await sr.from('cotizacion_dolar').insert({
      id_tenant: f.tenantId,
      fecha: hoy,
      fecha_valor: hoy,
      valor: 1000,
      origen: 'bcra',
      desactualizada: false,
    })
    const pUsd = ids200[4]
    await sr.from('producto').update({ precio_venta: 15000 }).eq('id_producto', pUsd)
    const ingUsd = await admin.rpc('sp_crear_ingreso_completo', {
      p_tipo_ingreso: 'compra',
      p_moneda: 'USD',
      p_lineas: [{ idProducto: pUsd, nombre: 'pUsd', partes: [{ talle: null, cantidad: 1 }], costoUnitario: null }],
    })
    expect(ingUsd.error).toBeNull()
    const idIngUsd = (ingUsd.data as { id_ingreso: string }).id_ingreso
    const detUsd = unwrapFixture(
      'detUsd',
      await sr.from('ingreso_mercaderia_detalle').select('id_detalle').eq('id_ingreso', idIngUsd).single(),
    )

    const { data: prevCompUsd } = await admin.rpc('rf_previsualizar_precios', {
      p_ids: [pUsd],
      p_costos_usd: [10],
      p_cotizacion: 1000,
    })
    expect(Number(prevCompUsd?.[0]?.precio_nuevo)).toBe(20000)
    const { error: compUsdErr } = await admin.rpc('sp_completar_costo_ingreso', {
      p_id_ingreso: idIngUsd,
      p_moneda: 'USD',
      p_cotizacion_aplicada: 1000,
      p_cotizacion_fecha_valor: hoy,
      p_lineas: [{ id_detalle: detUsd.id_detalle, costo_unitario: 10 }],
      p_actualizar_precio: true,
      p_huella_precios: prevCompUsd?.[0]?.huella,
    })
    expect(compUsdErr).toBeNull()
    const { data: pPostCompUsd } = await sr.from('producto').select('precio_venta').eq('id_producto', pUsd).single()
    expect(Number(pPostCompUsd?.precio_venta)).toBe(20000)

    const { data: prevCorrUsd } = await admin.rpc('rf_previsualizar_precios', {
      p_id_ingreso: idIngUsd,
      p_ids: [pUsd],
      p_costos: [12],
    })
    expect(Number(prevCorrUsd?.[0]?.precio_nuevo)).toBe(24000)
    const { error: corrUsdErr } = await admin.rpc('sp_corregir_costo_ingreso_producto', {
      p_id_ingreso: idIngUsd,
      p_id_producto: pUsd,
      p_costo: 12,
      p_actualizar_precio: true,
      p_huella_precios: prevCorrUsd?.[0]?.huella,
    })
    expect(corrUsdErr).toBeNull()
    const { data: pPostCorrUsd } = await sr.from('producto').select('precio_venta').eq('id_producto', pUsd).single()
    expect(Number(pPostCorrUsd?.precio_venta)).toBe(24000)

    // Reactivar en USD: dar de baja (1 unidad), subir dólar a 1200, previsualizar y reactivar con huella
    await admin.rpc('sp_set_producto_activo', {
      p_id_producto: pUsd,
      p_activo: false,
      p_motivo_stock: 'error_carga',
      p_unidades_esperadas: 1,
    })
    await sr
      .from('cotizacion_dolar')
      .update({ valor: 1200 })
      .eq('id_tenant', f.tenantId)
      .eq('fecha', hoy)
      .eq('origen', 'bcra')

    const { data: prevReact } = await admin.rpc('rf_previsualizar_precios', {
      p_ids: [pUsd],
      p_revaluar_usd: true,
    })
    expect(prevReact).toHaveLength(1)
    expect(prevReact?.[0]?.cambia).toBe(true)
    expect(Number(prevReact?.[0]?.precio_nuevo)).toBe(28800)
    const { error: reactErr } = await admin.rpc('sp_set_producto_activo', {
      p_id_producto: pUsd,
      p_activo: true,
      p_actualizar_precio: true,
      p_huella_precios: prevReact?.[0]?.huella,
    })
    expect(reactErr).toBeNull()
    const { data: pPostReact } = await sr.from('producto').select('precio_venta').eq('id_producto', pUsd).single()
    expect(Number(pPostReact?.precio_venta)).toBe(28800)
  })
})
