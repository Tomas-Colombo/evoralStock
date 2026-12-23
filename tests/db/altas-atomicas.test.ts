import { randomUUID } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import { MAX_UNIDADES_OPERACION } from '@/lib/inventario/dominio/limites'
import {
  createTenantWithUser,
  hasTestDb,
  signInAs,
  unwrapFixture,
  withScopedTenant,
} from './_helpers'

async function crearUsuarioConRol(
  tenant: Awaited<ReturnType<typeof createTenantWithUser>>,
  prefix: string,
  permisos: Record<string, string[]>,
) {
  const rol = unwrapFixture(
    'rol secundario',
    await tenant.serviceRole
      .from('rol')
      .insert({
        id_tenant: tenant.tenantId,
        nombre: withScopedTenant(`rol_${prefix}`),
        permisos,
      })
      .select('id_rol')
      .single(),
  )
  const email = `${withScopedTenant(prefix)}@example.com`
  const password = 'Fixture-Password-1!'
  const { data: authUser, error: authErr } = await tenant.serviceRole.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  })
  if (authErr || !authUser.user) {
    throw new Error(`auth user failed: ${authErr?.message}`)
  }
  unwrapFixture(
    'usuario secundario',
    await tenant.serviceRole
      .from('usuario')
      .insert({
        id_usuario: authUser.user.id,
        id_tenant: tenant.tenantId,
        email,
        nombre_completo: `User ${prefix}`,
        id_rol: rol.id_rol,
      })
      .select('id_usuario')
      .single(),
  )
  return signInAs({ email, password })
}

/**
 * Revendedora con acceso al portal. Usuario y enlace van juntos por
 * `sp_enlazar_revendedora_usuario`: los constraint triggers de 00079 rechazan
 * un usuario con rol Revendedora sin enlace, y viceversa.
 */
async function crearRevendedoraConAcceso(
  tenant: Awaited<ReturnType<typeof createTenantWithUser>>,
  prefix: string,
) {
  // Habilitar el módulo ya crea el rol (tr_auto_crear_rol_revendedora).
  await setModulo(tenant, 'revendedoras', true)
  const rolRev = unwrapFixture(
    'rol revendedora',
    await tenant.serviceRole
      .from('rol')
      .select('id_rol')
      .eq('id_tenant', tenant.tenantId)
      .eq('nombre', 'Revendedora')
      .single(),
  )
  const rev = unwrapFixture(
    'revendedora fixture',
    await tenant.serviceRole
      .from('revendedora')
      .insert({
        id_tenant: tenant.tenantId,
        nombre: 'Rev',
        apellido: 'Fixture',
        activo: true,
      })
      .select('id_revendedora')
      .single(),
  )
  const email = `${withScopedTenant(prefix)}@example.com`
  const password = 'Fixture-Password-1!'
  const { data: authUser, error: authErr } = await tenant.serviceRole.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  })
  if (authErr || !authUser.user) {
    throw new Error(`auth rev user failed: ${authErr?.message}`)
  }
  const { error: enlaceErr } = await tenant.serviceRole.rpc('sp_enlazar_revendedora_usuario', {
    p_id_revendedora: rev.id_revendedora,
    p_id_usuario: authUser.user.id,
    p_id_tenant: tenant.tenantId,
    p_email: email,
    p_nombre: 'Rev Fixture',
    p_id_rol: rolRev.id_rol,
  })
  if (enlaceErr) throw new Error(`enlazar revendedora failed: ${enlaceErr.message}`)

  return { idRevendedora: rev.id_revendedora as string, email, password }
}

async function setModulo(
  tenant: Awaited<ReturnType<typeof createTenantWithUser>>,
  codigo: string,
  habilitado: boolean,
) {
  const mod = unwrapFixture(
    `modulo ${codigo}`,
    await tenant.serviceRole.from('modulo').select('id_modulo').eq('codigo', codigo).single(),
  )
  const { error } = await tenant.serviceRole
    .from('tenant_modulo')
    .upsert(
      { id_tenant: tenant.tenantId, id_modulo: mod.id_modulo, habilitado },
      { onConflict: 'id_tenant,id_modulo' },
    )
  if (error) throw new Error(`setModulo ${codigo} failed: ${error.message}`)
}

