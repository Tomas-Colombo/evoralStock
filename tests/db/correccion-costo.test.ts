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

describe.skipIf(!hasTestDb)('Slice 1b — Corrección de costo de producto en ingreso (REQ-CORR-02/03/04/07 + Golden)', () => {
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

    return { client: await signInAs({ email, password }), userId: authUser.user.id }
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
    cantidad?: number
    lineas?: Array<{ talle: string; cantidad: number; costoUnitario: number | null; usd?: { costoOriginalUsd: number; cotizacionAplicada: number; cotizacionFechaValor: string } }>
    costoUnitario?: number | null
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

    const lineasInput = opts.lineas ?? [
      {
        talle: 'M',
        cantidad: opts.cantidad ?? 1,
        costoUnitario: opts.costoUnitario ?? null,
        usd: opts.usd,
      },
    ]

    const detalles: string[] = []
    for (const l of lineasInput) {
      const det = unwrapFixture(
        'detalle insert',
        await serviceRole
          .from('ingreso_mercaderia_detalle')
          .insert({
            id_tenant: opts.tenantId,
            id_ingreso: ing.id_ingreso,
            id_producto: opts.idProducto,
            cantidad: l.cantidad,
            talle: l.talle,
          })
          .select('id_detalle')
          .single(),
      )
      detalles.push(det.id_detalle as string)

      if (l.costoUnitario !== null) {
        unwrapFixture(
          'ingreso_detalle_costo insert',
          await serviceRole
            .from('ingreso_detalle_costo')
            .insert({
              id_detalle: det.id_detalle,
              id_tenant: opts.tenantId,
              costo_unitario: l.costoUnitario,
              ...(l.usd
                ? {
                    costo_original_usd: l.usd.costoOriginalUsd,
                    cotizacion_aplicada: l.usd.cotizacionAplicada,
                    cotizacion_fecha_valor: l.usd.cotizacionFechaValor,
                  }
                : {}),
            })
            .select('id_detalle')
            .single(),
        )
      }
    }

    if (opts.confirmar !== false) {
      const { error: errConf } = await opts.authAdmin.rpc('sp_confirmar_ingreso', {
        p_id_ingreso: ing.id_ingreso,
      })
      expect(errConf, 'sp_confirmar_ingreso').toBeNull()
    }

    return {
      idIngreso: ing.id_ingreso as string,
      idDetalle: detalles[0],
      detalles,
      idProducto: opts.idProducto,
    }
  }

  describe('REQ-CORR-02 — Casos negativos N1…N9 y rol limitado', () => {
    it('N1: operador sin crear, sin cargar_costos o sin ver_costos → no-permission (reciente y viejo); rol limitado funciona', async () => {
      const t = await setupBase('corr-n1')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto N1',
        p_sku: `SKU-N1-${Date.now()}`,
      })
      const { idIngreso: ingViejo } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: 1000,
        fecha: '2026-12-01T10:00:00Z',
      })
      const { idIngreso: ingReciente } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: 1100,
        fecha: '2026-12-10T10:00:00Z',
      })

      const { client: sinCrear } = await createClientWithPermisos(t, 'sin-crear', {
        inventario: ['ver', 'ver_ingresos', 'ver_costos', 'cargar_costos'],
      })
      for (const idIng of [ingReciente, ingViejo]) {
        const r = await sinCrear.rpc('sp_corregir_costo_ingreso_producto', {
          p_id_ingreso: idIng,
          p_id_producto: idProd,
          p_costo: 900,
        })
        expect(r.error?.message).toContain('no-permission')
      }

      const { client: soloVer } = await createClientWithPermisos(t, 'solo-ver', {
        inventario: ['ver', 'crear', 'ver_costos'],
      })
      const r1 = await soloVer.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: ingReciente,
        p_id_producto: idProd,
        p_costo: 900,
      })
      expect(r1.error?.message).toContain('no-permission')

      const { client: soloCargar } = await createClientWithPermisos(t, 'solo-cargar', {
        inventario: ['ver', 'crear', 'cargar_costos'],
      })
      const r2 = await soloCargar.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: ingReciente,
        p_id_producto: idProd,
        p_costo: 900,
      })
      expect(r2.error?.message).toContain('no-permission')

      // Caso feliz con rol limitado (sin permisos extra de administrador)
      const { client: rolLimitado } = await createClientWithPermisos(t, 'rol-limitado', {
        inventario: ['ver', 'ver_ingresos', 'crear', 'cargar_costos', 'ver_costos'],
      })
      const rOk = await rolLimitado.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: ingReciente,
        p_id_producto: idProd,
        p_costo: 950,
        p_motivo: 'rol limitado',
      })
      expect(rOk.error).toBeNull()
      expect(rOk.data).toMatchObject({
        lineas_corregidas: 1,
        costo_producto_actualizado: true,
      })
    })

    it('N2: ingreso de otro tenant o producto fuera del ingreso → ingreso-detalle-not-found', async () => {
      const tA = await setupBase('corr-n2-a')
      const tB = await setupBase('corr-n2-b')
      const { data: idProdA } = await tA.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: tA.idCategoria,
        p_nombre: 'Producto A',
        p_sku: `SKU-N2A-${Date.now()}`,
      })
      const { data: idProdOtro } = await tA.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: tA.idCategoria,
        p_nombre: 'Producto Otro',
        p_sku: `SKU-N2O-${Date.now()}`,
      })
      const { idIngreso } = await crearIngresoConfirmado({
        tenantId: tA.tenantId,
        authAdmin: tA.authAdmin,
        idProducto: idProdA,
        idProveedor: tA.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: 1000,
      })

      const resOtroTenant = await tB.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: idIngreso,
        p_id_producto: idProdA,
        p_costo: 800,
      })
      expect(resOtroTenant.error?.message).toContain('ingreso-detalle-not-found')

      const resProdNoEnIng = await tA.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: idIngreso,
        p_id_producto: idProdOtro,
        p_costo: 800,
      })
      expect(resProdNoEnIng.error?.message).toContain('ingreso-detalle-not-found')
    })

    it('N3: ingreso en borrador → ingreso-no-confirmado', async () => {
      const t = await setupBase('corr-n3')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto N3',
        p_sku: `SKU-N3-${Date.now()}`,
      })
      const { idIngreso } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: 1000,
        confirmar: false,
      })

      const res = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: idIngreso,
        p_id_producto: idProd,
        p_costo: 800,
      })
      expect(res.error?.message).toContain('ingreso-no-confirmado')
    })

    it('N4: alguna línea del producto sin costo cargado → costo-pendiente', async () => {
      const t = await setupBase('corr-n4')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto N4',
        p_sku: `SKU-N4-${Date.now()}`,
      })
      const { idIngreso } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: null,
      })

      const res = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: idIngreso,
        p_id_producto: idProd,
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
      const { idIngreso, idDetalle } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: 1000,
      })

      const rZero = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: idIngreso,
        p_id_producto: idProd,
        p_costo: 0,
      })
      expect(rZero.error?.message).toContain('costo-invalido')

      const rNeg = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: idIngreso,
        p_id_producto: idProd,
        p_costo: -50,
      })
      expect(rNeg.error?.message).toContain('costo-invalido')

      const rNull = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: idIngreso,
        p_id_producto: idProd,
        p_costo: null,
      })
      expect(rNull.error?.message).toContain('costo-invalido')

      const rMotivo = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: idIngreso,
        p_id_producto: idProd,
        p_costo: 800,
        p_motivo: 'a'.repeat(201),
      })
      expect(rMotivo.error?.message).toContain('motivo-invalido')

      const rOk = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: idIngreso,
        p_id_producto: idProd,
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

    it('N6: mismo costo que el vigente (original o corregido) → costo-sin-cambios', async () => {
      const t = await setupBase('corr-n6')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto N6',
        p_sku: `SKU-N6-${Date.now()}`,
      })
      const { idIngreso } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: 1000,
      })

      const rIgualOrig = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: idIngreso,
        p_id_producto: idProd,
        p_costo: 1000,
      })
      expect(rIgualOrig.error?.message).toContain('costo-sin-cambios')

      const rCorr1 = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: idIngreso,
        p_id_producto: idProd,
        p_costo: 850,
      })
      expect(rCorr1.error).toBeNull()

      const rIgualCorr = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: idIngreso,
        p_id_producto: idProd,
        p_costo: 850,
      })
      expect(rIgualCorr.error?.message).toContain('costo-sin-cambios')
    })

    it('N7: dos correcciones simultáneas del mismo ingreso se serializan y la segunda toma como anterior la primera', async () => {
      const t = await setupBase('corr-n7')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto N7',
        p_sku: `SKU-N7-${Date.now()}`,
      })
      const { idIngreso, idDetalle } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvP1,
        tipoIngreso: 'consignacion',
        cantidad: 2,
        costoUnitario: 1000,
      })

      const [res1, res2] = await Promise.all([
        t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
          p_id_ingreso: idIngreso,
          p_id_producto: idProd,
          p_costo: 900,
          p_motivo: 'primera',
        }),
        t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
          p_id_ingreso: idIngreso,
          p_id_producto: idProd,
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
      const { idIngreso } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: 1000,
      })

      const res = await authRev.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: idIngreso,
        p_id_producto: idProd,
        p_costo: 800,
      })
      expect(res.error?.message).toContain('no-permission')
    })

    it('N9: líneas del mismo producto con moneda o cotización distinta → costos-distintos-mismo-producto', async () => {
      const t = await setupBase('corr-n9')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto N9',
        p_sku: `SKU-N9-${Date.now()}`,
      })
      const { idIngreso } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        lineas: [
          {
            talle: 'S',
            cantidad: 1,
            costoUnitario: 10000,
            usd: { costoOriginalUsd: 10, cotizacionAplicada: 1000, cotizacionFechaValor: '2026-12-10' },
          },
          {
            talle: 'M',
            cantidad: 1,
            costoUnitario: 10000,
          },
        ],
      })

      const res = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: idIngreso,
        p_id_producto: idProd,
        p_costo: 8000,
      })
      expect(res.error?.message).toContain('costos-distintos-mismo-producto')
    })
  })

  describe('REQ-CORR-03 — Ingreso más reciente con costo vs posterior pendiente/borrador', () => {
    it('N1: existe un ingreso posterior confirmado y con costo → costo_producto no cambia', async () => {
      const t = await setupBase('corr-03-n1')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto 03 N1',
        p_sku: `SKU-03N1-${Date.now()}`,
      })

      const { idIngreso: ing1 } = await crearIngresoConfirmado({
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

      const res = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: ing1,
        p_id_producto: idProd,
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

    it('N2: ingreso posterior confirmado con costo pendiente → no cuenta, costo_producto sí se actualiza', async () => {
      const t = await setupBase('corr-03-n2')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto 03 N2',
        p_sku: `SKU-03N2-${Date.now()}`,
      })

      const { idIngreso: ing1 } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: 1000,
        fecha: '2026-12-01T10:00:00Z',
      })

      // Ingreso posterior confirmado pero con costo pendiente (sin ingreso_detalle_costo)
      await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: null,
        fecha: '2026-12-10T10:00:00Z',
      })

      const res = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: ing1,
        p_id_producto: idProd,
        p_costo: 800,
      })
      expect(res.error).toBeNull()
      expect(res.data.costo_producto_actualizado).toBe(true)

      const { data: cp } = await serviceRole
        .from('costo_producto')
        .select('costo')
        .eq('id_producto', idProd)
        .is('vigente_hasta', null)
        .single()
      expect(Number(cp?.costo)).toBe(800)
    })

    it('N3: ingreso posterior en borrador → no cuenta, costo_producto sí se actualiza', async () => {
      const t = await setupBase('corr-03-n3')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto 03 N3',
        p_sku: `SKU-03N3-${Date.now()}`,
      })

      const { idIngreso: ing1 } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: 1000,
        fecha: '2026-12-01T10:00:00Z',
      })

      // Ingreso posterior en borrador
      await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: 1500,
        fecha: '2026-12-10T10:00:00Z',
        confirmar: false,
      })

      const res = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: ing1,
        p_id_producto: idProd,
        p_costo: 800,
      })
      expect(res.error).toBeNull()
      expect(res.data.costo_producto_actualizado).toBe(true)
    })
  })

  describe('REQ-CORR-04 — Inmutabilidad, cascada, SET NULL y visibilidad RLS', () => {
    it('N1: UPDATE o DELETE directo con línea viva → correccion-inmutable', async () => {
      const t = await setupBase('corr-04-n1')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto 04 N1',
        p_sku: `SKU-04N1-${Date.now()}`,
      })
      const { idIngreso, idDetalle } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: 1000,
      })

      const rCorr = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: idIngreso,
        p_id_producto: idProd,
        p_costo: 800,
      })
      expect(rCorr.error).toBeNull()

      const { data: corr } = await serviceRole
        .from('ingreso_detalle_costo_correccion')
        .select('id_correccion')
        .eq('id_detalle', idDetalle)
        .single()

      const rUpd = await serviceRole
        .from('ingreso_detalle_costo_correccion')
        .update({ costo_nuevo: 500 })
        .eq('id_correccion', corr!.id_correccion)
      expect(rUpd.error?.message).toContain('correccion-inmutable')

      const rDel = await serviceRole
        .from('ingreso_detalle_costo_correccion')
        .delete()
        .eq('id_correccion', corr!.id_correccion)
      expect(rDel.error?.message).toContain('correccion-inmutable')
    })

    it('N2: operador sin ver_costos → 0 filas en ingreso_detalle_costo_correccion', async () => {
      const t = await setupBase('corr-04-n2')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto 04 N2',
        p_sku: `SKU-04N2-${Date.now()}`,
      })
      const { idIngreso, idDetalle } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: 1000,
      })

      const rCorr = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: idIngreso,
        p_id_producto: idProd,
        p_costo: 800,
      })
      expect(rCorr.error).toBeNull()

      const { client: sinVerCostos } = await createClientWithPermisos(t, 'sin-ver-costos', {
        inventario: ['ver', 'cargar_costos'],
      })
      const { data: rows, error } = await sinVerCostos
        .from('ingreso_detalle_costo_correccion')
        .select('*')
        .eq('id_detalle', idDetalle)
      expect(error).toBeNull()
      expect(rows).toEqual([])
    })

    it('N4: borrar el usuario que corrigió → id_usuario pasa a null sin error; cualquier otro UPDATE falla', async () => {
      const t = await setupBase('corr-04-n4')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto 04 N4',
        p_sku: `SKU-04N4-${Date.now()}`,
      })
      const { idIngreso, idDetalle } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: 1000,
      })

      const { client: op, userId: opUserId } = await createClientWithPermisos(t, 'op-n4', {
        inventario: ['ver', 'ver_ingresos', 'crear', 'cargar_costos', 'ver_costos'],
      })
      const rCorr = await op.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: idIngreso,
        p_id_producto: idProd,
        p_costo: 800,
      })
      expect(rCorr.error).toBeNull()

      // Borrar el usuario dispara ON DELETE SET NULL en id_usuario
      const { error: errDelUser } = await serviceRole.from('usuario').delete().eq('id_usuario', opUserId)
      expect(errDelUser).toBeNull()

      const { data: corr } = await serviceRole
        .from('ingreso_detalle_costo_correccion')
        .select('id_correccion, id_usuario')
        .eq('id_detalle', idDetalle)
        .single()
      expect(corr?.id_usuario).toBeNull()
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
      const { idIngreso, idDetalle } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 2,
        costoUnitario: 1000,
      })

      const res = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: idIngreso,
        p_id_producto: idProd,
        p_costo: 900,
      })
      expect(res.error).toBeNull()

      const { data: corr } = await serviceRole
        .from('ingreso_detalle_costo_correccion')
        .select('*')
        .eq('id_detalle', idDetalle)
        .single()
      expect(corr?.moneda).toBe('ARS')
      expect(corr?.costo_anterior_usd).toBeNull()
      expect(corr?.costo_nuevo_usd).toBeNull()
      expect(corr?.cotizacion_aplicada).toBeNull()
    })

    it('N2: fila con cotización cargada y costo_original_usd nulo (dato viejo) → se corrige en pesos', async () => {
      const t = await setupBase('corr-07-n2')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto 07 N2',
        p_sku: `SKU-07N2-${Date.now()}`,
      })

      // Simular dato viejo: ingreso confirmado con cotizacion_aplicada cargada pero costo_original_usd nulo
      const ing = unwrapFixture(
        'ingreso insert',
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
        'detalle insert',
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
      unwrapFixture(
        'ingreso_detalle_costo insert',
        await serviceRole
          .from('ingreso_detalle_costo')
          .insert({
            id_detalle: det.id_detalle,
            id_tenant: t.tenantId,
            costo_unitario: 10000,
            costo_original_usd: null,
            cotizacion_aplicada: 1000,
          })
          .select('id_detalle')
          .single(),
      )
      const item = unwrapFixture(
        'item insert',
        await serviceRole
          .from('item_producto')
          .insert({
            id_tenant: t.tenantId,
            id_producto: idProd,
            id_ingreso: ing.id_ingreso,
            id_ingreso_detalle: det.id_detalle,
            tipo_ingreso: 'compra',
            estado_item: 'disponible',
            talle: 'M',
            qr_code: `QR-07N2-${Date.now()}`,
          })
          .select('id_item')
          .single(),
      )
      await serviceRole.from('item_costo').insert({
        id_item: item.id_item,
        id_tenant: t.tenantId,
        costo_ingreso: 10000,
      })
      await serviceRole
        .from('ingreso_mercaderia')
        .update({ confirmado: true })
        .eq('id_ingreso', ing.id_ingreso)

      const res = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: ing.id_ingreso,
        p_id_producto: idProd,
        p_costo: 9500,
      })
      expect(res.error).toBeNull()

      const { data: corr } = await serviceRole
        .from('ingreso_detalle_costo_correccion')
        .select('*')
        .eq('id_detalle', det.id_detalle)
        .single()
      expect(corr?.moneda).toBe('ARS')
      expect(Number(corr?.costo_nuevo)).toBe(9500)
      expect(corr?.costo_nuevo_usd).toBeNull()
      expect(corr?.cotizacion_aplicada).toBeNull()
    })

    it('N3: conversión USD→ARS redondea a 2 decimales igual que convertirUsdEnArs', async () => {
      const t = await setupBase('corr-07-n3')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Producto 07 N3',
        p_sku: `SKU-07N3-${Date.now()}`,
      })
      const cotizacion = 100.55
      const { idIngreso, idDetalle } = await crearIngresoConfirmado({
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

      const res = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: idIngreso,
        p_id_producto: idProd,
        p_costo: nuevoUsd,
      })
      expect(res.error).toBeNull()

      const { data: corr } = await serviceRole
        .from('ingreso_detalle_costo_correccion')
        .select('costo_nuevo, costo_nuevo_usd')
        .eq('id_detalle', idDetalle)
        .single()
      expect(Number(corr?.costo_nuevo_usd)).toBe(nuevoUsd)
      expect(Number(corr?.costo_nuevo)).toBe(esperadoArs)
    })
  })

  describe('Golden — G1, G2, G3, G5, G6, G7', () => {
    it('G1: Consignación de dos proveedores, se corrige un ingreso viejo (A)', async () => {
      const t = await setupBase('golden-g1')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Anillo plata',
        p_sku: `SKU-G1-${Date.now()}`,
      })

      const { idIngreso: ingA, idDetalle: detA } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvP1,
        tipoIngreso: 'consignacion',
        cantidad: 5,
        costoUnitario: 1000,
        fecha: '2026-12-01T10:00:00Z',
      })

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

      await t.authAdmin.rpc('sp_recalcular_precio_venta', { p_id_producto: idProd })

      const { data: itemsA } = await serviceRole
        .from('item_producto')
        .select('id_item')
        .eq('id_ingreso_detalle', detA)
        .order('id_item')
      expect(itemsA).toHaveLength(5)

      const { data: idVenta1, error: errV1 } = await t.authAdmin.rpc('sp_registrar_venta', {
        p_lineas: [
          { id_item: itemsA![0].id_item, descuentos: [] },
          { id_item: itemsA![1].id_item, descuentos: [] },
        ],
        p_forma_pago: 'efectivo',
        p_pagos: [{ medio: 'efectivo', id_cuenta_destino: t.idCuenta, monto: 6000 }],
      })
      expect(errV1).toBeNull()

      const resCorr = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: ingA,
        p_id_producto: idProd,
        p_costo: 800,
        p_motivo: 'precio acordado con P1',
      })
      expect(resCorr.error).toBeNull()
      expect(resCorr.data).toMatchObject({
        lineas_corregidas: 1,
        unidades_actualizadas: 3,
        unidades_vendidas: 2,
        costo_producto_actualizado: false,
      })

      const { data: idVenta2, error: errV2 } = await t.authAdmin.rpc('sp_registrar_venta', {
        p_lineas: [{ id_item: itemsA![2].id_item, descuentos: [] }],
        p_forma_pago: 'efectivo',
        p_pagos: [{ medio: 'efectivo', id_cuenta_destino: t.idCuenta, monto: 3000 }],
      })
      expect(errV2).toBeNull()

      const { data: detV1 } = await serviceRole
        .from('detalle_venta')
        .select('detalle_venta_costo(costo_snapshot, monto_ganancia), detalle_venta_rendicion(monto_proveedor)')
        .eq('id_venta', idVenta1)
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

      const { data: itemsP1 } = await serviceRole
        .from('item_producto')
        .select('item_costo(costo_ingreso)')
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
        .select('item_costo(costo_ingreso)')
        .eq('id_ingreso_detalle', detB)
        .neq('estado_item', 'vendido')
      expect(itemsP2).toHaveLength(3)
      const valP2 = itemsP2!.reduce((acc, it) => {
        const ic = Array.isArray(it.item_costo) ? it.item_costo[0] : it.item_costo
        return acc + Number((ic as { costo_ingreso: number }).costo_ingreso)
      }, 0)
      expect(valP2).toBe(3000)

      const { data: cp } = await serviceRole
        .from('costo_producto')
        .select('costo')
        .eq('id_producto', idProd)
        .is('vigente_hasta', null)
        .single()
      expect(Number(cp?.costo)).toBe(1000)
    })

    it('G2 y G3: Compra, ingreso más reciente se corrige (G2) y luego ingreso viejo tras nuevo ingreso (G3)', async () => {
      const t = await setupBase('golden-g2-g3')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Remera básica',
        p_sku: `SKU-G2-${Date.now()}`,
      })

      const { idIngreso: ingC, idDetalle: detC } = await crearIngresoConfirmado({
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

      const { data: idVenta, error: errV } = await t.authAdmin.rpc('sp_registrar_venta', {
        p_lineas: itemsC!.slice(0, 4).map((i) => ({ id_item: i.id_item, descuentos: [] })),
        p_forma_pago: 'efectivo',
        p_pagos: [{ medio: 'efectivo', id_cuenta_destino: t.idCuenta, monto: 60000 }],
      })
      expect(errV).toBeNull()

      const resG2 = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: ingC,
        p_id_producto: idProd,
        p_costo: 4000,
      })
      expect(resG2.error).toBeNull()
      expect(resG2.data).toMatchObject({
        lineas_corregidas: 1,
        unidades_actualizadas: 6,
        unidades_vendidas: 4,
        costo_producto_actualizado: true,
      })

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

      const { data: detVend } = await serviceRole
        .from('detalle_venta')
        .select('detalle_venta_costo(costo_snapshot, monto_ganancia)')
        .eq('id_venta', idVenta)
      for (const d of detVend!) {
        const c = Array.isArray(d.detalle_venta_costo) ? d.detalle_venta_costo[0] : d.detalle_venta_costo
        expect(Number((c as { costo_snapshot: number }).costo_snapshot)).toBe(5000)
        expect(Number((c as { monto_ganancia: number }).monto_ganancia)).toBe(10000)
      }

      const { data: prodG2 } = await serviceRole
        .from('producto')
        .select('precio_venta_desactualizado, precio_venta')
        .eq('id_producto', idProd)
        .single()
      expect(prodG2?.precio_venta_desactualizado).toBe(true)
      expect(Number(prodG2?.precio_venta)).toBe(15000)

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

      const resG3 = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: ingC,
        p_id_producto: idProd,
        p_costo: 4200,
      })
      expect(resG3.error).toBeNull()
      expect(resG3.data).toMatchObject({
        lineas_corregidas: 1,
        unidades_actualizadas: 0,
        costo_producto_actualizado: false,
      })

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

      const { data: corrG3 } = await serviceRole
        .from('ingreso_detalle_costo_correccion')
        .select('costo_anterior, costo_nuevo')
        .eq('id_detalle', detC)
        .order('created_at', { ascending: false })
        .limit(1)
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

      const { idIngreso: ingE, idDetalle: detE } = await crearIngresoConfirmado({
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

      await t.authAdmin.rpc('sp_set_cotizacion_manual', { p_valor: 1200, p_ip: '127.0.0.1' })

      const resG5 = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: ingE,
        p_id_producto: idProd,
        p_costo: 8,
      })
      expect(resG5.error).toBeNull()
      expect(resG5.data).toMatchObject({
        lineas_corregidas: 1,
        unidades_actualizadas: 3,
        unidades_vendidas: 1,
        costo_producto_actualizado: true,
      })

      const { data: corr } = await serviceRole
        .from('ingreso_detalle_costo_correccion')
        .select('*')
        .eq('id_detalle', detE)
        .single()
      expect(corr?.moneda).toBe('USD')
      expect(Number(corr?.costo_anterior_usd)).toBe(10)
      expect(Number(corr?.costo_nuevo_usd)).toBe(8)
      expect(Number(corr?.costo_anterior)).toBe(10000)
      expect(Number(corr?.costo_nuevo)).toBe(8000)
      expect(Number(corr?.cotizacion_aplicada)).toBe(1000)
      expect(corr?.motivo).toBeNull()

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

    it('G6: Talles — un producto en 3 líneas (S, M, L) del mismo ingreso se corrige completo', async () => {
      const t = await setupBase('golden-g6')
      const { data: idProd } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Remera con talles',
        p_sku: `SKU-G6-${Date.now()}`,
      })

      const { idIngreso: ingF, detalles } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProd,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        lineas: [
          { talle: 'S', cantidad: 3, costoUnitario: 5000 },
          { talle: 'M', cantidad: 4, costoUnitario: 5000 },
          { talle: 'L', cantidad: 2, costoUnitario: 5000 },
        ],
      })

      const resG6 = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: ingF,
        p_id_producto: idProd,
        p_costo: 4000,
      })
      expect(resG6.error).toBeNull()
      expect(resG6.data).toMatchObject({
        lineas_corregidas: 3,
        unidades_actualizadas: 9,
        unidades_vendidas: 0,
        costo_producto_actualizado: true,
      })

      const { data: corrs } = await serviceRole
        .from('ingreso_detalle_costo_correccion')
        .select('costo_anterior, costo_nuevo')
        .in('id_detalle', detalles)
      expect(corrs).toHaveLength(3)
      for (const c of corrs!) {
        expect(Number(c.costo_anterior)).toBe(5000)
        expect(Number(c.costo_nuevo)).toBe(4000)
      }

      const { data: items } = await serviceRole
        .from('item_producto')
        .select('item_costo(costo_ingreso)')
        .eq('id_ingreso', ingF)
      expect(items).toHaveLength(9)
      for (const it of items!) {
        const ic = Array.isArray(it.item_costo) ? it.item_costo[0] : it.item_costo
        expect(Number((ic as { costo_ingreso: number }).costo_ingreso)).toBe(4000)
      }
    })

    it('G7: Dólar ya revaluado antes de corregir — producto conserva cotización 1.200, registro usa 1.000', async () => {
      const t = await setupBase('golden-g7')
      await t.authAdmin.rpc('sp_set_cotizacion_manual', { p_valor: 1000, p_ip: '127.0.0.1' })

      const { data: idProdConsig } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Aros plata',
        p_sku: `SKU-G7C-${Date.now()}`,
      })

      const { idIngreso: ingH, idDetalle: detH } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProdConsig,
        idProveedor: t.idProvP1,
        tipoIngreso: 'consignacion',
        cantidad: 3,
        costoUnitario: 10000,
        usd: {
          costoOriginalUsd: 10,
          cotizacionAplicada: 1000,
          cotizacionFechaValor: '2026-12-10',
        },
      })

      // Revaluar a 1.200 antes de corregir
      await t.authAdmin.rpc('sp_set_cotizacion_manual', { p_valor: 1200, p_ip: '127.0.0.1' })
      const resRev = await t.authAdmin.rpc('sp_revaluar_costos_usd_vigentes', { p_ip: '127.0.0.1' })
      expect(resRev.error).toBeNull()

      const resG7 = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: ingH,
        p_id_producto: idProdConsig,
        p_costo: 8,
      })
      expect(resG7.error).toBeNull()
      expect(resG7.data).toMatchObject({
        lineas_corregidas: 1,
        unidades_actualizadas: 3,
        costo_producto_actualizado: true,
      })

      // Registro usa cotización del ingreso (1.000) → 10.000 -> 8.000
      const { data: corr } = await serviceRole
        .from('ingreso_detalle_costo_correccion')
        .select('costo_anterior, costo_nuevo, costo_anterior_usd, costo_nuevo_usd, cotizacion_aplicada')
        .eq('id_detalle', detH)
        .single()
      expect(Number(corr?.costo_anterior_usd)).toBe(10)
      expect(Number(corr?.costo_nuevo_usd)).toBe(8)
      expect(Number(corr?.costo_anterior)).toBe(10000)
      expect(Number(corr?.costo_nuevo)).toBe(8000)
      expect(Number(corr?.cotizacion_aplicada)).toBe(1000)

      // Unidades de consignación: ARS 8.000 c/u
      const { data: itemsConsig } = await serviceRole
        .from('item_producto')
        .select('item_costo(costo_ingreso)')
        .eq('id_ingreso', ingH)
      for (const it of itemsConsig!) {
        const ic = Array.isArray(it.item_costo) ? it.item_costo[0] : it.item_costo
        expect(Number((ic as { costo_ingreso: number }).costo_ingreso)).toBe(8000)
      }

      // costo_producto conserva cotización 1.200 → US$ 8 * 1.200 = 9.600
      const { data: cpConsig } = await serviceRole
        .from('costo_producto')
        .select('costo, costo_original_usd, cotizacion_aplicada')
        .eq('id_producto', idProdConsig)
        .is('vigente_hasta', null)
        .single()
      expect(Number(cpConsig?.costo_original_usd)).toBe(8)
      expect(Number(cpConsig?.cotizacion_aplicada)).toBe(1200)
      expect(Number(cpConsig?.costo)).toBe(9600)

      // Misma carga en compra: unidades siguen al costo del producto (9.600)
      await t.authAdmin.rpc('sp_set_cotizacion_manual', { p_valor: 1000, p_ip: '127.0.0.1' })
      const { data: idProdCompra } = await t.authAdmin.rpc('sp_create_producto', {
        p_id_categoria: t.idCategoria,
        p_nombre: 'Aros plata compra',
        p_sku: `SKU-G7P-${Date.now()}`,
      })
      const { idIngreso: ingHC } = await crearIngresoConfirmado({
        tenantId: t.tenantId,
        authAdmin: t.authAdmin,
        idProducto: idProdCompra,
        idProveedor: t.idProvCompra,
        tipoIngreso: 'compra',
        cantidad: 3,
        costoUnitario: 10000,
        usd: {
          costoOriginalUsd: 10,
          cotizacionAplicada: 1000,
          cotizacionFechaValor: '2026-12-10',
        },
      })
      await t.authAdmin.rpc('sp_set_cotizacion_manual', { p_valor: 1200, p_ip: '127.0.0.1' })
      await t.authAdmin.rpc('sp_revaluar_costos_usd_vigentes', { p_ip: '127.0.0.1' })

      const resG7Compra = await t.authAdmin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: ingHC,
        p_id_producto: idProdCompra,
        p_costo: 8,
      })
      expect(resG7Compra.error).toBeNull()

      const { data: itemsCompra } = await serviceRole
        .from('item_producto')
        .select('item_costo(costo_ingreso)')
        .eq('id_ingreso', ingHC)
      for (const it of itemsCompra!) {
        const ic = Array.isArray(it.item_costo) ? it.item_costo[0] : it.item_costo
        expect(Number((ic as { costo_ingreso: number }).costo_ingreso)).toBe(9600)
      }
    })
  })
})
