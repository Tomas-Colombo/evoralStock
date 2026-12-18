import { describe, expect, it } from 'vitest'
import { createServiceRoleTestClient } from '@/lib/dal/supabase-test'
import { convertirUsdEnArs } from '@/lib/cotizacion/convertir'
import {
  createTenantWithUser,
  hasTestDb,
  signInAs,
  unwrapFixture,
  withScopedTenant,
  type TenantFixture,
} from './_helpers'
import { habilitarPaqueteConsignacion } from './_fixtures-ventas'

describe.skipIf(!hasTestDb)('Slice 1 — Corrección de costo de línea de ingreso (REQ-CORR-02/03/04/07 + Golden)', () => {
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

  async function setupBase(prefix: string) {
    const fixture = await createTenantWithUser(withScopedTenant(prefix))
    const authAdmin = await signInAs(fixture)
    await habilitarPaqueteConsignacion(fixture)

    const cuenta = unwrapFixture(
      'cuenta_destino insert',
      await serviceRole
        .from('cuenta_destino')
        .insert({
          id_tenant: fixture.tenantId,
          nombre: 'Caja Principal',
          tipo: 'efectivo',
          activo: true,
          es_predeterminada: true,
        })
        .select('id_cuenta_destino')
        .single(),
    )

    const categoria = unwrapFixture(
      'categoria insert',
      await serviceRole
        .from('categoria')
        .insert({ id_tenant: fixture.tenantId, nombre: 'Indumentaria', talles: ['S', 'M', 'L'] })
        .select('id_categoria')
        .single(),
    )

    // Regla de margen 200% sobre costo (precio = costo * 3)
    const { error: errRegla } = await authAdmin.rpc('sp_create_regla_precio', {
      p_nombre: 'Margen 200%',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 2.0,
      p_alcance: 'global',
    })
    expect(errRegla).toBeNull()

    const provP1 = unwrapFixture(
      'proveedor P1 insert',
      await serviceRole
        .from('proveedor')
        .insert({ id_tenant: fixture.tenantId, nombre: 'Proveedor P1', tipo: 'consignatario' })
        .select('id_proveedor')
        .single(),
    )

    const provP2 = unwrapFixture(
      'proveedor P2 insert',
      await serviceRole
        .from('proveedor')
        .insert({ id_tenant: fixture.tenantId, nombre: 'Proveedor P2', tipo: 'consignatario' })
        .select('id_proveedor')
        .single(),
    )

    const provCompra = unwrapFixture(
      'proveedor compra insert',
      await serviceRole
        .from('proveedor')
        .insert({ id_tenant: fixture.tenantId, nombre: 'Proveedor Compra', tipo: 'mayorista' })
        .select('id_proveedor')
        .single(),
    )

    return {
      ...fixture,
      authAdmin,
      idCuenta: cuenta.id_cuenta_destino as string,
      idCategoria: categoria.id_categoria as string,
      idProvP1: provP1.id_proveedor as string,
      idProvP2: provP2.id_proveedor as string,
      idProvCompra: provCompra.id_proveedor as string,
    }
  }

  async function crearIngresoConfirmado(opts: {
    tenantId: string
    authAdmin: Awaited<ReturnType<typeof signInAs>>
    idProducto: string
    idProveedor: string
    tipoIngreso: 'compra' | 'consignacion'
    cantidad: number
    costoUnitario: number | null
    fecha?: string
    usd?: { costoOriginalUsd: number; cotizacionAplicada: number; cotizacionFechaValor: string }
    confirmar?: boolean
  }) {
    const ing = unwrapFixture(
      'ingreso insert',
      await serviceRole
        .from('ingreso_mercaderia')
        .insert({
          id_tenant: opts.tenantId,
          id_proveedor: opts.idProveedor,
          tipo_ingreso: opts.tipoIngreso,
          confirmado: false,
          ...(opts.fecha ? { fecha: opts.fecha } : {}),
        })
        .select('id_ingreso')
        .single(),
    )

    const det = unwrapFixture(
      'detalle insert',
      await serviceRole
        .from('ingreso_mercaderia_detalle')
        .insert({
          id_tenant: opts.tenantId,
          id_ingreso: ing.id_ingreso,
          id_producto: opts.idProducto,
          cantidad: opts.cantidad,
          talle: 'M',
        })
        .select('id_detalle')
        .single(),
    )

    if (opts.costoUnitario !== null) {
      unwrapFixture(
        'ingreso_detalle_costo insert',
        await serviceRole
          .from('ingreso_detalle_costo')
          .insert({
            id_detalle: det.id_detalle,
            id_tenant: opts.tenantId,
            costo_unitario: opts.costoUnitario,
            ...(opts.usd
              ? {
                  costo_original_usd: opts.usd.costoOriginalUsd,
                  cotizacion_aplicada: opts.usd.cotizacionAplicada,
                  cotizacion_fecha_valor: opts.usd.cotizacionFechaValor,
                }
              : {}),
          })
          .select('id_detalle')
          .single(),
      )
    }

    if (opts.confirmar !== false) {
      const { error: errConf } = await opts.authAdmin.rpc('sp_confirmar_ingreso', {
        p_id_ingreso: ing.id_ingreso,
      })
      expect(errConf, 'sp_confirmar_ingreso').toBeNull()
    }

    return { idIngreso: ing.id_ingreso as string, idDetalle: det.id_detalle as string }
  }

  describe('REQ-CORR-02 — Casos negativos N1…N8', () => {
    it('N1: operador sin cargar_costos o sin ver_costos → no-permission', async () => {
      const t = await setupBase('corr-n1')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto N1',
        p_sku: `SKU-N1-${Date.now()}`,
      })
      const { idDetalle } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: 1000,
      })

      const soloVer = await createClientWithPermisos(t, 'solo-ver', {
        inventario: ['ver', 'ver_costos'],
      })
      const r1 = await soloVer.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: idDetalle,
        p_costo: 900,
      })
      expect(r1.error?.message).toContain('no-permission')

      const soloCargar = await createClientWithPermisos(t, 'solo-cargar', {
        inventario: ['ver', 'cargar_costos'],
      })
      const r2 = await soloCargar.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: idDetalle,
        p_costo: 900,
      })
      expect(r2.error?.message).toContain('no-permission')
    })

    it('N2: línea de otro tenant → ingreso-detalle-not-found', async () => {
      const tA = await setupBase('corr-n2-a')
      const tB = await setupBase('corr-n2-b')
      const { data: idProdA } = await tA.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: tA.idCategoria,
        p_nombre: 'Producto A',
        p_sku: `SKU-N2-${Date.now()}`,
      })
      const { idDetalle } = await crearIngresoConfirmado({
        tenantId: tA.tenantId,
        authAdmin: tA.authAdmin,
        idProducto: idProdA,
        idProveedor: tA.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: 1000,
      })

      const res = await tB.authAdmin.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: idDetalle,
        p_costo: 800,
      })
      expect(res.error?.message).toContain('ingreso-detalle-not-found')
    })

    it('N3: ingreso en borrador → ingreso-no-confirmado', async () => {
      const t = await setupBase('corr-n3')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto N3',
        p_sku: `SKU-N3-${Date.now()}`,
      })
      const { idDetalle } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: 1000,
        confirmar: false,
      })

      const res = await t.authAdmin.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: idDetalle,
        p_costo: 800,
      })
      expect(res.error?.message).toContain('ingreso-no-confirmado')
    })

    it('N4: línea sin costo cargado → costo-pendiente', async () => {
      const t = await setupBase('corr-n4')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto N4',
        p_sku: `SKU-N4-${Date.now()}`,
      })
      const { idDetalle } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: null,
      })

      const res = await t.authAdmin.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: idDetalle,
        p_costo: 800,
      })
      expect(res.error?.message).toContain('costo-pendiente')
    })

    it('N5: costo ≤ 0 o nulo → costo-invalido; motivo > 200 → motivo-invalido; motivo vacío → null', async () => {
      const t = await setupBase('corr-n5')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto N5',
        p_sku: `SKU-N5-${Date.now()}`,
      })
      const { idDetalle } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: 1000,
      })

      const rZero = await t.authAdmin.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: idDetalle,
        p_costo: 0,
      })
      expect(rZero.error?.message).toContain('costo-invalido')

      const rNeg = await t.authAdmin.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: idDetalle,
        p_costo: -50,
      })
      expect(rNeg.error?.message).toContain('costo-invalido')

      const rNull = await t.authAdmin.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: idDetalle,
        p_costo: null,
      })
      expect(rNull.error?.message).toContain('costo-invalido')

      const rMotivo = await t.authAdmin.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: idDetalle,
        p_costo: 800,
        p_motivo: 'a'.repeat(201),
      })
      expect(rMotivo.error?.message).toContain('motivo-invalido')

      const rOk = await t.authAdmin.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: idDetalle,
        p_costo: 800,
        p_motivo: '   ',
      })
      expect(rOk.error).toBeNull()

      const { data: corr } = await serviceRole
        .from('ingreso_detalle_costo_correccion')
        .select('motivo')
        .eq('id_detalle', idDetalle)
        .single()
      expect(corr?.motivo).toBeNull()
    })

    it('N6: mismo costo que el vigente de la línea (original o corregido) → costo-sin-cambios', async () => {
      const t = await setupBase('corr-n6')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto N6',
        p_sku: `SKU-N6-${Date.now()}`,
      })
      const { idDetalle } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: 1000,
      })

      const rIgualOrig = await t.authAdmin.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: idDetalle,
        p_costo: 1000,
      })
      expect(rIgualOrig.error?.message).toContain('costo-sin-cambios')

      const rCorr1 = await t.authAdmin.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: idDetalle,
        p_costo: 850,
      })
      expect(rCorr1.error).toBeNull()

      const rIgualCorr = await t.authAdmin.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: idDetalle,
        p_costo: 850,
      })
      expect(rIgualCorr.error?.message).toContain('costo-sin-cambios')
    })

    it('N7: dos correcciones simultáneas de la misma línea se serializan y la segunda toma como anterior la primera', async () => {
      const t = await setupBase('corr-n7')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto N7',
        p_sku: `SKU-N7-${Date.now()}`,
      })
      const { idDetalle } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvP1,
        tipoIngreso: 'consignacion',
        cantidad: 2,
        costoUnitario: 1000,
      })

      const [res1, res2] = await Promise.all([
        t.authAdmin.rpc('sp_corregir_costo_ingreso_linea', {
          p_id_detalle: idDetalle,
          p_costo: 900,
          p_motivo: 'primera',
        }),
        t.authAdmin.rpc('sp_corregir_costo_ingreso_linea', {
          p_id_detalle: idDetalle,
          p_costo: 800,
          p_motivo: 'segunda',
        }),
      ])
      expect(res1.error).toBeNull()
      expect(res2.error).toBeNull()

      const { data: corrs } = await serviceRole
        .from('ingreso_detalle_costo_correccion')
        .select('costo_anterior, costo_nuevo, created_at')
        .eq('id_detalle', idDetalle)
        .order('created_at', { ascending: true })

      expect(corrs).toHaveLength(2)
      expect(Number(corrs![0].costo_anterior)).toBe(1000)
      expect(Number(corrs![1].costo_anterior)).toBe(Number(corrs![0].costo_nuevo))
    })

    it('N8: revendedora autenticada → no-permission', async () => {
      const t = await setupBase('corr-n8')
      const { data: modRev } = await serviceRole
        .from('modulo')
        .select('id_modulo')
        .eq('codigo', 'revendedoras')
        .single()
      await serviceRole.from('tenant_modulo').upsert({
        id_tenant: t.tenantId,
        id_modulo: modRev!.id_modulo,
        habilitado: true,
      })

      const rolRev = unwrapFixture(
        'rol revendedora',
        await serviceRole
          .from('rol')
          .insert({
            id_tenant: t.tenantId,
            nombre: 'Revendedora',
            permisos: { revendedoras: ['ver_propio', 'vender'] },
          })
          .select('id_rol')
          .single(),
      )

      const { data: idRev } = await t.authAdmin.rpc('sp_crear_revendedora', {
        p_nombre: 'Ana',
        p_apellido: 'Rev',
        p_email: 'ana_corr_n8@test.com',
      })

      const emailRev = `rev_n8_${Date.now()}@test.com`
      const { data: authRevUser } = await serviceRole.auth.admin.createUser({
        email: emailRev,
        password: 'Password123!',
        email_confirm: true,
      })
      await serviceRole.rpc('sp_enlazar_revendedora_usuario', {
        p_id_revendedora: idRev,
        p_id_usuario: authRevUser!.user!.id,
        p_id_tenant: t.tenantId,
        p_email: emailRev,
        p_nombre: 'Ana Rev',
        p_id_rol: rolRev.id_rol,
      })
      const authRev = await signInAs({ email: emailRev, password: 'Password123!' })

      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto N8',
        p_sku: `SKU-N8-${Date.now()}`,
      })
      const { idDetalle } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: 1000,
      })

      const res = await authRev.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: idDetalle,
        p_costo: 800,
      })
      expect(res.error?.message).toContain('no-permission')
    })
  })

  describe('REQ-CORR-03 — Línea más reciente vs posterior', () => {
    it('N1: existe una línea confirmada posterior del mismo producto → costo_producto no cambia', async () => {
      const t = await setupBase('corr-03-n1')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto 03 N1',
        p_sku: `SKU-03N1-${Date.now()}`,
      })

      const { idDetalle: det1 } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvP1,
        tipoIngreso: 'consignacion',
        cantidad: 2,
        costoUnitario: 1000,
        fecha: '2026-12-01T10:00:00Z',
      })

      await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvP2,
        tipoIngreso: 'consignacion',
        cantidad: 2,
        costoUnitario: 1500,
        fecha: '2026-12-05T10:00:00Z',
      })

      const res = await t.authAdmin.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: det1,
        p_costo: 800,
      })
      expect(res.error).toBeNull()
      expect(res.data.costo_producto_actualizado).toBe(false)

      const { data: cp } = await serviceRole
        .from('costo_producto')
        .select('costo')
        .eq('id_producto', idProd)
        .is('vigente_hasta', null)
        .single()
      expect(Number(cp?.costo)).toBe(1500)
    })
  })

  describe('REQ-CORR-04 — Inmutabilidad y visibilidad RLS', () => {
    it('N1: UPDATE o DELETE directo sobre ingreso_detalle_costo_correccion → correccion-inmutable', async () => {
      const t = await setupBase('corr-04-n1')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto 04 N1',
        p_sku: `SKU-04N1-${Date.now()}`,
      })
      const { idDetalle } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: 1000,
      })

      const rCorr = await t.authAdmin.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: idDetalle,
        p_costo: 800,
      })
      expect(rCorr.error).toBeNull()
      const idCorreccion = rCorr.data.id_correccion as string

      const rUpd = await serviceRole
        .from('ingreso_detalle_costo_correccion')
        .update({ costo_nuevo: 500 })
        .eq('id_correccion', idCorreccion)
      expect(rUpd.error?.message).toContain('correccion-inmutable')

      const rDel = await serviceRole
        .from('ingreso_detalle_costo_correccion')
        .delete()
        .eq('id_correccion', idCorreccion)
      expect(rDel.error?.message).toContain('correccion-inmutable')
    })

    it('N2: operador sin ver_costos → 0 filas en ingreso_detalle_costo_correccion', async () => {
      const t = await setupBase('corr-04-n2')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto 04 N2',
        p_sku: `SKU-04N2-${Date.now()}`,
      })
      const { idDetalle } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: 1000,
      })

      const rCorr = await t.authAdmin.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: idDetalle,
        p_costo: 800,
      })
      expect(rCorr.error).toBeNull()

      const sinVerCostos = await createClientWithPermisos(t, 'sin-ver-costos', {
        inventario: ['ver', 'cargar_costos'],
      })
      const { data: rows, error } = await sinVerCostos
        .from('ingreso_detalle_costo_correccion')
        .select('*')
        .eq('id_detalle', idDetalle)
      expect(error).toBeNull()
      expect(rows).toEqual([])
    })
  })

  describe('REQ-CORR-07 — Moneda original y redondeo', () => {
    it('N1: costo en pesos → campos USD quedan nulos', async () => {
      const t = await setupBase('corr-07-n1')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto 07 N1',
        p_sku: `SKU-07N1-${Date.now()}`,
      })
      const { idDetalle } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: 1000,
      })

      const res = await t.authAdmin.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: idDetalle,
        p_costo: 900,
      })
      expect(res.error).toBeNull()

      const { data: corr } = await serviceRole
        .from('ingreso_detalle_costo_correccion')
        .select('*')
        .eq('id_correccion', res.data.id_correccion)
        .single()
      expect(corr?.moneda).toBe('ARS')
      expect(corr?.costo_anterior_usd).toBeNull()
      expect(corr?.costo_nuevo_usd).toBeNull()
      expect(corr?.cotizacion_aplicada).toBeNull()
    })

    it('N2: fila con costo_original_usd nulo aunque tenga cotizacion_aplicada → se corrige en pesos', async () => {
      const t = await setupBase('corr-07-n2')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto 07 N2',
        p_sku: `SKU-07N2-${Date.now()}`,
      })

      const ing = unwrapFixture(
        'ingreso',
        await serviceRole
          .from('ingreso_mercaderia')
          .insert({
            id_tenant: t.tenantId,
            id_proveedor: t.idProvCompra,
            tipo_ingreso: 'compra',
            confirmado: false,
          })
          .select('id_ingreso')
          .single(),
      )
      const det = unwrapFixture(
        'detalle',
        await serviceRole
          .from('ingreso_mercaderia_detalle')
          .insert({
            id_tenant: t.tenantId,
            id_ingreso: ing.id_ingreso,
            id_producto: idProd,
            cantidad: 2,
            talle: 'M',
          })
          .select('id_detalle')
          .single(),
      )
      await serviceRole.from('ingreso_detalle_costo').insert({
        id_detalle: det.id_detalle,
        id_tenant: t.tenantId,
        costo_unitario: 10000,
        costo_original_usd: null,
        cotizacion_aplicada: null,
      })
      const { error: errConf } = await t.authAdmin.rpc('sp_confirmar_ingreso', { p_id_ingreso: ing.id_ingreso })
      expect(errConf).toBeNull()

      const res = await t.authAdmin.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: det.id_detalle,
        p_costo: 9500,
      })
      expect(res.error).toBeNull()

      const { data: corr } = await serviceRole
        .from('ingreso_detalle_costo_correccion')
        .select('*')
        .eq('id_correccion', res.data.id_correccion)
        .single()
      expect(corr?.moneda).toBe('ARS')
      expect(Number(corr?.costo_nuevo)).toBe(9500)
      expect(corr?.costo_nuevo_usd).toBeNull()
    })

    it('N3: conversión USD→ARS redondea a 2 decimales igual que convertirUsdEnArs', async () => {
      const t = await setupBase('corr-07-n3')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto 07 N3',
        p_sku: `SKU-07N3-${Date.now()}`,
      })
      const cotizacion = 100.55
      const { idDetalle } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvP1,
        tipoIngreso: 'consignacion',
        cantidad: 2,
        costoUnitario: convertirUsdEnArs(12, cotizacion),
        usd: {
          costoOriginalUsd: 12,
          cotizacionAplicada: cotizacion,
          cotizacionFechaValor: '2026-12-17',
        },
      })

      const nuevoUsd = 10.05 // 10.05 * 100.55 = 1010.5275 → 1010.53
      const esperadoArs = convertirUsdEnArs(nuevoUsd, cotizacion)
      expect(esperadoArs).toBe(1010.53)

      const res = await t.authAdmin.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: idDetalle,
        p_costo: nuevoUsd,
      })
      expect(res.error).toBeNull()

      const { data: corr } = await serviceRole
        .from('ingreso_detalle_costo_correccion')
        .select('costo_nuevo, costo_nuevo_usd')
        .eq('id_correccion', res.data.id_correccion)
        .single()
      expect(Number(corr?.costo_nuevo_usd)).toBe(nuevoUsd)
      expect(Number(corr?.costo_nuevo)).toBe(esperadoArs)
    })
  })

  describe('Golden — G1, G2, G3, G5', () => {
    it('G1: Consignación de dos proveedores, se corrige una línea vieja (A)', async () => {
      const t = await setupBase('golden-g1')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Anillo plata',
        p_sku: `SKU-G1-${Date.now()}`,
      })

      // Paso 1: Ingreso A, consignación P1, 01/12: 5 u a $1.000
      const { idDetalle: detA } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvP1,
        tipoIngreso: 'consignacion',
        cantidad: 5,
        costoUnitario: 1000,
        fecha: '2026-12-01T10:00:00Z',
      })

      // Paso 2: Ingreso B, consignación P2, 05/12: 3 u a $1.000
      const { idDetalle: detB } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvP2,
        tipoIngreso: 'consignacion',
        cantidad: 3,
        costoUnitario: 1000,
        fecha: '2026-12-05T10:00:00Z',
      })

      // Aplicar precio inicial = $3.000
      await t.authAdmin.rpc('sp_recalcular_precio_venta', { p_id_producto: idProd })

      const { data: itemsA } = await serviceRole
        .from('item_producto')
        .select('id_item')
        .eq('id_ingreso_detalle', detA)
        .order('id_item')
      expect(itemsA).toHaveLength(5)

      // Paso 3: Se venden A1 y A2 a $3.000 c/u
      const { data: idVenta1, error: errV1 } = await t.authAdmin.rpc('sp_registrar_venta', {
        p_lineas: [
          { id_item: itemsA![0].id_item, descuentos: [] },
          { id_item: itemsA![1].id_item, descuentos: [] },
        ],
        p_forma_pago: 'efectivo',
        p_pagos: [{ medio: 'efectivo', id_cuenta_destino: t.idCuenta, monto: 6000 }],
      })
      expect(errV1).toBeNull()

      // Paso 4: Se corrige línea A a $800
      const resCorr = await t.authAdmin.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: detA,
        p_costo: 800,
        p_motivo: 'precio acordado con P1',
      })
      expect(resCorr.error).toBeNull()
      expect(resCorr.data).toMatchObject({
        unidades_actualizadas: 3,
        unidades_vendidas: 2,
        costo_producto_actualizado: false,
      })

      // Paso 5: Se vende A3 a $3.000
      const { data: idVenta2, error: errV2 } = await t.authAdmin.rpc('sp_registrar_venta', {
        p_lineas: [{ id_item: itemsA![2].id_item, descuentos: [] }],
        p_forma_pago: 'efectivo',
        p_pagos: [{ medio: 'efectivo', id_cuenta_destino: t.idCuenta, monto: 3000 }],
      })
      expect(errV2).toBeNull()

      // Verificar monto_proveedor y ganancia en detalle_venta_rendicion / detalle_venta_costo
      const { data: detV1 } = await serviceRole
        .from('detalle_venta')
        .select('detalle_venta_costo(costo_snapshot, monto_ganancia), detalle_venta_rendicion(monto_proveedor)')
        .eq('id_venta', idVenta1)
      expect(detV1).toHaveLength(2)
      for (const d of detV1!) {
        const c = Array.isArray(d.detalle_venta_costo) ? d.detalle_venta_costo[0] : d.detalle_venta_costo
        const r = Array.isArray(d.detalle_venta_rendicion) ? d.detalle_venta_rendicion[0] : d.detalle_venta_rendicion
        expect(Number((c as { costo_snapshot: number }).costo_snapshot)).toBe(1000)
        expect(Number((c as { monto_ganancia: number }).monto_ganancia)).toBe(2000)
        expect(Number((r as { monto_proveedor: number }).monto_proveedor)).toBe(1000)
      }

      const { data: detV2 } = await serviceRole
        .from('detalle_venta')
        .select('detalle_venta_costo(costo_snapshot, monto_ganancia), detalle_venta_rendicion(monto_proveedor)')
        .eq('id_venta', idVenta2)
        .single()
      const c2 = Array.isArray(detV2!.detalle_venta_costo) ? detV2!.detalle_venta_costo[0] : detV2!.detalle_venta_costo
      const r2 = Array.isArray(detV2!.detalle_venta_rendicion) ? detV2!.detalle_venta_rendicion[0] : detV2!.detalle_venta_rendicion
      expect(Number((c2 as { costo_snapshot: number }).costo_snapshot)).toBe(800)
      expect(Number((c2 as { monto_ganancia: number }).monto_ganancia)).toBe(2200)
      expect(Number((r2 as { monto_proveedor: number }).monto_proveedor)).toBe(800)

      // Stock consignado valuado tras paso 5: P1 = 2 * 800 = 1600, P2 = 3 * 1000 = 3000
      const { data: itemsP1 } = await serviceRole
        .from('item_producto')
        .select('estado_item, item_costo(costo_ingreso)')
        .eq('id_ingreso_detalle', detA)
        .neq('estado_item', 'vendido')
      expect(itemsP1).toHaveLength(2)
      const valP1 = itemsP1!.reduce((acc, it) => {
        const ic = Array.isArray(it.item_costo) ? it.item_costo[0] : it.item_costo
        return acc + Number((ic as { costo_ingreso: number }).costo_ingreso)
      }, 0)
      expect(valP1).toBe(1600)

      const { data: itemsP2 } = await serviceRole
        .from('item_producto')
        .select('estado_item, item_costo(costo_ingreso)')
        .eq('id_ingreso_detalle', detB)
        .neq('estado_item', 'vendido')
      expect(itemsP2).toHaveLength(3)
      const valP2 = itemsP2!.reduce((acc, it) => {
        const ic = Array.isArray(it.item_costo) ? it.item_costo[0] : it.item_costo
        return acc + Number((ic as { costo_ingreso: number }).costo_ingreso)
      }, 0)
      expect(valP2).toBe(3000)

      // costo_producto vigente sigue en 1000
      const { data: cp } = await serviceRole
        .from('costo_producto')
        .select('costo')
        .eq('id_producto', idProd)
        .is('vigente_hasta', null)
        .single()
      expect(Number(cp?.costo)).toBe(1000)
    })

    it('G2 y G3: Compra, línea más reciente se corrige (G2) y luego línea vieja tras nuevo ingreso (G3)', async () => {
      const t = await setupBase('golden-g2-g3')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Remera básica',
        p_sku: `SKU-G2-${Date.now()}`,
      })

      // G2 Paso 1: Ingreso C, compra, 10/12: 10 u a $5.000
      const { idDetalle: detC } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 10,
        costoUnitario: 5000,
        fecha: '2026-12-10T10:00:00Z',
      })
      await t.authAdmin.rpc('sp_recalcular_precio_venta', { p_id_producto: idProd })

      const { data: itemsC } = await serviceRole
        .from('item_producto')
        .select('id_item')
        .eq('id_ingreso_detalle', detC)
        .order('id_item')
      expect(itemsC).toHaveLength(10)

      // G2 Paso 2: Se venden 4 a $15.000 c/u
      const { data: idVenta, error: errV } = await t.authAdmin.rpc('sp_registrar_venta', {
        p_lineas: itemsC!.slice(0, 4).map((i) => ({ id_item: i.id_item, descuentos: [] })),
        p_forma_pago: 'efectivo',
        p_pagos: [{ medio: 'efectivo', id_cuenta_destino: t.idCuenta, monto: 60000 }],
      })
      expect(errV).toBeNull()

      // G2 Paso 3: Se corrige línea C a $4.000
      const resG2 = await t.authAdmin.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: detC,
        p_costo: 4000,
      })
      expect(resG2.error).toBeNull()
      expect(resG2.data).toMatchObject({
        unidades_actualizadas: 6,
        unidades_vendidas: 4,
        costo_producto_actualizado: true,
      })

      // Verificar costo_producto cerrada 5.000 y vigente 4.000
      const { data: cps } = await serviceRole
        .from('costo_producto')
        .select('costo, vigente_hasta')
        .eq('id_producto', idProd)
        .order('vigente_desde', { ascending: true })
      expect(cps).toHaveLength(2)
      expect(Number(cps![0].costo)).toBe(5000)
      expect(cps![0].vigente_hasta).not.toBeNull()
      expect(Number(cps![1].costo)).toBe(4000)
      expect(cps![1].vigente_hasta).toBeNull()

      // 6 unidades sin vender en 4.000
      const { data: sinVenderG2 } = await serviceRole
        .from('item_producto')
        .select('item_costo(costo_ingreso)')
        .eq('id_producto', idProd)
        .neq('estado_item', 'vendido')
      expect(sinVenderG2).toHaveLength(6)
      for (const it of sinVenderG2!) {
        const ic = Array.isArray(it.item_costo) ? it.item_costo[0] : it.item_costo
        expect(Number((ic as { costo_ingreso: number }).costo_ingreso)).toBe(4000)
      }

      // Ganancia de las 4 vendidas = 10.000 c/u
      const { data: detVend } = await serviceRole
        .from('detalle_venta')
        .select('detalle_venta_costo(costo_snapshot, monto_ganancia)')
        .eq('id_venta', idVenta)
      for (const d of detVend!) {
        const c = Array.isArray(d.detalle_venta_costo) ? d.detalle_venta_costo[0] : d.detalle_venta_costo
        expect(Number((c as { costo_snapshot: number }).costo_snapshot)).toBe(5000)
        expect(Number((c as { monto_ganancia: number }).monto_ganancia)).toBe(10000)
      }

      // precio_venta_desactualizado = true
      const { data: prodG2 } = await serviceRole
        .from('producto')
        .select('precio_venta_desactualizado, precio_venta')
        .eq('id_producto', idProd)
        .single()
      expect(prodG2?.precio_venta_desactualizado).toBe(true)
      expect(Number(prodG2?.precio_venta)).toBe(15000)

      // G3: Ingreso D, compra, 15/12: 5 u a $4.500
      await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 5,
        costoUnitario: 4500,
        fecha: '2026-12-15T10:00:00Z',
      })

      // Se corrige la línea vieja C a $4.200
      const resG3 = await t.authAdmin.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: detC,
        p_costo: 4200,
      })
      expect(resG3.error).toBeNull()
      expect(resG3.data).toMatchObject({
        unidades_actualizadas: 0,
        costo_producto_actualizado: false,
      })

      // 11 unidades sin vender siguen en 4.500
      const { data: sinVenderG3 } = await serviceRole
        .from('item_producto')
        .select('item_costo(costo_ingreso)')
        .eq('id_producto', idProd)
        .neq('estado_item', 'vendido')
      expect(sinVenderG3).toHaveLength(11)
      for (const it of sinVenderG3!) {
        const ic = Array.isArray(it.item_costo) ? it.item_costo[0] : it.item_costo
        expect(Number((ic as { costo_ingreso: number }).costo_ingreso)).toBe(4500)
      }

      // Registro de corrección sobre C: anterior 4.000, nuevo 4.200
      const { data: corrG3 } = await serviceRole
        .from('ingreso_detalle_costo_correccion')
        .select('costo_anterior, costo_nuevo')
        .eq('id_correccion', resG3.data.id_correccion)
        .single()
      expect(Number(corrG3?.costo_anterior)).toBe(4000)
      expect(Number(corrG3?.costo_nuevo)).toBe(4200)
    })

    it('G5: Costos en dólares — se corrige en dólares con cotización guardada, luego revaluación USD', async () => {
      const t = await setupBase('golden-g5')
      await t.authAdmin.rpc('sp_set_cotizacion_manual', { p_valor: 1000, p_ip: '127.0.0.1' })

      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Aros oro',
        p_sku: `SKU-G5-${Date.now()}`,
      })

      // Paso 1: Ingreso E, consignación, 4 u a US$ 10, cotización 1.000
      const { idDetalle: detE } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvP1,
        tipoIngreso: 'consignacion',
        cantidad: 4,
        costoUnitario: 10000,
        usd: {
          costoOriginalUsd: 10,
          cotizacionAplicada: 1000,
          cotizacionFechaValor: '2026-12-10',
        },
      })
      await t.authAdmin.rpc('sp_recalcular_precio_venta', { p_id_producto: idProd })

      // Paso 2: Se vende 1
      const { data: itemsE } = await serviceRole
        .from('item_producto')
        .select('id_item')
        .eq('id_ingreso_detalle', detE)
        .order('id_item')
      await t.authAdmin.rpc('sp_registrar_venta', {
        p_lineas: [{ id_item: itemsE![0].id_item, descuentos: [] }],
        p_forma_pago: 'efectivo',
        p_pagos: [{ medio: 'efectivo', id_cuenta_destino: t.idCuenta, monto: 30000 }],
      })

      // Sube cotización del día a 1.200 (no se debe usar al corregir)
      await t.authAdmin.rpc('sp_set_cotizacion_manual', { p_valor: 1200, p_ip: '127.0.0.1' })

      // Paso 3: Se corrige E a US$ 8 sin motivo
      const resG5 = await t.authAdmin.rpc('sp_corregir_costo_ingreso_linea', {
        p_id_detalle: detE,
        p_costo: 8,
      })
      expect(resG5.error).toBeNull()
      expect(resG5.data).toMatchObject({
        unidades_actualizadas: 3,
        unidades_vendidas: 1,
        costo_producto_actualizado: true,
      })

      const { data: corr } = await serviceRole
        .from('ingreso_detalle_costo_correccion')
        .select('*')
        .eq('id_correccion', resG5.data.id_correccion)
        .single()
      expect(corr?.moneda).toBe('USD')
      expect(Number(corr?.costo_anterior_usd)).toBe(10)
      expect(Number(corr?.costo_nuevo_usd)).toBe(8)
      expect(Number(corr?.costo_anterior)).toBe(10000)
      expect(Number(corr?.costo_nuevo)).toBe(8000)
      expect(Number(corr?.cotizacion_aplicada)).toBe(1000)
      expect(corr?.motivo).toBeNull()

      // 3 unidades sin vender en ARS 8.000
      const { data: sinVender } = await serviceRole
        .from('item_producto')
        .select('item_costo(costo_ingreso)')
        .eq('id_ingreso_detalle', detE)
        .neq('estado_item', 'vendido')
      expect(sinVender).toHaveLength(3)
      for (const it of sinVender!) {
        const ic = Array.isArray(it.item_costo) ? it.item_costo[0] : it.item_costo
        expect(Number((ic as { costo_ingreso: number }).costo_ingreso)).toBe(8000)
      }

      // costo_producto vigente: USD 8, cotizacion 1000, ARS 8.000
      const { data: cp1 } = await serviceRole
        .from('costo_producto')
        .select('moneda, costo, costo_original_usd, cotizacion_aplicada')
        .eq('id_producto', idProd)
        .is('vigente_hasta', null)
        .single()
      expect(cp1?.moneda).toBe('USD')
      expect(Number(cp1?.costo_original_usd)).toBe(8)
      expect(Number(cp1?.cotizacion_aplicada)).toBe(1000)
      expect(Number(cp1?.costo)).toBe(8000)

      // Revaluación USD posterior a 1.200 → costo_producto pasa a 9.600
      const resRev = await t.authAdmin.rpc('sp_revaluar_costos_usd_vigentes', { p_ip: '127.0.0.1' })
      expect(resRev.error).toBeNull()

      const { data: cp2 } = await serviceRole
        .from('costo_producto')
        .select('costo')
        .eq('id_producto', idProd)
        .is('vigente_hasta', null)
        .single()
      expect(Number(cp2?.costo)).toBe(9600)
    })
  })
})
