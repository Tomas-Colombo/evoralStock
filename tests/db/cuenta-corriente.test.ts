import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createServiceRoleTestClient } from '@/lib/dal/supabase-test'
import { calcularAplicacionPago } from '@/lib/cuenta-corriente/dominio/pago'
import {
  createTenantWithUser,
  hasTestDb,
  signInAs,
  unwrapFixture,
  withScopedTenant,
} from './_helpers'

type ServiceClient = ReturnType<typeof createServiceRoleTestClient>
type AuthClient = Awaited<ReturnType<typeof signInAs>>

async function unwrapRpc<T>(
  what: string,
  promise: PromiseLike<{ data: T; error: { message: string } | null }>,
): Promise<T> {
  const { data, error } = await promise
  if (error) throw new Error(`RPC ${what} failed: ${error.message}`)
  return data
}

async function crearSuperAdmin(serviceRole: ServiceClient): Promise<string> {
  const email = `${withScopedTenant('sa')}@utopia.test`
  const { data, error } = await serviceRole.auth.admin.createUser({
    email,
    password: 'Password123!',
    email_confirm: true,
  })
  if (error || !data?.user) throw new Error(`crearSuperAdmin failed: ${error?.message ?? 'no user'}`)
  const { error: saErr } = await serviceRole
    .from('superadmin')
    .insert({ id_auth_user: data.user.id })
  if (saErr) throw new Error(`superadmin insert failed: ${saErr.message}`)
  return data.user.id
}

async function togglePaquete(
  serviceRole: ServiceClient,
  tenantId: string,
  paquete: 'cuentaCorriente' | 'consignacionProveedor' | 'revendedoras',
  habilitado: boolean,
  actorId: string,
) {
  return serviceRole.rpc('sp_toggle_tenant_modulo_admin', {
    p_id_tenant: tenantId,
    p_paquete: paquete,
    p_habilitado: habilitado,
    p_actor: actorId,
    p_ip: null,
  })
}

async function habilitarModulo(serviceRole: ServiceClient, tenantId: string, codigo: string) {
  const mod = unwrapFixture(
    `modulo ${codigo}`,
    await serviceRole.from('modulo').select('id_modulo').eq('codigo', codigo).single(),
  )
  const { error } = await serviceRole
    .from('tenant_modulo')
    .upsert(
      { id_tenant: tenantId, id_modulo: mod.id_modulo, habilitado: true },
      { onConflict: 'id_tenant,id_modulo' },
    )
  if (error) throw new Error(`habilitarModulo(${codigo}) failed: ${error.message}`)
}

async function crearUsuarioConPermisos(
  fixture: Awaited<ReturnType<typeof createTenantWithUser>>,
  permisos: Record<string, string[]>,
  prefix: string,
  esRevendedora = false,
) {
  const email = `${withScopedTenant(prefix)}@example.com`
  const password = 'Fixture-Password-1!'
  const { data: authUser, error: authError } = await fixture.serviceRole.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  })
  if (authError || !authUser?.user) {
    throw new Error(`createUser failed: ${authError?.message ?? 'no user'}`)
  }

  if (esRevendedora) {
    const rolRev = unwrapFixture(
      'rol revendedora',
      await fixture.serviceRole
        .from('rol')
        .select('id_rol')
        .eq('id_tenant', fixture.tenantId)
        .eq('nombre', 'Revendedora')
        .single(),
    )
    const rev = unwrapFixture(
      'revendedora insert',
      await fixture.serviceRole
        .from('revendedora')
        .insert({
          id_tenant: fixture.tenantId,
          nombre: `Rev ${prefix}`,
          apellido: 'Test',
        })
        .select('id_revendedora')
        .single(),
    )
    await unwrapRpc(
      'sp_enlazar_revendedora_usuario',
      fixture.serviceRole.rpc('sp_enlazar_revendedora_usuario', {
        p_id_revendedora: rev.id_revendedora,
        p_id_usuario: authUser.user.id,
        p_id_tenant: fixture.tenantId,
        p_email: email,
        p_nombre: `Rev ${prefix}`,
        p_id_rol: rolRev.id_rol,
      }),
    )
    return {
      userId: authUser.user.id,
      email,
      password,
      idRevendedora: rev.id_revendedora as string,
      client: await signInAs({ email, password }),
    }
  }

  const rol = unwrapFixture(
    'rol custom',
    await fixture.serviceRole
      .from('rol')
      .insert({ id_tenant: fixture.tenantId, nombre: `Rol_${withScopedTenant(prefix)}`, permisos })
      .select('id_rol')
      .single(),
  )

  unwrapFixture(
    'usuario custom',
    await fixture.serviceRole
      .from('usuario')
      .insert({
        id_usuario: authUser.user.id,
        id_tenant: fixture.tenantId,
        email,
        nombre_completo: `User ${prefix}`,
        id_rol: rol.id_rol,
      })
      .select('id_usuario')
      .single(),
  )

  return {
    userId: authUser.user.id,
    email,
    password,
    idRevendedora: null as string | null,
    client: await signInAs({ email, password }),
  }
}

async function crearProveedor(
  serviceRole: ServiceClient,
  tenantId: string,
  nombre: string,
  activo = true,
) {
  return unwrapFixture(
    'proveedor insert',
    await serviceRole
      .from('proveedor')
      .insert({ id_tenant: tenantId, nombre: withScopedTenant(nombre), tipo: 'mayorista', activo })
      .select('id_proveedor, nombre')
      .single(),
  )
}

async function crearCuentaDestino(serviceRole: ServiceClient, tenantId: string, nombre: string) {
  return unwrapFixture(
    'cuenta_destino insert',
    await serviceRole
      .from('cuenta_destino')
      .insert({ id_tenant: tenantId, nombre: withScopedTenant(nombre), tipo: 'efectivo' })
      .select('id_cuenta_destino')
      .single(),
  )
}

async function crearProducto(serviceRole: ServiceClient, tenantId: string, nombre: string) {
  const cat = unwrapFixture(
    'categoria insert',
    await serviceRole
      .from('categoria')
      .insert({ id_tenant: tenantId, nombre: withScopedTenant('cat'), talles: ['U'] })
      .select('id_categoria')
      .single(),
  )
  return unwrapFixture(
    'producto insert',
    await serviceRole
      .from('producto')
      .insert({
        id_tenant: tenantId,
        id_categoria: cat.id_categoria,
        nombre: withScopedTenant(nombre),
        sku: withScopedTenant('SKU').slice(0, 20),
        precio_venta: 1000,
      })
      .select('id_producto')
      .single(),
  )
}

async function crearIngresoConfirmado(opts: {
  serviceRole: ServiceClient
  tenantId: string
  adminClient: AuthClient
  idProveedor: string | null
  tipoIngreso?: 'compra' | 'consignacion'
  condicionPago?: 'contado' | 'cuenta_corriente'
  moneda?: 'ARS' | 'USD' | null
  fecha?: string
  fechaVencimiento?: string | null
  numeroRemito?: string | null
  numeroParte?: number
  lineas: Array<{
    idProducto: string
    cantidad: number
    costoUnitarioArs: number | null
    costoOriginalUsd?: number | null
    cotizacionAplicada?: number | null
  }>
  sellarCargo?: boolean
}): Promise<{ idIngreso: string; detalles: string[] }> {
  // Se inserta con adminClient cuando corresponde para respetar el trigger de condición de pago.
  const ing = unwrapFixture(
    'ingreso insert',
    await opts.adminClient
      .from('ingreso_mercaderia')
      .insert({
        id_tenant: opts.tenantId,
        id_proveedor: opts.idProveedor,
        tipo_ingreso: opts.tipoIngreso ?? 'compra',
        confirmado: false,
        condicion_pago: opts.condicionPago ?? 'contado',
        moneda: opts.moneda === undefined ? 'ARS' : opts.moneda,
        fecha_vencimiento: opts.fechaVencimiento ?? null,
        numero_remito: opts.numeroRemito ?? null,
        numero_parte: opts.numeroParte ?? 1,
        ...(opts.fecha ? { fecha: opts.fecha } : {}),
      })
      .select('id_ingreso')
      .single(),
  )

  const detalles: string[] = []
  for (const l of opts.lineas) {
    const det = unwrapFixture(
      'detalle insert',
      await opts.serviceRole
        .from('ingreso_mercaderia_detalle')
        .insert({
          id_tenant: opts.tenantId,
          id_ingreso: ing.id_ingreso,
          id_producto: l.idProducto,
          cantidad: l.cantidad,
          talle: 'U',
        })
        .select('id_detalle')
        .single(),
    )
    detalles.push(det.id_detalle as string)

    if (l.costoUnitarioArs != null) {
      unwrapFixture(
        'ingreso_detalle_costo insert',
        await opts.serviceRole
          .from('ingreso_detalle_costo')
          .insert({
            id_detalle: det.id_detalle,
            id_tenant: opts.tenantId,
            costo_unitario: l.costoUnitarioArs,
            costo_original_usd: l.costoOriginalUsd ?? null,
            cotizacion_aplicada: l.cotizacionAplicada ?? null,
            cotizacion_fecha_valor: l.costoOriginalUsd != null ? '2026-03-01' : null,
          })
          .select('id_detalle')
          .single(),
      )
    }
  }

  await unwrapRpc(
    'sp_confirmar_ingreso',
    opts.adminClient.rpc('sp_confirmar_ingreso', { p_id_ingreso: ing.id_ingreso }),
  )

  if (opts.sellarCargo) {
    await unwrapRpc(
      'fn_sellar_cargo_ingreso',
      opts.adminClient.rpc('fn_sellar_cargo_ingreso', { p_id_ingreso: ing.id_ingreso }),
    )
  }

  return { idIngreso: ing.id_ingreso as string, detalles }
}