/** Van en un solo upsert: tr_check_paquete_consignacion exige los dos a la vez. */
async function habilitarPaqueteConsignacion(
  tenant: Awaited<ReturnType<typeof createTenantWithUser>>,
) {
  const modulos = unwrapFixture(
    'módulos de consignación',
    await tenant.serviceRole
      .from('modulo')
      .select('id_modulo')
      .in('codigo', ['consignaciones', 'rendiciones']),
  )
  const { error } = await tenant.serviceRole.from('tenant_modulo').upsert(
    modulos.map((m) => ({ id_tenant: tenant.tenantId, id_modulo: m.id_modulo, habilitado: true })),
    { onConflict: 'id_tenant,id_modulo' },
  )
  if (error) throw new Error(`habilitar consignación failed: ${error.message}`)
}

function lineaNueva(idCategoria: string) {
  return {
    esNuevo: true,
    idProducto: null,
    idCategoria,
    nombre: 'Producto de prueba',
    costoUnitario: 1000,
    partes: [{ talle: 'S', cantidad: 1 }],
  }
}

async function crearBaseInventario(tenant: Awaited<ReturnType<typeof createTenantWithUser>>) {
  const cat = unwrapFixture(
    'categoria',
    await tenant.serviceRole
      .from('categoria')
      .insert({
        id_tenant: tenant.tenantId,
        nombre: withScopedTenant('cat'),
        talles: ['S', 'M', 'L'],
      })
      .select('id_categoria')
      .single(),
  )
  const prov = unwrapFixture(
    'proveedor',
    await tenant.serviceRole
      .from('proveedor')
      .insert({
        id_tenant: tenant.tenantId,
        nombre: withScopedTenant('prov'),
        tipo: 'mayorista',
      })
      .select('id_proveedor')
      .single(),
  )
  return { idCategoria: cat.id_categoria as string, idProveedor: prov.id_proveedor as string }
}