describe.skipIf(!hasTestDb)('Cuenta corriente de proveedores — Base (M1)', () => {
  describe('REQ-CCP-01 — Paquete opcional independiente', () => {
    it('Feliz: las cuatro combinaciones de cuentaCorriente y consignacionProveedor funcionan', async () => {
      const f = await createTenantWithUser('ccp01_feliz')
      const admin = await signInAs(f)
      const sa = await crearSuperAdmin(f.serviceRole)

      // 1. Ninguno habilitado
      const res0 = await unwrapRpc('rf_cta_cte_resumen (0)', admin.rpc('rf_cta_cte_resumen'))
      expect(res0).toEqual([])

      // 2. Solo cuentaCorriente
      const { error: eOn1 } = await togglePaquete(f.serviceRole, f.tenantId, 'cuentaCorriente', true, sa)
      expect(eOn1).toBeNull()
      const res1 = await unwrapRpc('rf_cta_cte_resumen (1)', admin.rpc('rf_cta_cte_resumen'))
      expect(res1).toEqual([])

      // 3. Ambos habilitados
      const { error: eOn2 } = await togglePaquete(
        f.serviceRole,
        f.tenantId,
        'consignacionProveedor',
        true,
        sa,
      )
      expect(eOn2).toBeNull()
      const res2 = await unwrapRpc('rf_cta_cte_resumen (2)', admin.rpc('rf_cta_cte_resumen'))
      expect(res2).toEqual([])

      // 4. Solo consignacionProveedor
      const { error: eOff1 } = await togglePaquete(f.serviceRole, f.tenantId, 'cuentaCorriente', false, sa)
      expect(eOff1).toBeNull()
      const res3 = await unwrapRpc('rf_cta_cte_resumen (3)', admin.rpc('rf_cta_cte_resumen'))
      expect(res3).toEqual([])
    })

    it('REQ-CCP-01 N1: apagar cuentaCorriente con saldo distinto de cero → modulo-con-estado-vivo', async () => {
      const f = await createTenantWithUser('ccp01_n1')
      const sa = await crearSuperAdmin(f.serviceRole)
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')

      await unwrapRpc(
        'sp_registrar_saldo_inicial_proveedor',
        admin.rpc('sp_registrar_saldo_inicial_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_moneda: 'ARS',
          p_monto: 5000,
          p_fecha: '2026-03-01',
        }),
      )

      const { error: errToggle } = await togglePaquete(f.serviceRole, f.tenantId, 'cuentaCorriente', false, sa)
      expect(errToggle?.message).toBe('modulo-con-estado-vivo')
    })

    it('REQ-CCP-01 N2: apagar cuentaCorriente con ingreso en cuenta corriente sin costo → modulo-con-estado-vivo', async () => {
      const f = await createTenantWithUser('ccp01_n2')
      const sa = await crearSuperAdmin(f.serviceRole)
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')
      const prod = await crearProducto(f.serviceRole, f.tenantId, 'Prod1')

      await crearIngresoConfirmado({
        serviceRole: f.serviceRole,
        tenantId: f.tenantId,
        adminClient: admin,
        idProveedor: prov.id_proveedor,
        condicionPago: 'cuenta_corriente',
        moneda: 'ARS',
        lineas: [{ idProducto: prod.id_producto, cantidad: 2, costoUnitarioArs: null }],
      })

      const { error: errToggle } = await togglePaquete(f.serviceRole, f.tenantId, 'cuentaCorriente', false, sa)
      expect(errToggle?.message).toBe('modulo-con-estado-vivo')
    })

    it('REQ-CCP-01 N3: apagar cuentaCorriente con todo saldado → se apaga', async () => {
      const f = await createTenantWithUser('ccp01_n3')
      const sa = await crearSuperAdmin(f.serviceRole)
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')

      await unwrapRpc(
        'sp_registrar_saldo_inicial_proveedor',
        admin.rpc('sp_registrar_saldo_inicial_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_moneda: 'ARS',
          p_monto: 5000,
          p_fecha: '2026-03-01',
        }),
      )
      await unwrapRpc(
        'sp_registrar_pago_proveedor',
        admin.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_fecha: '2026-03-02',
          p_moneda_deuda: 'ARS',
          p_moneda_entrega: 'ARS',
          p_monto_entrega: 5000,
          p_medio_pago: 'efectivo',
        }),
      )

      const { error: errToggle } = await togglePaquete(f.serviceRole, f.tenantId, 'cuentaCorriente', false, sa)
      expect(errToggle).toBeNull()
    })

    it('REQ-CCP-01 N4: otro tenant con deuda → no impide apagar el propio', async () => {
      const fA = await createTenantWithUser('ccp01_n4_a')
      const fB = await createTenantWithUser('ccp01_n4_b')
      const sa = await crearSuperAdmin(fA.serviceRole)
      await habilitarModulo(fA.serviceRole, fA.tenantId, 'cuenta_corriente')
      await habilitarModulo(fB.serviceRole, fB.tenantId, 'cuenta_corriente')
      const adminA = await signInAs(fA)
      const provA = await crearProveedor(fA.serviceRole, fA.tenantId, 'PA')

      await unwrapRpc(
        'sp_registrar_saldo_inicial_proveedor',
        adminA.rpc('sp_registrar_saldo_inicial_proveedor', {
          p_id_proveedor: provA.id_proveedor,
          p_moneda: 'ARS',
          p_monto: 1000,
          p_fecha: '2026-03-01',
        }),
      )

      const { error: errB } = await togglePaquete(fB.serviceRole, fB.tenantId, 'cuentaCorriente', false, sa)
      expect(errB).toBeNull()
    })
  })

  describe('REQ-CCP-02 — Permisos propios y RLS', () => {
    it('REQ-CCP-02 N1: vendedor con inventario.crear y sin cuenta_corriente ve 0 filas en cargo_proveedor y pago_proveedor', async () => {
      const f = await createTenantWithUser('ccp02_n1')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')

      const idCargo = await unwrapRpc(
        'saldo inicial',
        admin.rpc('sp_registrar_saldo_inicial_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_moneda: 'ARS',
          p_monto: 1000,
          p_fecha: '2026-03-01',
        }),
      )
      const idPago = await unwrapRpc(
        'pago',
        admin.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_fecha: '2026-03-02',
          p_moneda_deuda: 'ARS',
          p_moneda_entrega: 'ARS',
          p_monto_entrega: 200,
          p_medio_pago: 'efectivo',
        }),
      )

      const { data: cargosExist } = await f.serviceRole
        .from('cargo_proveedor')
        .select('id_cargo')
        .eq('id_cargo', idCargo)
      expect(cargosExist).toHaveLength(1)
      const { data: pagosExist } = await f.serviceRole
        .from('pago_proveedor')
        .select('id_pago')
        .eq('id_pago', idPago)
      expect(pagosExist).toHaveLength(1)

      const vendedor = await crearUsuarioConPermisos(f, { inventario: ['ver', 'crear'] }, 'vend')
      const { data: vCargos, error: eVC } = await vendedor.client.from('cargo_proveedor').select('*')
      expect(eVC).toBeNull()
      expect(vCargos).toEqual([])
      const { data: vPagos, error: eVP } = await vendedor.client.from('pago_proveedor').select('*')
      expect(eVP).toBeNull()
      expect(vPagos).toEqual([])
    })

    it('REQ-CCP-02 N2: con ver y sin pagar, registrar o anular un pago → no-permission', async () => {
      const f = await createTenantWithUser('ccp02_n2')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')

      const idPago = await unwrapRpc(
        'pago',
        admin.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_fecha: '2026-03-02',
          p_moneda_deuda: 'ARS',
          p_moneda_entrega: 'ARS',
          p_monto_entrega: 200,
          p_medio_pago: 'efectivo',
        }),
      )

      const soloVer = await crearUsuarioConPermisos(f, { cuenta_corriente: ['ver'] }, 'ver')
      const { error: ePagar } = await soloVer.client.rpc('sp_registrar_pago_proveedor', {
        p_id_proveedor: prov.id_proveedor,
        p_fecha: '2026-03-02',
        p_moneda_deuda: 'ARS',
        p_moneda_entrega: 'ARS',
        p_monto_entrega: 100,
        p_medio_pago: 'efectivo',
      })
      expect(ePagar?.message).toBe('no-permission')

      const { error: eAnular } = await soloVer.client.rpc('sp_anular_pago_proveedor', {
        p_id_pago: idPago,
        p_motivo: 'error',
      })
      expect(eAnular?.message).toBe('no-permission')
    })

    it('REQ-CCP-02 N3: revendedora → 0 filas en las cuatro tablas nuevas y no-permission en sp_* y rf_cta_cte_*', async () => {
      const f = await createTenantWithUser('ccp02_n3')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      await habilitarModulo(f.serviceRole, f.tenantId, 'revendedoras')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')

      await unwrapRpc(
        'set condicion',
        admin.rpc('sp_set_condicion_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_condicion: 'cuenta_corriente',
          p_plazo_dias: 30,
          p_moneda: 'ARS',
        }),
      )
      await unwrapRpc(
        'saldo inicial',
        admin.rpc('sp_registrar_saldo_inicial_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_moneda: 'ARS',
          p_monto: 1000,
          p_fecha: '2026-03-01',
        }),
      )
      const idPago = await unwrapRpc(
        'pago',
        admin.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_fecha: '2026-03-02',
          p_moneda_deuda: 'ARS',
          p_moneda_entrega: 'ARS',
          p_monto_entrega: 200,
          p_medio_pago: 'efectivo',
        }),
      )
      await unwrapRpc(
        'anular',
        admin.rpc('sp_anular_pago_proveedor', { p_id_pago: idPago, p_motivo: 'error' }),
      )

      // Confirmamos con serviceRole que las filas existen
      for (const tabla of [
        'proveedor_condicion_pago',
        'cargo_proveedor',
        'pago_proveedor',
        'pago_proveedor_anulacion',
      ] as const) {
        const { data } = await f.serviceRole.from(tabla).select('*').eq('id_tenant', f.tenantId)
        expect(data?.length).toBeGreaterThanOrEqual(1)
      }

      const rev = await crearUsuarioConPermisos(
        f,
        { revendedoras: ['ver_propio', 'vender'] },
        'rev',
        true,
      )
      for (const tabla of [
        'proveedor_condicion_pago',
        'cargo_proveedor',
        'pago_proveedor',
        'pago_proveedor_anulacion',
      ] as const) {
        const { data: rows } = await rev.client.from(tabla).select('*')
        expect(rows).toEqual([])
      }

      const { error: eRevRf } = await rev.client.rpc('rf_cta_cte_resumen')
      expect(eRevRf?.message).toBe('no-permission')
      const { error: eRevSp } = await rev.client.rpc('sp_set_condicion_proveedor', {
        p_id_proveedor: prov.id_proveedor,
        p_condicion: 'contado',
      })
      expect(eRevSp?.message).toBe('no-permission')
    })

    it('REQ-CCP-02 N4 y policies ampliadas: ver ve proveedor y pagar ve cuenta_destino', async () => {
      const f = await createTenantWithUser('ccp02_n4')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')
      const cta = await crearCuentaDestino(f.serviceRole, f.tenantId, 'Caja')

      const soloVer = await crearUsuarioConPermisos(f, { cuenta_corriente: ['ver'] }, 'ver')
      const { data: provsVisibles } = await soloVer.client
        .from('proveedor')
        .select('id_proveedor')
        .eq('id_proveedor', prov.id_proveedor)
      expect(provsVisibles).toHaveLength(1)

      const pagador = await crearUsuarioConPermisos(
        f,
        { cuenta_corriente: ['ver', 'pagar'] },
        'pagador',
      )
      const { data: ctasVisibles } = await pagador.client
        .from('cuenta_destino')
        .select('id_cuenta_destino')
        .eq('id_cuenta_destino', cta.id_cuenta_destino)
      expect(ctasVisibles).toHaveLength(1)
    })
  })

  describe('REQ-CCP-03 — Condición habitual del proveedor', () => {
    it('Feliz: proveedor en cuenta corriente, 30 días, USD', async () => {
      const f = await createTenantWithUser('ccp03_feliz')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')

      const { error } = await admin.rpc('sp_set_condicion_proveedor', {
        p_id_proveedor: prov.id_proveedor,
        p_condicion: 'cuenta_corriente',
        p_plazo_dias: 30,
        p_moneda: 'USD',
      })
      expect(error).toBeNull()
    })

    it('REQ-CCP-03 N1: sin cuenta_corriente.editar (con inventario.editar) → no-permission', async () => {
      const f = await createTenantWithUser('ccp03_n1')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')
      const invEdit = await crearUsuarioConPermisos(
        f,
        { inventario: ['ver', 'editar', 'ver_proveedores'] },
        'invedit',
      )

      const { error } = await invEdit.client.rpc('sp_set_condicion_proveedor', {
        p_id_proveedor: prov.id_proveedor,
        p_condicion: 'contado',
      })
      expect(error?.message).toBe('no-permission')
    })

    it('REQ-CCP-03 N2: proveedor de otro tenant → proveedor-not-found', async () => {
      const f = await createTenantWithUser('ccp03_n2a')
      const fOtro = await createTenantWithUser('ccp03_n2b')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const provOtro = await crearProveedor(fOtro.serviceRole, fOtro.tenantId, 'POtro')

      const { error } = await admin.rpc('sp_set_condicion_proveedor', {
        p_id_proveedor: provOtro.id_proveedor,
        p_condicion: 'contado',
      })
      expect(error?.message).toBe('proveedor-not-found')
    })

    it('REQ-CCP-03 N3: módulo apagado → module-disabled', async () => {
      const f = await createTenantWithUser('ccp03_n3')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')

      const { error } = await admin.rpc('sp_set_condicion_proveedor', {
        p_id_proveedor: prov.id_proveedor,
        p_condicion: 'cuenta_corriente',
        p_plazo_dias: 30,
        p_moneda: 'USD',
      })
      expect(error?.message).toBe('module-disabled')
    })

    it('REQ-CCP-03 N4: plazo inválido y moneda inválida', async () => {
      const f = await createTenantWithUser('ccp03_n4')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')

      for (const plazo of [0, -5, 366]) {
        const { error } = await admin.rpc('sp_set_condicion_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_condicion: 'cuenta_corriente',
          p_plazo_dias: plazo,
          p_moneda: 'ARS',
        })
        expect(error?.message).toBe('plazo-invalido')
      }

      const { error: eContadoPlazo } = await admin.rpc('sp_set_condicion_proveedor', {
        p_id_proveedor: prov.id_proveedor,
        p_condicion: 'contado',
        p_plazo_dias: 10,
        p_moneda: 'ARS',
      })
      expect(eContadoPlazo?.message).toBe('plazo-invalido')

      const { error: eMon } = await admin.rpc('sp_set_condicion_proveedor', {
        p_id_proveedor: prov.id_proveedor,
        p_condicion: 'cuenta_corriente',
        p_plazo_dias: 15,
        p_moneda: 'EUR',
      })
      expect(eMon?.message).toBe('moneda-invalida')
    })
  })

  describe('REQ-CCP-04 y REQ-CCP-11 (M1) — Triggers en PostgREST directo', () => {
    it('REQ-CCP-04 N1 (sin remito): vendedor sin cuenta_corriente.editar con paquete encendido', async () => {
      const f = await createTenantWithUser('ccp04_vend')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const provContado = await crearProveedor(f.serviceRole, f.tenantId, 'PContado')
      const provCc = await crearProveedor(f.serviceRole, f.tenantId, 'PCc')
      const vend = await crearUsuarioConPermisos(
        f,
        { inventario: ['ver', 'crear', 'ver_proveedores'] },
        'vend',
      )

      await unwrapRpc(
        'set contado',
        admin.rpc('sp_set_condicion_proveedor', {
          p_id_proveedor: provContado.id_proveedor,
          p_condicion: 'contado',
          p_moneda: 'ARS',
        }),
      )
      await unwrapRpc(
        'set cc',
        admin.rpc('sp_set_condicion_proveedor', {
          p_id_proveedor: provCc.id_proveedor,
          p_condicion: 'cuenta_corriente',
          p_plazo_dias: null,
          p_moneda: 'ARS',
        }),
      )

      // Proveedor de contado pasa
      const { error: eContadoOk } = await vend.client.from('ingreso_mercaderia').insert({
        id_tenant: f.tenantId,
        id_proveedor: provContado.id_proveedor,
        tipo_ingreso: 'compra',
        condicion_pago: 'contado',
        moneda: 'ARS',
      })
      expect(eContadoOk).toBeNull()

      // Proveedor con condición habitual de cuenta corriente (sin plazo) pasa
      const { error: eCcOk } = await vend.client.from('ingreso_mercaderia').insert({
        id_tenant: f.tenantId,
        id_proveedor: provCc.id_proveedor,
        tipo_ingreso: 'compra',
        condicion_pago: 'cuenta_corriente',
        moneda: 'ARS',
        fecha_vencimiento: null,
      })
      expect(eCcOk).toBeNull()

      // Otra condición (cuenta_corriente para proveedor contado) → no-permission
      const { error: eOtraCond } = await vend.client.from('ingreso_mercaderia').insert({
        id_tenant: f.tenantId,
        id_proveedor: provContado.id_proveedor,
        tipo_ingreso: 'compra',
        condicion_pago: 'cuenta_corriente',
        moneda: 'ARS',
      })
      expect(eOtraCond?.message).toBe('no-permission')

      // Otro vencimiento (vencimiento para proveedor sin plazo) → no-permission
      const { error: eOtroVenc } = await vend.client.from('ingreso_mercaderia').insert({
        id_tenant: f.tenantId,
        id_proveedor: provCc.id_proveedor,
        tipo_ingreso: 'compra',
        condicion_pago: 'cuenta_corriente',
        moneda: 'ARS',
        fecha_vencimiento: '2026-06-01',
      })
      expect(eOtroVenc?.message).toBe('no-permission')
    })

    it('REQ-CCP-04 N1 (con remito): vendedor que carga otra parte pasa con la condición de la primera parte', async () => {
      const f = await createTenantWithUser('ccp04_parte')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')
      const vend = await crearUsuarioConPermisos(
        f,
        { inventario: ['ver', 'crear', 'ver_proveedores'] },
        'vend',
      )

      // El proveedor es de contado, pero el admin creó la parte 1 en cuenta_corriente.
      const { error: eP1 } = await admin.from('ingreso_mercaderia').insert({
        id_tenant: f.tenantId,
        id_proveedor: prov.id_proveedor,
        tipo_ingreso: 'compra',
        numero_remito: 'REM-001',
        numero_parte: 1,
        condicion_pago: 'cuenta_corriente',
        moneda: 'ARS',
        fecha_vencimiento: '2026-04-30',
      })
      expect(eP1).toBeNull()

      // Vendedor carga la parte 2 heredando la condición y vencimiento de la parte 1 → pasa.
      const { error: eP2 } = await vend.client.from('ingreso_mercaderia').insert({
        id_tenant: f.tenantId,
        id_proveedor: prov.id_proveedor,
        tipo_ingreso: 'compra',
        numero_remito: 'REM-001',
        numero_parte: 2,
        condicion_pago: 'cuenta_corriente',
        moneda: 'ARS',
        fecha_vencimiento: '2026-04-30',
      })
      expect(eP2).toBeNull()
    })

    it('REQ-CCP-04 N1/N3/N4 y REQ-CCP-11 N5: UPDATE de cada columna, módulo apagado, consignación/sin proveedor y DELETE con pagos', async () => {
      const f = await createTenantWithUser('ccp04_trig')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')
      const prod = await crearProducto(f.serviceRole, f.tenantId, 'P')
      const vend = await crearUsuarioConPermisos(
        f,
        { inventario: ['ver', 'crear', 'eliminar', 'ver_proveedores'] },
        'vend',
      )

      // REQ-CCP-04 N3: módulo apagado, pedir cuenta_corriente directo → module-disabled
      const { error: eModOff } = await admin.from('ingreso_mercaderia').insert({
        id_tenant: f.tenantId,
        id_proveedor: prov.id_proveedor,
        tipo_ingreso: 'compra',
        condicion_pago: 'cuenta_corriente',
        moneda: 'ARS',
      })
      expect(eModOff?.message).toBe('module-disabled')

      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')

      // REQ-CCP-04 N4: consignación, sin proveedor, o sin moneda → condicion-pago-invalida
      const { error: eCons } = await admin.from('ingreso_mercaderia').insert({
        id_tenant: f.tenantId,
        id_proveedor: prov.id_proveedor,
        tipo_ingreso: 'consignacion',
        condicion_pago: 'cuenta_corriente',
        moneda: 'ARS',
      })
      expect(eCons?.message).toBe('condicion-pago-invalida')

      const { error: eSinProv } = await admin.from('ingreso_mercaderia').insert({
        id_tenant: f.tenantId,
        id_proveedor: null,
        tipo_ingreso: 'compra',
        condicion_pago: 'cuenta_corriente',
        moneda: 'ARS',
      })
      expect(eSinProv?.message).toBe('condicion-pago-invalida')

      const { error: eSinMon } = await admin.from('ingreso_mercaderia').insert({
        id_tenant: f.tenantId,
        id_proveedor: prov.id_proveedor,
        tipo_ingreso: 'compra',
        condicion_pago: 'cuenta_corriente',
        moneda: null,
      })
      expect(eSinMon?.message).toBe('condicion-pago-invalida')

      // UPDATE de cada columna por separado sin cuenta_corriente.editar → no-permission
      const ing = unwrapFixture(
        'ing vend',
        await vend.client
          .from('ingreso_mercaderia')
          .insert({
            id_tenant: f.tenantId,
            id_proveedor: prov.id_proveedor,
            tipo_ingreso: 'compra',
            condicion_pago: 'contado',
            moneda: 'ARS',
          })
          .select('id_ingreso')
          .single(),
      )

      const { error: eUpdCond } = await vend.client
        .from('ingreso_mercaderia')
        .update({ condicion_pago: 'cuenta_corriente' })
        .eq('id_ingreso', ing.id_ingreso)
      expect(eUpdCond?.message).toBe('no-permission')

      const { error: eUpdMon } = await vend.client
        .from('ingreso_mercaderia')
        .update({ moneda: 'USD' })
        .eq('id_ingreso', ing.id_ingreso)
      expect(eUpdMon?.message).toBe('no-permission')

      const { error: eUpdVenc } = await vend.client
        .from('ingreso_mercaderia')
        .update({ fecha_vencimiento: '2026-05-01' })
        .eq('id_ingreso', ing.id_ingreso)
      expect(eUpdVenc?.message).toBe('no-permission')

      // REQ-CCP-11 N5: DELETE directo sobre ingreso en cuenta corriente con pago vigente → cargo-con-pagos
      const { idIngreso: idIngCc } = await crearIngresoConfirmado({
        serviceRole: f.serviceRole,
        tenantId: f.tenantId,
        adminClient: admin,
        idProveedor: prov.id_proveedor,
        condicionPago: 'cuenta_corriente',
        moneda: 'ARS',
        lineas: [{ idProducto: prod.id_producto, cantidad: 1, costoUnitarioArs: 1000 }],
        sellarCargo: true,
      })
      const cargo = unwrapFixture(
        'cargo',
        await f.serviceRole
          .from('cargo_proveedor')
          .select('id_cargo')
          .eq('id_ingreso', idIngCc)
          .single(),
      )
      await unwrapRpc(
        'pago',
        admin.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_fecha: '2026-03-01',
          p_moneda_deuda: 'ARS',
          p_moneda_entrega: 'ARS',
          p_monto_entrega: 500,
          p_medio_pago: 'efectivo',
          p_id_cargo: cargo.id_cargo,
        }),
      )

      const { error: eDel } = await vend.client
        .from('ingreso_mercaderia')
        .delete()
        .eq('id_ingreso', idIngCc)
      expect(eDel?.message).toBe('cargo-con-pagos')
    })
  })

  describe('REQ-CCP-07 — Registrar pago y paridad de conversión', () => {
    it('Feliz + Paridad de las 4 filas de conversión', async () => {
      const f = await createTenantWithUser('ccp07_paridad')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')

      const casos = [
        { monedaDeuda: 'ARS' as const, monedaEntrega: 'ARS' as const, montoEntrega: 10000, cotizacion: null },
        { monedaDeuda: 'USD' as const, monedaEntrega: 'ARS' as const, montoEntrega: 150000, cotizacion: 1500 },
        { monedaDeuda: 'USD' as const, monedaEntrega: 'USD' as const, montoEntrega: 60, cotizacion: 1600 },
        { monedaDeuda: 'ARS' as const, monedaEntrega: 'USD' as const, montoEntrega: 50.55, cotizacion: 1350.25 },
      ]

      for (const c of casos) {
        const preview = calcularAplicacionPago(c)
        const idPago = await unwrapRpc(
          'sp_registrar_pago_proveedor',
          admin.rpc('sp_registrar_pago_proveedor', {
            p_id_proveedor: prov.id_proveedor,
            p_fecha: '2026-03-10',
            p_moneda_deuda: c.monedaDeuda,
            p_moneda_entrega: c.monedaEntrega,
            p_monto_entrega: c.montoEntrega,
            p_cotizacion: c.cotizacion,
            p_medio_pago: 'transferencia',
          }),
        )
        const row = unwrapFixture(
          'pago_proveedor',
          await f.serviceRole
            .from('pago_proveedor')
            .select('monto_aplicado, monto_ars')
            .eq('id_pago', idPago)
            .single(),
        )
        expect(Number(row.monto_aplicado)).toBe(preview.montoAplicado)
        expect(Number(row.monto_ars)).toBe(preview.montoArs)
      }
    })

    it('REQ-CCP-07 N1: sin cuenta_corriente.pagar → no-permission', async () => {
      const f = await createTenantWithUser('ccp07_n1')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')
      const soloVer = await crearUsuarioConPermisos(f, { cuenta_corriente: ['ver'] }, 'ver')

      const { error } = await soloVer.client.rpc('sp_registrar_pago_proveedor', {
        p_id_proveedor: prov.id_proveedor,
        p_fecha: '2026-03-01',
        p_moneda_deuda: 'ARS',
        p_moneda_entrega: 'ARS',
        p_monto_entrega: 100,
        p_medio_pago: 'efectivo',
      })
      expect(error?.message).toBe('no-permission')
    })

    it('REQ-CCP-07 N2: proveedor, cuenta o cargo de otro tenant → *-not-found', async () => {
      const f = await createTenantWithUser('ccp07_n2a')
      const fOtro = await createTenantWithUser('ccp07_n2b')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      await habilitarModulo(fOtro.serviceRole, fOtro.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const adminOtro = await signInAs(fOtro)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')
      const provOtro = await crearProveedor(fOtro.serviceRole, fOtro.tenantId, 'POtro')
      const ctaOtro = await crearCuentaDestino(fOtro.serviceRole, fOtro.tenantId, 'CtaOtro')
      const cargoOtro = await unwrapRpc(
        'cargo otro',
        adminOtro.rpc('sp_registrar_saldo_inicial_proveedor', {
          p_id_proveedor: provOtro.id_proveedor,
          p_moneda: 'ARS',
          p_monto: 1000,
          p_fecha: '2026-03-01',
        }),
      )

      const { error: eProv } = await admin.rpc('sp_registrar_pago_proveedor', {
        p_id_proveedor: provOtro.id_proveedor,
        p_fecha: '2026-03-01',
        p_moneda_deuda: 'ARS',
        p_moneda_entrega: 'ARS',
        p_monto_entrega: 100,
        p_medio_pago: 'efectivo',
      })
      expect(eProv?.message).toBe('proveedor-not-found')

      const { error: eCta } = await admin.rpc('sp_registrar_pago_proveedor', {
        p_id_proveedor: prov.id_proveedor,
        p_fecha: '2026-03-01',
        p_moneda_deuda: 'ARS',
        p_moneda_entrega: 'ARS',
        p_monto_entrega: 100,
        p_medio_pago: 'efectivo',
        p_id_cuenta_destino: ctaOtro.id_cuenta_destino,
      })
      expect(eCta?.message).toBe('cuenta-not-found')

      const { error: eCargo } = await admin.rpc('sp_registrar_pago_proveedor', {
        p_id_proveedor: prov.id_proveedor,
        p_fecha: '2026-03-01',
        p_moneda_deuda: 'ARS',
        p_moneda_entrega: 'ARS',
        p_monto_entrega: 100,
        p_medio_pago: 'efectivo',
        p_id_cargo: cargoOtro,
      })
      expect(eCargo?.message).toBe('cargo-not-found')
    })

    it('REQ-CCP-07 N3: módulo apagado → module-disabled', async () => {
      const f = await createTenantWithUser('ccp07_n3')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')

      const { error } = await admin.rpc('sp_registrar_pago_proveedor', {
        p_id_proveedor: prov.id_proveedor,
        p_fecha: '2026-03-01',
        p_moneda_deuda: 'ARS',
        p_moneda_entrega: 'ARS',
        p_monto_entrega: 100,
        p_medio_pago: 'efectivo',
      })
      expect(error?.message).toBe('module-disabled')
    })

    it('REQ-CCP-07 N4: doble clic en paralelo con el mismo p_id_operacion → un solo pago y el mismo id', async () => {
      const f = await createTenantWithUser('ccp07_n4')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')
      const idOp = randomUUID()

      const [r1, r2] = await Promise.all([
        admin.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_fecha: '2026-03-01',
          p_moneda_deuda: 'ARS',
          p_moneda_entrega: 'ARS',
          p_monto_entrega: 500,
          p_medio_pago: 'efectivo',
          p_id_operacion: idOp,
        }),
        admin.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_fecha: '2026-03-01',
          p_moneda_deuda: 'ARS',
          p_moneda_entrega: 'ARS',
          p_monto_entrega: 500,
          p_medio_pago: 'efectivo',
          p_id_operacion: idOp,
        }),
      ])
      expect(r1.error).toBeNull()
      expect(r2.error).toBeNull()
      expect(r1.data).toBe(r2.data)
    })

    it('REQ-CCP-07 N5: monto inválido, redondea a 0, falta cotización y fecha futura', async () => {
      const f = await createTenantWithUser('ccp07_n5')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')

      for (const monto of [0, -10]) {
        const { error } = await admin.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_fecha: '2026-03-01',
          p_moneda_deuda: 'ARS',
          p_moneda_entrega: 'ARS',
          p_monto_entrega: monto,
          p_medio_pago: 'efectivo',
        })
        expect(error?.message).toBe('monto-invalido')
      }

      const { error: eRedondea0 } = await admin.rpc('sp_registrar_pago_proveedor', {
        p_id_proveedor: prov.id_proveedor,
        p_fecha: '2026-03-01',
        p_moneda_deuda: 'USD',
        p_moneda_entrega: 'ARS',
        p_monto_entrega: 1,
        p_cotizacion: 1500,
        p_medio_pago: 'efectivo',
      })
      expect(eRedondea0?.message).toBe('monto-invalido')

      const { error: eSinCot } = await admin.rpc('sp_registrar_pago_proveedor', {
        p_id_proveedor: prov.id_proveedor,
        p_fecha: '2026-03-01',
        p_moneda_deuda: 'USD',
        p_moneda_entrega: 'ARS',
        p_monto_entrega: 1500,
        p_medio_pago: 'efectivo',
      })
      expect(eSinCot?.message).toBe('cotizacion-requerida')

      const { error: eFutura } = await admin.rpc('sp_registrar_pago_proveedor', {
        p_id_proveedor: prov.id_proveedor,
        p_fecha: '2099-01-01',
        p_moneda_deuda: 'ARS',
        p_moneda_entrega: 'ARS',
        p_monto_entrega: 100,
        p_medio_pago: 'efectivo',
      })
      expect(eFutura?.message).toBe('fecha-invalida')
    })

    it('REQ-CCP-07 N6: cargo de otro proveedor o de otra moneda → cargo-invalido', async () => {
      const f = await createTenantWithUser('ccp07_n6')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov1 = await crearProveedor(f.serviceRole, f.tenantId, 'P1')
      const prov2 = await crearProveedor(f.serviceRole, f.tenantId, 'P2')

      const cargoUsd = await unwrapRpc(
        'saldo inicial',
        admin.rpc('sp_registrar_saldo_inicial_proveedor', {
          p_id_proveedor: prov2.id_proveedor,
          p_moneda: 'USD',
          p_monto: 100,
          p_fecha: '2026-03-01',
        }),
      )

      const { error: eOtroProv } = await admin.rpc('sp_registrar_pago_proveedor', {
        p_id_proveedor: prov1.id_proveedor,
        p_fecha: '2026-03-01',
        p_moneda_deuda: 'USD',
        p_moneda_entrega: 'USD',
        p_monto_entrega: 10,
        p_cotizacion: 1500,
        p_medio_pago: 'efectivo',
        p_id_cargo: cargoUsd,
      })
      expect(eOtroProv?.message).toBe('cargo-invalido')

      const { error: eOtraMon } = await admin.rpc('sp_registrar_pago_proveedor', {
        p_id_proveedor: prov2.id_proveedor,
        p_fecha: '2026-03-01',
        p_moneda_deuda: 'ARS',
        p_moneda_entrega: 'ARS',
        p_monto_entrega: 100,
        p_medio_pago: 'efectivo',
        p_id_cargo: cargoUsd,
      })
      expect(eOtraMon?.message).toBe('cargo-invalido')
    })

    it('REQ-CCP-07 N7 y N8: pago mayor al saldo a proveedor dado de baja → OK y saldo a favor', async () => {
      const f = await createTenantWithUser('ccp07_n78')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const provBaja = await crearProveedor(f.serviceRole, f.tenantId, 'PBaja', false)

      await unwrapRpc(
        'saldo inicial',
        admin.rpc('sp_registrar_saldo_inicial_proveedor', {
          p_id_proveedor: provBaja.id_proveedor,
          p_moneda: 'USD',
          p_monto: 100,
          p_fecha: '2026-03-01',
        }),
      )

      await unwrapRpc(
        'pago mayor al saldo',
        admin.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: provBaja.id_proveedor,
          p_fecha: '2026-03-01',
          p_moneda_deuda: 'USD',
          p_moneda_entrega: 'USD',
          p_monto_entrega: 150,
          p_cotizacion: 1500,
          p_medio_pago: 'efectivo',
        }),
      )

      const provs = await unwrapRpc('rf_cta_cte_proveedores', admin.rpc('rf_cta_cte_proveedores'))
      const row = (provs as Array<{ id_proveedor: string; saldo: number }>).find(
        (r) => r.id_proveedor === provBaja.id_proveedor,
      )
      expect(Number(row?.saldo)).toBe(-50)
    })
  })

  describe('REQ-CCP-08 — Anular un pago', () => {
    it('REQ-CCP-08 N1: sin cuenta_corriente.pagar → no-permission', async () => {
      const f = await createTenantWithUser('ccp08_n1')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')
      const idPago = await unwrapRpc(
        'pago',
        admin.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_fecha: '2026-03-02',
          p_moneda_deuda: 'ARS',
          p_moneda_entrega: 'ARS',
          p_monto_entrega: 400,
          p_medio_pago: 'efectivo',
        }),
      )
      const soloVer = await crearUsuarioConPermisos(f, { cuenta_corriente: ['ver'] }, 'ver')
      const { error } = await soloVer.client.rpc('sp_anular_pago_proveedor', {
        p_id_pago: idPago,
        p_motivo: 'error',
      })
      expect(error?.message).toBe('no-permission')
    })

    it('REQ-CCP-08 N2: pago de otro tenant → pago-not-found', async () => {
      const f = await createTenantWithUser('ccp08_n2a')
      const fOtro = await createTenantWithUser('ccp08_n2b')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      await habilitarModulo(fOtro.serviceRole, fOtro.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const adminOtro = await signInAs(fOtro)
      const provOtro = await crearProveedor(fOtro.serviceRole, fOtro.tenantId, 'POtro')
      const idPagoOtro = await unwrapRpc(
        'pago otro',
        adminOtro.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: provOtro.id_proveedor,
          p_fecha: '2026-03-02',
          p_moneda_deuda: 'ARS',
          p_moneda_entrega: 'ARS',
          p_monto_entrega: 100,
          p_medio_pago: 'efectivo',
        }),
      )

      const { error } = await admin.rpc('sp_anular_pago_proveedor', {
        p_id_pago: idPagoOtro,
        p_motivo: 'error',
      })
      expect(error?.message).toBe('pago-not-found')
    })

    it('REQ-CCP-08 N3: motivo vacío o > 200 caracteres → motivo-invalido', async () => {
      const f = await createTenantWithUser('ccp08_n3')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')
      const idPago = await unwrapRpc(
        'pago',
        admin.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_fecha: '2026-03-02',
          p_moneda_deuda: 'ARS',
          p_moneda_entrega: 'ARS',
          p_monto_entrega: 100,
          p_medio_pago: 'efectivo',
        }),
      )

      const { error: eVacio } = await admin.rpc('sp_anular_pago_proveedor', {
        p_id_pago: idPago,
        p_motivo: '   ',
      })
      expect(eVacio?.message).toBe('motivo-invalido')

      const { error: eLargo } = await admin.rpc('sp_anular_pago_proveedor', {
        p_id_pago: idPago,
        p_motivo: 'x'.repeat(201),
      })
      expect(eLargo?.message).toBe('motivo-invalido')
    })

    it('REQ-CCP-08 N4: anular dos veces en paralelo → pago-ya-anulado; UPDATE/DELETE por usuario con permisos deja fila intacta', async () => {
      const f = await createTenantWithUser('ccp08_n4')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')
      const idPago = await unwrapRpc(
        'pago',
        admin.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_fecha: '2026-03-02',
          p_moneda_deuda: 'ARS',
          p_moneda_entrega: 'ARS',
          p_monto_entrega: 400,
          p_medio_pago: 'efectivo',
        }),
      )

      // UPDATE y DELETE directo por usuario con permisos (admin): RLS/grants bloquean y la fila queda intacta
      await admin
        .from('pago_proveedor')
        .update({ monto_entrega: 1 })
        .eq('id_pago', idPago)

      await admin
        .from('pago_proveedor')
        .delete()
        .eq('id_pago', idPago)

      const { error: eUpdSrv } = await f.serviceRole
        .from('pago_proveedor')
        .update({ monto_entrega: 1 })
        .eq('id_pago', idPago)
      expect(eUpdSrv?.message).toBe('pago-proveedor-inmutable')

      const { error: eDelSrv } = await f.serviceRole
        .from('pago_proveedor')
        .delete()
        .eq('id_pago', idPago)
      expect(eDelSrv?.message).toBe('pago-proveedor-inmutable')

      // La fila sigue intacta
      const pagoIntacto = unwrapFixture(
        'pago intacto',
        await f.serviceRole
          .from('pago_proveedor')
          .select('id_pago, monto_entrega')
          .eq('id_pago', idPago)
          .single(),
      )
      expect(Number(pagoIntacto.monto_entrega)).toBe(400)

      // Anular en paralelo
      const [a1, a2] = await Promise.all([
        admin.rpc('sp_anular_pago_proveedor', { p_id_pago: idPago, p_motivo: 'duplicado' }),
        admin.rpc('sp_anular_pago_proveedor', { p_id_pago: idPago, p_motivo: 'duplicado' }),
      ])
      const errores = [a1.error?.message, a2.error?.message].filter(Boolean)
      expect(errores).toEqual(['pago-ya-anulado'])
    })

    it('REQ-CCP-08 N5: eliminar cargo con pago dirigido vigente → cargo-con-pagos; tras anularlo → id_cargo pasa a null', async () => {
      const f = await createTenantWithUser('ccp08_n5')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')

      const idCargo = await unwrapRpc(
        'saldo inicial',
        admin.rpc('sp_registrar_saldo_inicial_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_moneda: 'ARS',
          p_monto: 1000,
          p_fecha: '2026-03-01',
        }),
      )
      const idPago = await unwrapRpc(
        'pago',
        admin.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_fecha: '2026-03-02',
          p_moneda_deuda: 'ARS',
          p_moneda_entrega: 'ARS',
          p_monto_entrega: 400,
          p_medio_pago: 'efectivo',
          p_id_cargo: idCargo,
        }),
      )

      const { error: eVig } = await admin.rpc('sp_eliminar_saldo_inicial_proveedor', {
        p_id_cargo: idCargo,
      })
      expect(eVig?.message).toBe('cargo-con-pagos')

      await unwrapRpc(
        'anular',
        admin.rpc('sp_anular_pago_proveedor', { p_id_pago: idPago, p_motivo: 'error' }),
      )

      await unwrapRpc(
        'eliminar saldo inicial',
        admin.rpc('sp_eliminar_saldo_inicial_proveedor', { p_id_cargo: idCargo }),
      )

      const pagoTras = unwrapFixture(
        'pago tras eliminar cargo',
        await f.serviceRole
          .from('pago_proveedor')
          .select('id_pago, id_cargo')
          .eq('id_pago', idPago)
          .single(),
      )
      expect(pagoTras.id_cargo).toBeNull()
    })

    it('Cascada de tenant: borrar un tenant con cargos, pagos y anulación funciona', async () => {
      const f = await createTenantWithUser('ccp_del_tenant')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')

      const idCargo = await unwrapRpc(
        'saldo inicial',
        admin.rpc('sp_registrar_saldo_inicial_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_moneda: 'ARS',
          p_monto: 1000,
          p_fecha: '2026-03-01',
        }),
      )
      const idPago = await unwrapRpc(
        'pago',
        admin.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_fecha: '2026-03-02',
          p_moneda_deuda: 'ARS',
          p_moneda_entrega: 'ARS',
          p_monto_entrega: 300,
          p_medio_pago: 'efectivo',
          p_id_cargo: idCargo,
        }),
      )
      await unwrapRpc(
        'anular',
        admin.rpc('sp_anular_pago_proveedor', { p_id_pago: idPago, p_motivo: 'error' }),
      )

      const { error: eDelTenant } = await f.serviceRole
        .from('tenant')
        .delete()
        .eq('id_tenant', f.tenantId)
      expect(eDelTenant).toBeNull()
    })
  })

  describe('REQ-CCP-09 — Saldo inicial', () => {
    it('Feliz: eliminar un saldo inicial sin pagos borra el cargo, actualiza el saldo y audita el monto', async () => {
      const f = await createTenantWithUser('ccp09_feliz')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')

      const idCargo = await unwrapRpc(
        'registrar saldo inicial',
        admin.rpc('sp_registrar_saldo_inicial_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_moneda: 'ARS',
          p_monto: 1234.56,
          p_fecha: '2026-03-01',
        }),
      )

      await unwrapRpc(
        'eliminar saldo inicial',
        admin.rpc('sp_eliminar_saldo_inicial_proveedor', { p_id_cargo: idCargo }),
      )

      const { data: cargoRestante } = await f.serviceRole
        .from('cargo_proveedor')
        .select('id_cargo')
        .eq('id_cargo', idCargo)
      expect(cargoRestante).toEqual([])

      const provs = await unwrapRpc('rf_cta_cte_proveedores', admin.rpc('rf_cta_cte_proveedores'))
      expect(provs).toEqual([])

      const audit = unwrapFixture(
        'auditoria eliminar_saldo_inicial',
        await f.serviceRole
          .from('auditoria')
          .select('accion, cambios')
          .eq('id_tenant', f.tenantId)
          .eq('entidad', 'cargo_proveedor')
          .eq('entidad_id', idCargo)
          .eq('accion', 'eliminar_saldo_inicial')
          .single(),
      )
      expect(Number((audit.cambios as { total_eliminado: number }).total_eliminado)).toBe(1234.56)
    })

    it('REQ-CCP-09 N1: sin cuenta_corriente.editar → no-permission', async () => {
      const f = await createTenantWithUser('ccp09_n1')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')
      const soloVer = await crearUsuarioConPermisos(f, { cuenta_corriente: ['ver'] }, 'ver')

      const { error } = await soloVer.client.rpc('sp_registrar_saldo_inicial_proveedor', {
        p_id_proveedor: prov.id_proveedor,
        p_moneda: 'ARS',
        p_monto: 1000,
        p_fecha: '2026-03-01',
      })
      expect(error?.message).toBe('no-permission')
    })

    it('REQ-CCP-09 N2: proveedor de otro tenant → proveedor-not-found', async () => {
      const f = await createTenantWithUser('ccp09_n2a')
      const fOtro = await createTenantWithUser('ccp09_n2b')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const provOtro = await crearProveedor(fOtro.serviceRole, fOtro.tenantId, 'POtro')

      const { error } = await admin.rpc('sp_registrar_saldo_inicial_proveedor', {
        p_id_proveedor: provOtro.id_proveedor,
        p_moneda: 'ARS',
        p_monto: 1000,
        p_fecha: '2026-03-01',
      })
      expect(error?.message).toBe('proveedor-not-found')
    })

    it('REQ-CCP-09 N3: módulo apagado → module-disabled', async () => {
      const f = await createTenantWithUser('ccp09_n3')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')

      const { error } = await admin.rpc('sp_registrar_saldo_inicial_proveedor', {
        p_id_proveedor: prov.id_proveedor,
        p_moneda: 'ARS',
        p_monto: 1000,
        p_fecha: '2026-03-01',
      })
      expect(error?.message).toBe('module-disabled')
    })

    it('REQ-CCP-09 N4: saldo inicial duplicado, monto 0.001 y eliminación bloqueada si saldo queda negativo', async () => {
      const f = await createTenantWithUser('ccp09_n4')
      const fOtro = await createTenantWithUser('ccp09_n4_otro')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      await habilitarModulo(fOtro.serviceRole, fOtro.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const adminOtro = await signInAs(fOtro)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')
      const provOtro = await crearProveedor(fOtro.serviceRole, fOtro.tenantId, 'POtro')

      // Monto 0.001 redondea a 0 → monto-invalido
      const { error: eRedondea0 } = await admin.rpc('sp_registrar_saldo_inicial_proveedor', {
        p_id_proveedor: prov.id_proveedor,
        p_moneda: 'ARS',
        p_monto: 0.001,
        p_fecha: '2026-03-01',
      })
      expect(eRedondea0?.message).toBe('monto-invalido')

      const idCargo = await unwrapRpc(
        'saldo inicial',
        admin.rpc('sp_registrar_saldo_inicial_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_moneda: 'ARS',
          p_monto: 1000,
          p_fecha: '2026-03-01',
        }),
      )

      const { error: eDup } = await admin.rpc('sp_registrar_saldo_inicial_proveedor', {
        p_id_proveedor: prov.id_proveedor,
        p_moneda: 'ARS',
        p_monto: 2000,
        p_fecha: '2026-03-01',
      })
      expect(eDup?.message).toBe('saldo-inicial-duplicado')

      const cargoOtro = await unwrapRpc(
        'saldo inicial otro',
        adminOtro.rpc('sp_registrar_saldo_inicial_proveedor', {
          p_id_proveedor: provOtro.id_proveedor,
          p_moneda: 'ARS',
          p_monto: 500,
          p_fecha: '2026-03-01',
        }),
      )
      const { error: eOtroCargo } = await admin.rpc('sp_eliminar_saldo_inicial_proveedor', {
        p_id_cargo: cargoOtro,
      })
      expect(eOtroCargo?.message).toBe('cargo-not-found')

      await unwrapRpc(
        'pago sin dirigir',
        admin.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_fecha: '2026-03-02',
          p_moneda_deuda: 'ARS',
          p_moneda_entrega: 'ARS',
          p_monto_entrega: 300,
          p_medio_pago: 'efectivo',
        }),
      )
      const { error: eNeg } = await admin.rpc('sp_eliminar_saldo_inicial_proveedor', {
        p_id_cargo: idCargo,
      })
      expect(eNeg?.message).toBe('cargo-con-pagos')
    })
  })

  describe('REQ-CCP-10 — Cambiar condición de ingreso confirmado (incl. N6)', () => {
    it('REQ-CCP-10 N1: sin cuenta_corriente.editar → no-permission', async () => {
      const f = await createTenantWithUser('ccp10_n1')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')
      const prod = await crearProducto(f.serviceRole, f.tenantId, 'Prod')
      const { idIngreso } = await crearIngresoConfirmado({
        serviceRole: f.serviceRole,
        tenantId: f.tenantId,
        adminClient: admin,
        idProveedor: prov.id_proveedor,
        lineas: [{ idProducto: prod.id_producto, cantidad: 1, costoUnitarioArs: 1000 }],
      })

      const soloVer = await crearUsuarioConPermisos(f, { cuenta_corriente: ['ver'] }, 'ver')
      const { error } = await soloVer.client.rpc('sp_cambiar_condicion_ingreso', {
        p_id_ingreso: idIngreso,
        p_condicion: 'cuenta_corriente',
      })
      expect(error?.message).toBe('no-permission')
    })

    it('REQ-CCP-10 N2: ingreso de otro tenant → ingreso-not-found; borrador → ingreso-no-confirmado', async () => {
      const f = await createTenantWithUser('ccp10_n2a')
      const fOtro = await createTenantWithUser('ccp10_n2b')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const adminOtro = await signInAs(fOtro)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')
      const provOtro = await crearProveedor(fOtro.serviceRole, fOtro.tenantId, 'POtro')
      const prodOtro = await crearProducto(fOtro.serviceRole, fOtro.tenantId, 'ProdOtro')

      const { idIngreso: idIngOtro } = await crearIngresoConfirmado({
        serviceRole: fOtro.serviceRole,
        tenantId: fOtro.tenantId,
        adminClient: adminOtro,
        idProveedor: provOtro.id_proveedor,
        lineas: [{ idProducto: prodOtro.id_producto, cantidad: 1, costoUnitarioArs: 1000 }],
      })

      const { error: eOtro } = await admin.rpc('sp_cambiar_condicion_ingreso', {
        p_id_ingreso: idIngOtro,
        p_condicion: 'cuenta_corriente',
      })
      expect(eOtro?.message).toBe('ingreso-not-found')

      const ingBorrador = unwrapFixture(
        'ing borrador',
        await admin
          .from('ingreso_mercaderia')
          .insert({
            id_tenant: f.tenantId,
            id_proveedor: prov.id_proveedor,
            tipo_ingreso: 'compra',
            confirmado: false,
          })
          .select('id_ingreso')
          .single(),
      )
      const { error: eBorr } = await admin.rpc('sp_cambiar_condicion_ingreso', {
        p_id_ingreso: ingBorrador.id_ingreso,
        p_condicion: 'cuenta_corriente',
      })
      expect(eBorr?.message).toBe('ingreso-no-confirmado')
    })

    it('REQ-CCP-10 N3: módulo apagado → module-disabled; consignación o sin proveedor → condicion-pago-invalida', async () => {
      const f = await createTenantWithUser('ccp10_n3')
      const sa = await crearSuperAdmin(f.serviceRole)
      const { error: eConsOn } = await togglePaquete(
        f.serviceRole,
        f.tenantId,
        'consignacionProveedor',
        true,
        sa,
      )
      expect(eConsOn).toBeNull()
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')
      const prod = await crearProducto(f.serviceRole, f.tenantId, 'Prod')

      const { idIngreso: idCompra } = await crearIngresoConfirmado({
        serviceRole: f.serviceRole,
        tenantId: f.tenantId,
        adminClient: admin,
        idProveedor: prov.id_proveedor,
        lineas: [{ idProducto: prod.id_producto, cantidad: 1, costoUnitarioArs: 1000 }],
      })

      const { error: eModOff } = await admin.rpc('sp_cambiar_condicion_ingreso', {
        p_id_ingreso: idCompra,
        p_condicion: 'cuenta_corriente',
      })
      expect(eModOff?.message).toBe('module-disabled')

      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')

      const { idIngreso: idCons } = await crearIngresoConfirmado({
        serviceRole: f.serviceRole,
        tenantId: f.tenantId,
        adminClient: admin,
        idProveedor: prov.id_proveedor,
        tipoIngreso: 'consignacion',
        lineas: [{ idProducto: prod.id_producto, cantidad: 1, costoUnitarioArs: 1000 }],
      })
      const { error: eCons } = await admin.rpc('sp_cambiar_condicion_ingreso', {
        p_id_ingreso: idCons,
        p_condicion: 'cuenta_corriente',
      })
      expect(eCons?.message).toBe('condicion-pago-invalida')

      const { idIngreso: idSinProv } = await crearIngresoConfirmado({
        serviceRole: f.serviceRole,
        tenantId: f.tenantId,
        adminClient: admin,
        idProveedor: null,
        lineas: [{ idProducto: prod.id_producto, cantidad: 1, costoUnitarioArs: 1000 }],
      })
      const { error: eSinProv } = await admin.rpc('sp_cambiar_condicion_ingreso', {
        p_id_ingreso: idSinProv,
        p_condicion: 'cuenta_corriente',
      })
      expect(eSinProv?.message).toBe('condicion-pago-invalida')
    })

    it('REQ-CCP-10 N4: pasar a contado una factura de dos partes con pago vigente dirigido a una → cargo-con-pagos y ninguna parte cambia', async () => {
      const f = await createTenantWithUser('ccp10_n4')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')
      const prod1 = await crearProducto(f.serviceRole, f.tenantId, 'Prod1')
      const prod2 = await crearProducto(f.serviceRole, f.tenantId, 'Prod2')

      const { idIngreso: p1 } = await crearIngresoConfirmado({
        serviceRole: f.serviceRole,
        tenantId: f.tenantId,
        adminClient: admin,
        idProveedor: prov.id_proveedor,
        condicionPago: 'cuenta_corriente',
        moneda: 'ARS',
        numeroRemito: 'REM-2P',
        numeroParte: 1,
        lineas: [{ idProducto: prod1.id_producto, cantidad: 1, costoUnitarioArs: 1000 }],
        sellarCargo: true,
      })
      const { idIngreso: p2 } = await crearIngresoConfirmado({
        serviceRole: f.serviceRole,
        tenantId: f.tenantId,
        adminClient: admin,
        idProveedor: prov.id_proveedor,
        condicionPago: 'cuenta_corriente',
        moneda: 'ARS',
        numeroRemito: 'REM-2P',
        numeroParte: 2,
        lineas: [{ idProducto: prod2.id_producto, cantidad: 1, costoUnitarioArs: 2000 }],
        sellarCargo: true,
      })

      const cargoP2 = unwrapFixture(
        'cargo p2',
        await f.serviceRole
          .from('cargo_proveedor')
          .select('id_cargo')
          .eq('id_ingreso', p2)
          .single(),
      )
      await unwrapRpc(
        'pago dirigido a parte 2',
        admin.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_fecha: '2026-03-10',
          p_moneda_deuda: 'ARS',
          p_moneda_entrega: 'ARS',
          p_monto_entrega: 500,
          p_medio_pago: 'efectivo',
          p_id_cargo: cargoP2.id_cargo,
        }),
      )

      const { error: eN4 } = await admin.rpc('sp_cambiar_condicion_ingreso', {
        p_id_ingreso: p1,
        p_condicion: 'contado',
      })
      expect(eN4?.message).toBe('cargo-con-pagos')

      // Ninguna parte cambió
      const { data: partes } = await f.serviceRole
        .from('ingreso_mercaderia')
        .select('id_ingreso, condicion_pago')
        .in('id_ingreso', [p1, p2])
      expect(partes).toHaveLength(2)
      for (const parte of partes ?? []) {
        expect(parte.condicion_pago).toBe('cuenta_corriente')
      }
    })

    it('REQ-CCP-10 N5 y N6: factura vieja en USD cambiada sin inventario.ver_costos deduce USD; mezcla → moneda-ingreso-mezclada', async () => {
      const f = await createTenantWithUser('ccp10_n56')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'P1')
      const prod1 = await crearProducto(f.serviceRole, f.tenantId, 'Prod1')
      const prod2 = await crearProducto(f.serviceRole, f.tenantId, 'Prod2')

      // Ingreso viejo con moneda null y costo USD
      const { idIngreso: ingUsdViejo } = await crearIngresoConfirmado({
        serviceRole: f.serviceRole,
        tenantId: f.tenantId,
        adminClient: admin,
        idProveedor: prov.id_proveedor,
        condicionPago: 'contado',
        moneda: null,
        lineas: [
          {
            idProducto: prod1.id_producto,
            cantidad: 10,
            costoUnitarioArs: 28000,
            costoOriginalUsd: 20,
            cotizacionAplicada: 1400,
          },
        ],
      })

      // N6: operador con cuenta_corriente.editar y SIN inventario.ver_costos
      const editorSinCostos = await crearUsuarioConPermisos(
        f,
        { cuenta_corriente: ['ver', 'editar'] },
        'sin_costos',
      )
      await unwrapRpc(
        'sp_cambiar_condicion_ingreso sin ver_costos',
        editorSinCostos.client.rpc('sp_cambiar_condicion_ingreso', {
          p_id_ingreso: ingUsdViejo,
          p_condicion: 'cuenta_corriente',
          p_plazo_dias: 30,
        }),
      )

      const cargoUsd = unwrapFixture(
        'cargo usd',
        await f.serviceRole
          .from('cargo_proveedor')
          .select('id_cargo, moneda, total')
          .eq('id_ingreso', ingUsdViejo)
          .single(),
      )
      expect(cargoUsd.moneda).toBe('USD')
      expect(Number(cargoUsd.total)).toBe(200)

      // N5: mezcla USD y ARS en una factura → moneda-ingreso-mezclada
      const { idIngreso: ingMezcla } = await crearIngresoConfirmado({
        serviceRole: f.serviceRole,
        tenantId: f.tenantId,
        adminClient: admin,
        idProveedor: prov.id_proveedor,
        condicionPago: 'contado',
        moneda: null,
        lineas: [
          { idProducto: prod1.id_producto, cantidad: 1, costoUnitarioArs: 1000, costoOriginalUsd: null },
          {
            idProducto: prod2.id_producto,
            cantidad: 1,
            costoUnitarioArs: 14000,
            costoOriginalUsd: 10,
            cotizacionAplicada: 1400,
          },
        ],
      })

      const { error: eMezcla } = await admin.rpc('sp_cambiar_condicion_ingreso', {
        p_id_ingreso: ingMezcla,
        p_condicion: 'cuenta_corriente',
      })
      expect(eMezcla?.message).toBe('moneda-ingreso-mezclada')
    })
  })

  describe('Golden — Imputación y matriz de rf_cta_cte_*', () => {
    it('Imputación del golden: A 100, B 100, C 100; pagos 50 dirigido a C y 120 a cuenta', async () => {
      const f = await createTenantWithUser('ccp_golden_imp')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'PImp')
      const prod = await crearProducto(f.serviceRole, f.tenantId, 'Prod')

      const crearCargo = async (fecha: string) => {
        const { idIngreso } = await crearIngresoConfirmado({
          serviceRole: f.serviceRole,
          tenantId: f.tenantId,
          adminClient: admin,
          idProveedor: prov.id_proveedor,
          condicionPago: 'cuenta_corriente',
          moneda: 'ARS',
          fecha: `${fecha}T12:00:00-03:00`,
          lineas: [{ idProducto: prod.id_producto, cantidad: 1, costoUnitarioArs: 100 }],
          sellarCargo: true,
        })
        const cargo = unwrapFixture(
          'cargo',
          await f.serviceRole
            .from('cargo_proveedor')
            .select('id_cargo')
            .eq('id_ingreso', idIngreso)
            .single(),
        )
        return cargo.id_cargo as string
      }

      const idA = await crearCargo('2026-03-01')
      const idB = await crearCargo('2026-03-05')
      const idC = await crearCargo('2026-03-10')

      await unwrapRpc(
        'pago dirigido C',
        admin.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_fecha: '2026-03-11',
          p_moneda_deuda: 'ARS',
          p_moneda_entrega: 'ARS',
          p_monto_entrega: 50,
          p_medio_pago: 'efectivo',
          p_id_cargo: idC,
        }),
      )
      await unwrapRpc(
        'pago a cuenta',
        admin.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_fecha: '2026-03-12',
          p_moneda_deuda: 'ARS',
          p_moneda_entrega: 'ARS',
          p_monto_entrega: 120,
          p_medio_pago: 'efectivo',
        }),
      )

      const cargos = await unwrapRpc(
        'rf_cta_cte_proveedor_cargos',
        admin.rpc('rf_cta_cte_proveedor_cargos', { p_id_proveedor: prov.id_proveedor }),
      )
      const byId = new Map(
        (cargos as Array<{ id_cargo: string; dirigido: number; a_cuenta: number; resta: number }>).map(
          (r) => [r.id_cargo, r],
        ),
      )

      expect(Number(byId.get(idA)!.dirigido)).toBe(0)
      expect(Number(byId.get(idA)!.a_cuenta)).toBe(100)
      expect(Number(byId.get(idA)!.resta)).toBe(0)

      expect(Number(byId.get(idB)!.dirigido)).toBe(0)
      expect(Number(byId.get(idB)!.a_cuenta)).toBe(20)
      expect(Number(byId.get(idB)!.resta)).toBe(80)

      expect(Number(byId.get(idC)!.dirigido)).toBe(50)
      expect(Number(byId.get(idC)!.a_cuenta)).toBe(0)
      expect(Number(byId.get(idC)!.resta)).toBe(50)

      const provs = await unwrapRpc('rf_cta_cte_proveedores', admin.rpc('rf_cta_cte_proveedores'))
      expect(Number((provs as Array<{ saldo: number }>)[0].saldo)).toBe(130)

      // Matriz: otro tenant ve 0 filas
      const fOtro = await createTenantWithUser('ccp_imp_otro')
      await habilitarModulo(fOtro.serviceRole, fOtro.tenantId, 'cuenta_corriente')
      const adminOtro = await signInAs(fOtro)
      const cargosOtro = await unwrapRpc(
        'cargos otro tenant',
        adminOtro.rpc('rf_cta_cte_proveedor_cargos', { p_id_proveedor: prov.id_proveedor }),
      )
      expect(cargosOtro).toEqual([])
      const provsOtro = await unwrapRpc('provs otro tenant', adminOtro.rpc('rf_cta_cte_proveedores'))
      expect(provsOtro).toEqual([])

      // Matriz: sin cuenta_corriente.ver → no-permission
      const sinPerm = await crearUsuarioConPermisos(f, { inventario: ['ver'] }, 'sinperm')
      const { error: eSinPerm } = await sinPerm.client.rpc('rf_cta_cte_proveedores')
      expect(eSinPerm?.message).toBe('no-permission')
    })
  })
})