describe.skipIf(!hasTestDb)('Etapa 3b — Altas atómicas (REQ-ALTA-01…05)', () => {
  // ─── REQ-ALTA-01: sp_crear_ingreso_completo ──────────────────────

  test('REQ-ALTA-01: línea nueva válida + línea con producto inexistente → 0 ingresos y 0 productos', async () => {
    const tenant = await createTenantWithUser('alta01_rb')
    const client = await signInAs(tenant)
    const { idCategoria, idProveedor } = await crearBaseInventario(tenant)

    const { count: ingAntes } = await tenant.serviceRole
      .from('ingreso_mercaderia')
      .select('*', { count: 'exact', head: true })
      .eq('id_tenant', tenant.tenantId)
    const { count: prodAntes } = await tenant.serviceRole
      .from('producto')
      .select('*', { count: 'exact', head: true })
      .eq('id_tenant', tenant.tenantId)

    const { error } = await client.rpc('sp_crear_ingreso_completo', {
      p_id_proveedor: idProveedor,
      p_tipo_ingreso: 'compra',
      p_numero_remito: 'REM-RB-01',
      p_lineas: [
        {
          esNuevo: true,
          idProducto: null,
          idCategoria,
          nombre: 'Remera Nueva Rollback',
          costoUnitario: 1200,
          partes: [{ talle: 'M', cantidad: 3 }],
        },
        {
          esNuevo: false,
          idProducto: randomUUID(),
          idCategoria: null,
          nombre: 'Producto Inexistente',
          costoUnitario: 500,
          partes: [{ talle: null, cantidad: 1 }],
        },
      ],
    })

    expect(error?.message).toContain('producto-not-found')

    const { count: ingDespues } = await tenant.serviceRole
      .from('ingreso_mercaderia')
      .select('*', { count: 'exact', head: true })
      .eq('id_tenant', tenant.tenantId)
    const { count: prodDespues } = await tenant.serviceRole
      .from('producto')
      .select('*', { count: 'exact', head: true })
      .eq('id_tenant', tenant.tenantId)

    expect(ingDespues).toBe(ingAntes)
    expect(prodDespues).toBe(prodAntes)
  })

  test('REQ-ALTA-01: feliz con ítems y costos, y remito duplicado rechazado', async () => {
    const tenant = await createTenantWithUser('alta01_ok')
    const client = await signInAs(tenant)
    const { idCategoria, idProveedor } = await crearBaseInventario(tenant)

    const { data, error } = await client.rpc('sp_crear_ingreso_completo', {
      p_id_proveedor: idProveedor,
      p_tipo_ingreso: 'compra',
      p_numero_remito: 'REM-OK-01',
      p_lineas: [
        {
          esNuevo: true,
          idProducto: null,
          idCategoria,
          nombre: 'Campera Feliz',
          costoUnitario: 4500,
          partes: [{ talle: 'L', cantidad: 4 }],
        },
      ],
    })

    expect(error).toBeNull()
    const res = data as { id_ingreso: string; items_generados: number }
    expect(res.id_ingreso).toBeTruthy()
    expect(res.items_generados).toBe(4)

    const { data: items } = await tenant.serviceRole
      .from('item_producto')
      .select('id_item')
      .eq('id_ingreso', res.id_ingreso)
    expect(items?.length).toBe(4)

    const itemIds = (items ?? []).map((i) => i.id_item)
    const { count: costosCount } = await tenant.serviceRole
      .from('item_costo')
      .select('*', { count: 'exact', head: true })
      .in('id_item', itemIds)
    expect(costosCount).toBe(4)

    // Remito duplicado para el mismo proveedor
    const { error: dupErr } = await client.rpc('sp_crear_ingreso_completo', {
      p_id_proveedor: idProveedor,
      p_tipo_ingreso: 'compra',
      p_numero_remito: 'REM-OK-01',
      p_lineas: [
        {
          esNuevo: true,
          idProducto: null,
          idCategoria,
          nombre: 'Otra Remera',
          costoUnitario: 1000,
          partes: [{ talle: 'S', cantidad: 1 }],
        },
      ],
    })
    expect(dupErr?.message).toContain('remito-duplicado: REM-OK-01')
  })

  test('REQ-ALTA-01: dos agregar a ingreso en paralelo → partes 2 y 3', async () => {
    const tenant = await createTenantWithUser('alta01_par')
    const client = await signInAs(tenant)
    const { idCategoria, idProveedor } = await crearBaseInventario(tenant)

    const { data: origenData, error: origenErr } = await client.rpc('sp_crear_ingreso_completo', {
      p_id_proveedor: idProveedor,
      p_tipo_ingreso: 'compra',
      p_numero_remito: 'FAC-PAR-01',
      p_lineas: [
        {
          esNuevo: true,
          idProducto: null,
          idCategoria,
          nombre: 'Base',
          costoUnitario: 1000,
          partes: [{ talle: 'S', cantidad: 1 }],
        },
      ],
    })
    expect(origenErr).toBeNull()
    const idOrigen = (origenData as { id_ingreso: string }).id_ingreso

    const [r1, r2] = await Promise.all([
      client.rpc('sp_crear_ingreso_completo', {
        p_id_proveedor: null,
        p_tipo_ingreso: 'compra',
        p_agregar_a_ingreso: idOrigen,
        p_lineas: [
          {
            esNuevo: true,
            idProducto: null,
            idCategoria,
            nombre: 'Parte A',
            costoUnitario: 1000,
            partes: [{ talle: 'M', cantidad: 1 }],
          },
        ],
      }),
      client.rpc('sp_crear_ingreso_completo', {
        p_id_proveedor: null,
        p_tipo_ingreso: 'compra',
        p_agregar_a_ingreso: idOrigen,
        p_lineas: [
          {
            esNuevo: true,
            idProducto: null,
            idCategoria,
            nombre: 'Parte B',
            costoUnitario: 1000,
            partes: [{ talle: 'L', cantidad: 1 }],
          },
        ],
      }),
    ])

    expect(r1.error).toBeNull()
    expect(r2.error).toBeNull()

    const { data: partes } = await tenant.serviceRole
      .from('ingreso_mercaderia')
      .select('numero_parte')
      .eq('id_tenant', tenant.tenantId)
      .eq('numero_remito', 'FAC-PAR-01')
      .order('numero_parte', { ascending: true })

    expect((partes ?? []).map((p) => p.numero_parte)).toEqual([1, 2, 3])
  })

  test('REQ-ALTA-01: agregar a un ingreso rechaza orígenes que no admiten otra parte', async () => {
    const tenant = await createTenantWithUser('alta01_origen')
    const otro = await createTenantWithUser('alta01_origen_b')
    const client = await signInAs(tenant)
    const { idCategoria, idProveedor } = await crearBaseInventario(tenant)
    const { idProveedor: provOtro } = await crearBaseInventario(otro)

    const crearOrigen = async (
      duenio: typeof tenant,
      proveedor: string,
      campos: Record<string, unknown>,
    ) =>
      unwrapFixture(
        'ingreso origen',
        await tenant.serviceRole
          .from('ingreso_mercaderia')
          .insert({
            id_tenant: duenio.tenantId,
            id_proveedor: proveedor,
            tipo_ingreso: 'compra',
            confirmado: true,
            ...campos,
          })
          .select('id_ingreso')
          .single(),
      ).id_ingreso as string

    const casos: Array<[string, string]> = [
      [
        await crearOrigen(tenant, idProveedor, { numero_remito: 'ORI-BORR', confirmado: false }),
        'ingreso-no-confirmado',
      ],
      [
        await crearOrigen(tenant, idProveedor, {
          numero_remito: 'ORI-CANC',
          cancelado_at: new Date().toISOString(),
        }),
        'ingreso-ya-cancelado',
      ],
      [await crearOrigen(tenant, idProveedor, { numero_remito: null }), 'ingreso-sin-remito'],
      [randomUUID(), 'ingreso-not-found'],
      [await crearOrigen(otro, provOtro, { numero_remito: 'ORI-OTRO' }), 'ingreso-not-found'],
    ]

    const contar = async () =>
      (
        await tenant.serviceRole
          .from('ingreso_mercaderia')
          .select('*', { count: 'exact', head: true })
          .eq('id_tenant', tenant.tenantId)
      ).count
    const antes = await contar()

    for (const [idOrigen, slug] of casos) {
      const { error } = await client.rpc('sp_crear_ingreso_completo', {
        p_agregar_a_ingreso: idOrigen,
        p_lineas: [lineaNueva(idCategoria)],
      })
      expect(error?.message).toBe(slug)
    }
    expect(await contar()).toBe(antes)
  }, 20_000)

  test('REQ-ALTA-01: consignación sin proveedor → proveedor-requerido, en alta nueva y al agregar', async () => {
    const tenant = await createTenantWithUser('alta01_consig')
    await habilitarPaqueteConsignacion(tenant)
    const client = await signInAs(tenant)
    const { idCategoria } = await crearBaseInventario(tenant)

    const { error: eNueva } = await client.rpc('sp_crear_ingreso_completo', {
      p_id_proveedor: null,
      p_tipo_ingreso: 'consignacion',
      p_lineas: [lineaNueva(idCategoria)],
    })
    expect(eNueva?.message).toBe('proveedor-requerido')

    const origen = unwrapFixture(
      'consignación sin proveedor',
      await tenant.serviceRole
        .from('ingreso_mercaderia')
        .insert({
          id_tenant: tenant.tenantId,
          id_proveedor: null,
          tipo_ingreso: 'consignacion',
          numero_remito: 'CONSIG-VIEJA',
          confirmado: true,
        })
        .select('id_ingreso')
        .single(),
    )
    const { error: eAgregar } = await client.rpc('sp_crear_ingreso_completo', {
      p_agregar_a_ingreso: origen.id_ingreso,
      p_lineas: [lineaNueva(idCategoria)],
    })
    expect(eAgregar?.message).toBe('proveedor-requerido')
  }, 20_000)

  test('REQ-ALTA-01: proveedor de otro tenant → proveedor-not-found', async () => {
    const tenantA = await createTenantWithUser('alta01_ta')
    const tenantB = await createTenantWithUser('alta01_tb')
    const clientA = await signInAs(tenantA)
    const { idCategoria } = await crearBaseInventario(tenantA)
    const { idProveedor: provB } = await crearBaseInventario(tenantB)

    const { error } = await clientA.rpc('sp_crear_ingreso_completo', {
      p_id_proveedor: provB,
      p_tipo_ingreso: 'compra',
      p_lineas: [
        {
          esNuevo: true,
          idProducto: null,
          idCategoria,
          nombre: 'Remera',
          costoUnitario: 1000,
          partes: [{ talle: 'S', cantidad: 1 }],
        },
      ],
    })
    expect(error?.message).toContain('proveedor-not-found')
  })

  // Pocas líneas grandes y muchas chicas: cada producto nuevo cuesta más que una unidad.
  // No llega a 500 productos × 1: con toda la suite compitiendo por la base mide la máquina.
  test.each([
    [10, MAX_UNIDADES_OPERACION / 10],
    [100, MAX_UNIDADES_OPERACION / 100],
  ])(
    'REQ-ALTA-01 volumen: %i productos nuevos × %i unidades entran holgados en el límite de 8s',
    async (productos, unidades) => {
      const tenant = await createTenantWithUser('alta01_vol')
      const client = await signInAs(tenant)
      const { idCategoria, idProveedor } = await crearBaseInventario(tenant)

      const t0 = performance.now()
      const { data, error } = await client.rpc('sp_crear_ingreso_completo', {
        p_id_proveedor: idProveedor,
        p_tipo_ingreso: 'compra',
        p_numero_remito: 'REM-VOL',
        p_lineas: Array.from({ length: productos }, (_, i) => ({
          ...lineaNueva(idCategoria),
          nombre: `Producto Vol ${i + 1}`,
          partes: [{ talle: 'M', cantidad: unidades }],
        })),
      })
      const elapsedMs = performance.now() - t0

      expect(error).toBeNull()
      expect((data as { items_generados: number }).items_generados).toBe(MAX_UNIDADES_OPERACION)
      expect(elapsedMs).toBeLessThan(6000)
    },
    // El límite por defecto (5 s) cortaría el test antes de poder medir.
    30_000,
  )

  // ─── REQ-ALTA-02: sp_crear_producto_completo ─────────────────────

  test('REQ-ALTA-02: falla al cargar stock (cantidad 0 con proveedor) → producto no existe', async () => {
    const tenant = await createTenantWithUser('alta02_rb')
    const client = await signInAs(tenant)
    const { idCategoria, idProveedor } = await crearBaseInventario(tenant)

    const { count: prodAntes } = await tenant.serviceRole
      .from('producto')
      .select('*', { count: 'exact', head: true })
      .eq('id_tenant', tenant.tenantId)

    const { error } = await client.rpc('sp_crear_producto_completo', {
      p_id_categoria: idCategoria,
      p_nombre: 'Producto Rollback',
      p_costo_inicial: 1500,
      p_id_proveedor: idProveedor,
      p_tipo_ingreso: 'compra',
      p_stock: [{ talle: 'M', cantidad: 0 }],
    })
    expect(error?.message).toContain('cantidad-invalida')

    const { count: prodDespues } = await tenant.serviceRole
      .from('producto')
      .select('*', { count: 'exact', head: true })
      .eq('id_tenant', tenant.tenantId)
    expect(prodDespues).toBe(prodAntes)
  })

  test('REQ-ALTA-02: feliz por ambas vías (con proveedor y stock directo) en ARS y USD', async () => {
    const tenant = await createTenantWithUser('alta02_ok')
    const client = await signInAs(tenant)
    const { idCategoria, idProveedor } = await crearBaseInventario(tenant)

    // Vía 1: con proveedor en ARS
    const { data: d1, error: e1 } = await client.rpc('sp_crear_producto_completo', {
      p_id_categoria: idCategoria,
      p_nombre: 'Prod Con Prov ARS',
      p_costo_inicial: 2500,
      p_moneda: 'ARS',
      p_id_proveedor: idProveedor,
      p_tipo_ingreso: 'compra',
      p_stock: [{ talle: 'S', cantidad: 3 }],
    })
    expect(e1).toBeNull()
    expect((d1 as { items_creados: number }).items_creados).toBe(3)

    // Vía 2: sin proveedor (stock directo) en USD
    const { data: d2, error: e2 } = await client.rpc('sp_crear_producto_completo', {
      p_id_categoria: idCategoria,
      p_nombre: 'Prod Directo USD',
      p_costo_inicial: 150000,
      p_moneda: 'USD',
      p_costo_original_usd: 100,
      p_cotizacion_aplicada: 1500,
      p_cotizacion_fecha_valor: '2026-11-04',
      p_id_proveedor: null,
      p_stock: [{ talle: 'L', cantidad: 2 }],
    })
    expect(e2).toBeNull()
    const r2 = d2 as { id_producto: string; items_creados: number }
    expect(r2.items_creados).toBe(2)

    const { data: costo } = await tenant.serviceRole
      .from('costo_producto')
      .select('costo, moneda, costo_original_usd')
      .eq('id_producto', r2.id_producto)
      .is('vigente_hasta', null)
      .single()
    expect(Number(costo?.costo)).toBe(150000)
    expect(costo?.moneda).toBe('USD')
    expect(Number(costo?.costo_original_usd)).toBe(100)
  })

  // ─── REQ-ALTA-03: sp_crear_cuenta_destino ────────────────────────

  test('REQ-ALTA-03: dos aranceles del mismo medio → no existe la cuenta; feliz usa fn_hoy_tenant()', async () => {
    const tenant = await createTenantWithUser('alta03')
    const client = await signInAs(tenant)

    const { count: ctaAntes } = await tenant.serviceRole
      .from('cuenta_destino')
      .select('*', { count: 'exact', head: true })
      .eq('id_tenant', tenant.tenantId)

    const { error: dupErr } = await client.rpc('sp_crear_cuenta_destino', {
      p_nombre: 'Cuenta Fallida',
      p_tipo: 'banco',
      p_aranceles: [
        { medio: 'tarjeta_debito', arancelPct: 2, ivaArancelPct: 21, diasAcreditacion: 1 },
        { medio: 'tarjeta_debito', arancelPct: 3, ivaArancelPct: 21, diasAcreditacion: 2 },
      ],
    })
    expect(dupErr?.message).toContain('arancel_cobro_vigente_uk')

    const { count: ctaDespues } = await tenant.serviceRole
      .from('cuenta_destino')
      .select('*', { count: 'exact', head: true })
      .eq('id_tenant', tenant.tenantId)
    expect(ctaDespues).toBe(ctaAntes)

    // Feliz
    const { data: idCuenta, error: okErr } = await client.rpc('sp_crear_cuenta_destino', {
      p_nombre: 'Cuenta Feliz',
      p_tipo: 'billetera_virtual',
      p_ret_iva_pct: 1.5,
      p_aranceles: [
        { medio: 'tarjeta_credito', arancelPct: 4.5, ivaArancelPct: 21, diasAcreditacion: 14 },
      ],
    })
    expect(okErr).toBeNull()
    expect(idCuenta).toBeTruthy()

    const { data: hoy } = await client.rpc('fn_hoy_tenant')
    const { data: aranceles } = await tenant.serviceRole
      .from('arancel_cobro')
      .select('medio, cuotas, vigente_desde')
      .eq('id_cuenta_destino', idCuenta as string)
    expect(aranceles).toHaveLength(1)
    expect(aranceles?.[0]?.cuotas).toBeNull()
    expect(aranceles?.[0]?.vigente_desde).toBe(hoy)
  })

  // ─── REQ-ALTA-04: sp_marcar_cuenta_predeterminada ───────────────

  test('REQ-ALTA-04: id de otro tenant → cuenta-not-found sin tocar predeterminada; feliz deja 1', async () => {
    const tenantA = await createTenantWithUser('alta04_ta')
    const tenantB = await createTenantWithUser('alta04_tb')
    const clientA = await signInAs(tenantA)
    const clientB = await signInAs(tenantB)

    const { data: c1 } = await clientA.rpc('sp_crear_cuenta_destino', {
      p_nombre: 'Caja A1',
      p_tipo: 'efectivo',
    })
    const { data: c2 } = await clientA.rpc('sp_crear_cuenta_destino', {
      p_nombre: 'Banco A2',
      p_tipo: 'banco',
    })
    const { data: cB } = await clientB.rpc('sp_crear_cuenta_destino', {
      p_nombre: 'Caja B1',
      p_tipo: 'efectivo',
    })

    expect((await clientA.rpc('sp_marcar_cuenta_predeterminada', { p_id: c1 })).error).toBeNull()

    // Intentar marcar cuenta de tenantB desde tenantA
    const { error: crossErr } = await clientA.rpc('sp_marcar_cuenta_predeterminada', {
      p_id: cB,
    })
    expect(crossErr?.message).toContain('cuenta-not-found')

    // c1 sigue siendo la predeterminada
    const { data: predsAntes } = await tenantA.serviceRole
      .from('cuenta_destino')
      .select('id_cuenta_destino')
      .eq('id_tenant', tenantA.tenantId)
      .eq('es_predeterminada', true)
    expect(predsAntes?.map((r) => r.id_cuenta_destino)).toEqual([c1])

    // Feliz: cambiar a c2
    expect((await clientA.rpc('sp_marcar_cuenta_predeterminada', { p_id: c2 })).error).toBeNull()
    const { data: predsDespues } = await tenantA.serviceRole
      .from('cuenta_destino')
      .select('id_cuenta_destino')
      .eq('id_tenant', tenantA.tenantId)
      .eq('es_predeterminada', true)
    expect(predsDespues?.map((r) => r.id_cuenta_destino)).toEqual([c2])
  })

  // ─── REQ-ALTA-05: revendedoras + descarte ────────────────────────

  test('REQ-ALTA-05: rol con crear sin editar + comisión → no-permission y 0 revendedores', async () => {
    const tenant = await createTenantWithUser('alta05_perm')
    await setModulo(tenant, 'revendedoras', true)
    const soloCrear = await crearUsuarioConRol(tenant, 'rev_crear', {
      revendedoras: ['ver', 'crear'],
    })

    const { count: antes } = await tenant.serviceRole
      .from('revendedora')
      .select('*', { count: 'exact', head: true })
      .eq('id_tenant', tenant.tenantId)

    const { error } = await soloCrear.rpc('sp_crear_revendedora_con_comision', {
      p_nombre: 'Ana',
      p_apellido: 'SinEditar',
      p_porcentaje_fijo: 15,
    })
    expect(error?.message).toContain('no-permission')

    const { count: despues } = await tenant.serviceRole
      .from('revendedora')
      .select('*', { count: 'exact', head: true })
      .eq('id_tenant', tenant.tenantId)
    expect(despues).toBe(antes)
  })

  test('REQ-ALTA-05: descarte feliz, con acceso y con consignación', async () => {
    const tenant = await createTenantWithUser('alta05_desc')
    await setModulo(tenant, 'revendedoras', true)
    const client = await signInAs(tenant)

    // 1. Descarte feliz (con comisión propia que cascadea)
    const { data: revId, error: eCrear } = await client.rpc('sp_crear_revendedora_con_comision', {
      p_nombre: 'Lucia',
      p_apellido: 'Descartable',
      p_porcentaje_fijo: 12,
    })
    expect(eCrear).toBeNull()

    const { error: eDesc } = await client.rpc('sp_descartar_alta_revendedora', { p_id: revId })
    expect(eDesc).toBeNull()

    const { data: revGone } = await tenant.serviceRole
      .from('revendedora')
      .select('id_revendedora')
      .eq('id_revendedora', revId as string)
      .maybeSingle()
    expect(revGone).toBeNull()

    // 2. Descarte con acceso (id_usuario != null) → acceso-duplicado
    const revConAcceso = await crearRevendedoraConAcceso(tenant, 'rev_acceso')
    const { error: eAcc } = await client.rpc('sp_descartar_alta_revendedora', {
      p_id: revConAcceso.idRevendedora,
    })
    expect(eAcc?.message).toContain('acceso-duplicado')

    // 3. Descarte con consignación → revendedora-con-movimientos
    const { data: revMovId } = await client.rpc('sp_crear_revendedora_con_comision', {
      p_nombre: 'Con',
      p_apellido: 'Consignacion',
    })
    unwrapFixture(
      'consignacion revendedora',
      await tenant.serviceRole
        .from('consignacion_revendedora')
        .insert({
          id_tenant: tenant.tenantId,
          id_revendedora: revMovId as string,
          estado: 'abierta',
        })
        .select('id_consignacion_revendedora')
        .single(),
    )
    const { error: eMov } = await client.rpc('sp_descartar_alta_revendedora', { p_id: revMovId })
    expect(eMov?.message).toContain('revendedora-con-movimientos')
  })

  // ─── Matriz transversal: sin permiso, revendedora, otro tenant, módulo apagado ──

  test('Matriz: sin permiso, revendedora, otro tenant y módulo apagado', async () => {
    const tenant = await createTenantWithUser('matriz_t1')
    const otro = await createTenantWithUser('matriz_t2')
    await setModulo(tenant, 'revendedoras', true)
    await setModulo(tenant, 'consignaciones', false)
    await setModulo(tenant, 'rendiciones', false)

    const sinPermiso = await crearUsuarioConRol(tenant, 'sin_perm', {})
    const revendedora = await signInAs(await crearRevendedoraConAcceso(tenant, 'rev_sesion'))
    const admin = await signInAs(tenant)
    const { idCategoria, idProveedor } = await crearBaseInventario(tenant)

    // Sin permiso → no-permission en todas
    for (const call of [
      sinPermiso.rpc('sp_crear_ingreso_completo', { p_lineas: [] }),
      sinPermiso.rpc('sp_crear_producto_completo', { p_id_categoria: idCategoria, p_nombre: 'X' }),
      sinPermiso.rpc('sp_crear_cuenta_destino', { p_nombre: 'X', p_tipo: 'efectivo' }),
      sinPermiso.rpc('sp_marcar_cuenta_predeterminada', { p_id: randomUUID() }),
      sinPermiso.rpc('sp_crear_revendedora_con_comision', { p_nombre: 'A', p_apellido: 'B' }),
      sinPermiso.rpc('sp_descartar_alta_revendedora', { p_id: randomUUID() }),
    ]) {
      const { error } = await call
      expect(error?.message).toContain('no-permission')
    }

    // Revendedora → no-permission en todas
    for (const call of [
      revendedora.rpc('sp_crear_ingreso_completo', { p_lineas: [] }),
      revendedora.rpc('sp_crear_producto_completo', { p_id_categoria: idCategoria, p_nombre: 'X' }),
      revendedora.rpc('sp_crear_cuenta_destino', { p_nombre: 'X', p_tipo: 'efectivo' }),
      revendedora.rpc('sp_marcar_cuenta_predeterminada', { p_id: randomUUID() }),
      revendedora.rpc('sp_crear_revendedora_con_comision', { p_nombre: 'A', p_apellido: 'B' }),
      revendedora.rpc('sp_descartar_alta_revendedora', { p_id: randomUUID() }),
    ]) {
      const { error } = await call
      expect(error?.message).toContain('no-permission')
    }

    // Módulo consignaciones/rendiciones apagado → module-disabled en 01 y 02
    const { error: eMod1 } = await admin.rpc('sp_crear_ingreso_completo', {
      p_id_proveedor: idProveedor,
      p_tipo_ingreso: 'consignacion',
      p_lineas: [
        {
          esNuevo: true,
          idProducto: null,
          idCategoria,
          nombre: 'Consig',
          partes: [{ talle: 'S', cantidad: 1 }],
        },
      ],
    })
    expect(eMod1?.message).toContain('module-disabled')

    const { error: eMod2 } = await admin.rpc('sp_crear_producto_completo', {
      p_id_categoria: idCategoria,
      p_nombre: 'Prod Consig',
      p_id_proveedor: idProveedor,
      p_tipo_ingreso: 'consignacion',
      p_stock: [{ talle: 'S', cantidad: 1 }],
    })
    expect(eMod2?.message).toContain('module-disabled')

    // Módulo revendedoras apagado → modulo-revendedoras-deshabilitado en 05
    await setModulo(tenant, 'revendedoras', false)
    const { error: eMod5a } = await admin.rpc('sp_crear_revendedora_con_comision', {
      p_nombre: 'A',
      p_apellido: 'B',
    })
    expect(eMod5a?.message).toContain('modulo-revendedoras-deshabilitado')

    const { error: eMod5b } = await admin.rpc('sp_descartar_alta_revendedora', {
      p_id: randomUUID(),
    })
    expect(eMod5b?.message).toContain('modulo-revendedoras-deshabilitado')

    // Otro tenant en sp_descartar_alta_revendedora → revendedora-not-found
    await setModulo(tenant, 'revendedoras', true)
    await setModulo(otro, 'revendedoras', true)
    const clientOtro = await signInAs(otro)
    const { data: revOtro } = await clientOtro.rpc('sp_crear_revendedora_con_comision', {
      p_nombre: 'Otro',
      p_apellido: 'Tenant',
    })
    const { error: eOtro } = await admin.rpc('sp_descartar_alta_revendedora', { p_id: revOtro })
    expect(eOtro?.message).toContain('revendedora-not-found')
  }, 20_000)
})
