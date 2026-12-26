import { describe, expect, it } from 'vitest'
import { createServiceRoleTestClient } from '@/lib/dal/supabase-test'
import {
  createTenantWithUser,
  hasTestDb,
  signInAs,
  unwrapFixture,
  withScopedTenant,
} from './_helpers'

type ServiceClient = ReturnType<typeof createServiceRoleTestClient>

async function unwrapRpc<T>(
  what: string,
  promise: PromiseLike<{ data: T | null; error: { message: string } | null }>,
): Promise<T> {
  const { data, error } = await promise
  if (error) throw new Error(`RPC ${what} failed: ${error.message}`)
  return data as T
}

async function habilitarCuentaCorriente(serviceRole: ServiceClient, tenantId: string) {
  const mod = unwrapFixture(
    'modulo cuenta_corriente',
    await serviceRole.from('modulo').select('id_modulo').eq('codigo', 'cuenta_corriente').single(),
  )
  const { error } = await serviceRole
    .from('tenant_modulo')
    .upsert(
      { id_tenant: tenantId, id_modulo: mod.id_modulo, habilitado: true },
      { onConflict: 'id_tenant,id_modulo' },
    )
  if (error) throw new Error(`habilitarCuentaCorriente failed: ${error.message}`)
}

async function crearUsuarioConPermisos(
  fixture: Awaited<ReturnType<typeof createTenantWithUser>>,
  permisos: Record<string, string[]>,
  prefix: string,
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

  const rol = unwrapFixture(
    `rol ${prefix}`,
    await fixture.serviceRole
      .from('rol')
      .insert({
        id_tenant: fixture.tenantId,
        nombre: `${prefix}-${Date.now()}`,
        permisos,
      })
      .select('id_rol')
      .single(),
  )

  const { error: uErr } = await fixture.serviceRole.from('usuario').insert({
    id_usuario: authUser.user.id,
    id_tenant: fixture.tenantId,
    id_rol: rol.id_rol,
    nombre_completo: prefix,
    email,
  })
  if (uErr) throw new Error(`usuario insert failed: ${uErr.message}`)

  return signInAs({ email, password })
}

async function crearProveedor(serviceRole: ServiceClient, tenantId: string, nombre: string) {
  return unwrapFixture(
    `proveedor ${nombre}`,
    await serviceRole
      .from('proveedor')
      .insert({ id_tenant: tenantId, nombre, tipo: 'mayorista', activo: true })
      .select('id_proveedor, nombre')
      .single(),
  )
}

async function crearCategoria(serviceRole: ServiceClient, tenantId: string, nombre = 'Remeras') {
  return unwrapFixture(
    `categoria ${nombre}`,
    await serviceRole
      .from('categoria')
      .insert({ id_tenant: tenantId, nombre, activa: true })
      .select('id_categoria')
      .single(),
  )
}

function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return dt.toISOString().slice(0, 10)
}

async function setIngresoFecha(
  admin: Awaited<ReturnType<typeof signInAs>>,
  serviceRole: ServiceClient,
  idIngreso: string,
  fechaIso: string,
  fechaVencimientoIso: string | null,
) {
  const { error } = await admin
    .from('ingreso_mercaderia')
    .update({ fecha: `${fechaIso}T12:00:00-03:00`, fecha_vencimiento: fechaVencimientoIso })
    .eq('id_ingreso', idIngreso)
  if (error) throw new Error(`setIngresoFecha failed: ${error.message}`)

  const { error: cargoErr } = await serviceRole
    .from('cargo_proveedor')
    .update({ fecha: fechaIso })
    .eq('id_ingreso', idIngreso)
  if (cargoErr) throw new Error(`setIngresoFecha(cargo_proveedor) failed: ${cargoErr.message}`)
}

describe.skipIf(!hasTestDb)('Cuenta corriente proveedores — Golden y REQ-CCP-12 (M3)', () => {
  it('golden.md completo: flujo de marzo y abril, saldos, capital propio, deuda_proveedores y variantes', async () => {
    const f = await createTenantWithUser('ccp_golden_full')
    await habilitarCuentaCorriente(f.serviceRole, f.tenantId)
    const admin = await signInAs(f)
    const cat = await crearCategoria(f.serviceRole, f.tenantId)
    const p1 = await crearProveedor(f.serviceRole, f.tenantId, 'P1')
    const p2 = await crearProveedor(f.serviceRole, f.tenantId, 'P2')

    const hoy = await unwrapRpc<string>('fn_hoy_tenant', admin.rpc('fn_hoy_tenant'))
    // Usamos dos meses cerrados en el pasado para el flujo (marzo y abril relativos: -2 meses y -1 mes),
    // o fechas concretas en el pasado: 2026-03 y 2026-04 (hoy es >= 2026-04-10 o usamos años pasados 2025-03 / 2025-04).
    const m1Ini = '2025-03-01'
    const m1Fin = '2025-03-31'
    const m2Ini = '2025-04-01'
    const m2Fin = '2025-04-30'

    // 1. 05/03: Compra contado a P1: 10 unidades a $ 10.000
    const ing1 = (await unwrapRpc(
      'ing1',
      admin.rpc('sp_crear_ingreso_completo', {
        p_id_proveedor: p1.id_proveedor,
        p_tipo_ingreso: 'compra',
        p_moneda: 'ARS',
        p_condicion: 'contado',
        p_lineas: [
          {
            esNuevo: true,
            idProducto: null,
            idCategoria: cat.id_categoria,
            nombre: 'Prod 1',
            costoUnitario: 10000,
            partes: [{ talle: null, cantidad: 10 }],
          },
        ],
      }),
    )) as { id_ingreso: string }
    await setIngresoFecha(admin, f.serviceRole, ing1.id_ingreso, '2025-03-05', null)

    // 2. 10/03: Compra a P2 en cuenta corriente a 30 días, USD: 10 unidades a US$ 20, cotización $ 1.400 -> vence 09/04
    const ing2 = (await unwrapRpc(
      'ing2',
      admin.rpc('sp_crear_ingreso_completo', {
        p_id_proveedor: p2.id_proveedor,
        p_tipo_ingreso: 'compra',
        p_moneda: 'USD',
        p_condicion: 'cuenta_corriente',
        p_plazo_dias: 30,
        p_cotizacion_aplicada: 1400,
        p_cotizacion_fecha_valor: '2025-03-10',
        p_lineas: [
          {
            esNuevo: true,
            idProducto: null,
            idCategoria: cat.id_categoria,
            nombre: 'Prod 2',
            costoUnitario: 28000,
            costoOriginalUsd: 20,
            partes: [{ talle: null, cantidad: 10 }],
          },
        ],
      }),
    )) as { id_ingreso: string }
    await setIngresoFecha(admin, f.serviceRole, ing2.id_ingreso, '2025-03-10', '2025-04-09')

    // 3. 20/03: Compra a P2 en cuenta corriente sin plazo, ARS: 5 unidades a $ 12.000
    const ing3 = (await unwrapRpc(
      'ing3',
      admin.rpc('sp_crear_ingreso_completo', {
        p_id_proveedor: p2.id_proveedor,
        p_tipo_ingreso: 'compra',
        p_moneda: 'ARS',
        p_condicion: 'cuenta_corriente',
        p_plazo_dias: null,
        p_lineas: [
          {
            esNuevo: true,
            idProducto: null,
            idCategoria: cat.id_categoria,
            nombre: 'Prod 3',
            costoUnitario: 12000,
            partes: [{ talle: null, cantidad: 5 }],
          },
        ],
      }),
    )) as { id_ingreso: string }
    await setIngresoFecha(admin, f.serviceRole, ing3.id_ingreso, '2025-03-20', null)

    // Capital propio ANTES de los pagos: 100.000 + 280.000 + 60.000 = 440.000
    const [posAntes] = await unwrapRpc<Array<Record<string, unknown>>>(
      'rf_finanzas_posicion antes de pagar',
      admin.rpc('rf_finanzas_posicion'),
    )
    expect(Number(posAntes.capital_propio)).toBe(440000)

    // 4. 25/03: Pago a P2, deuda en USD: entrega $ 150.000 a $ 1.500 -> US$ 100
    await unwrapRpc(
      'pago 4',
      admin.rpc('sp_registrar_pago_proveedor', {
        p_id_proveedor: p2.id_proveedor,
        p_fecha: '2025-03-25',
        p_moneda_deuda: 'USD',
        p_moneda_entrega: 'ARS',
        p_monto_entrega: 150000,
        p_cotizacion: 1500,
        p_medio_pago: 'transferencia',
        p_id_cuenta_destino: null,
        p_referencia: 'P4',
        p_id_cargo: null,
        p_id_operacion: crypto.randomUUID(),
      }),
    )

    // Saldo de P2 después del pago 4: US$ 100 y $ 60.000
    const provsP4 = await unwrapRpc<Array<Record<string, unknown>>>(
      'rf_cta_cte_proveedores tras pago 4',
      admin.rpc('rf_cta_cte_proveedores'),
    )
    const p2UsdP4 = provsP4.find((r) => r.id_proveedor === p2.id_proveedor && r.moneda === 'USD')!
    const p2ArsP4 = provsP4.find((r) => r.id_proveedor === p2.id_proveedor && r.moneda === 'ARS')!
    expect(Number(p2UsdP4.saldo)).toBe(100)
    expect(Number(p2ArsP4.saldo)).toBe(60000)

    // 5. 10/04: Pago a P2, deuda en USD: entrega US$ 60 a $ 1.600 -> $ 96.000
    await unwrapRpc(
      'pago 5',
      admin.rpc('sp_registrar_pago_proveedor', {
        p_id_proveedor: p2.id_proveedor,
        p_fecha: '2025-04-10',
        p_moneda_deuda: 'USD',
        p_moneda_entrega: 'USD',
        p_monto_entrega: 60,
        p_cotizacion: 1600,
        p_medio_pago: 'efectivo',
        p_id_cuenta_destino: null,
        p_referencia: 'P5',
        p_id_cargo: null,
        p_id_operacion: crypto.randomUUID(),
      }),
    )

    // 6. 10/04: Pago a P2, deuda en ARS: entrega $ 20.000
    await unwrapRpc(
      'pago 6',
      admin.rpc('sp_registrar_pago_proveedor', {
        p_id_proveedor: p2.id_proveedor,
        p_fecha: '2025-04-10',
        p_moneda_deuda: 'ARS',
        p_moneda_entrega: 'ARS',
        p_monto_entrega: 20000,
        p_cotizacion: null,
        p_medio_pago: 'efectivo',
        p_id_cuenta_destino: null,
        p_referencia: 'P6',
        p_id_cargo: null,
        p_id_operacion: crypto.randomUUID(),
      }),
    )

    // 7. 10/04: Pago a P2 de $ 5.000, deuda en ARS, cargado por error y anulado
    const p7Id = await unwrapRpc<string>(
      'pago 7',
      admin.rpc('sp_registrar_pago_proveedor', {
        p_id_proveedor: p2.id_proveedor,
        p_fecha: '2025-04-10',
        p_moneda_deuda: 'ARS',
        p_moneda_entrega: 'ARS',
        p_monto_entrega: 5000,
        p_cotizacion: null,
        p_medio_pago: 'efectivo',
        p_id_cuenta_destino: null,
        p_referencia: 'P7',
        p_id_cargo: null,
        p_id_operacion: crypto.randomUUID(),
      }),
    )
    await unwrapRpc(
      'anular pago 7',
      admin.rpc('sp_anular_pago_proveedor', {
        p_id_pago: p7Id,
        p_motivo: 'Cargado por error',
      }),
    )

    // Verificar flujo Marzo
    const [flujoMarzo] = await unwrapRpc<Array<Record<string, unknown>>>(
      'flujo marzo',
      admin.rpc('rf_finanzas_flujo', { p_desde: m1Ini, p_hasta: m1Fin }),
    )
    expect(Number(flujoMarzo.compras_mercaderia)).toBe(100000)
    expect(Number(flujoMarzo.pagos_cuenta_corriente)).toBe(150000)
    expect(Number(flujoMarzo.pagos_proveedores)).toBe(0)
    expect(Number(flujoMarzo.flujo_neto)).toBe(-250000)

    // Verificar flujo Abril
    const [flujoAbril] = await unwrapRpc<Array<Record<string, unknown>>>(
      'flujo abril',
      admin.rpc('rf_finanzas_flujo', { p_desde: m2Ini, p_hasta: m2Fin }),
    )
    expect(Number(flujoAbril.compras_mercaderia)).toBe(0)
    expect(Number(flujoAbril.pagos_cuenta_corriente)).toBe(116000)
    expect(Number(flujoAbril.pagos_proveedores)).toBe(0)
    expect(Number(flujoAbril.flujo_neto)).toBe(-116000)

    // Verificar Saldo de P2 final: USD 40 (vencido 40), ARS 40.000 (vencido 0)
    const provs = await unwrapRpc<Array<Record<string, unknown>>>(
      'rf_cta_cte_proveedores',
      admin.rpc('rf_cta_cte_proveedores'),
    )
    const p2Usd = provs.find((r) => r.id_proveedor === p2.id_proveedor && r.moneda === 'USD')!
    const p2Ars = provs.find((r) => r.id_proveedor === p2.id_proveedor && r.moneda === 'ARS')!
    expect(Number(p2Usd.saldo)).toBe(40)
    expect(Number(p2Usd.vencido)).toBe(40)
    expect(Number(p2Ars.saldo)).toBe(40000)
    expect(Number(p2Ars.vencido)).toBe(0)

    // Verificar capital_propio y deuda_proveedores
    const [pos] = await unwrapRpc<Array<Record<string, unknown>>>(
      'rf_finanzas_posicion',
      admin.rpc('rf_finanzas_posicion'),
    )
    expect(Number(pos.capital_propio)).toBe(440000)
    expect(Number(pos.deuda_proveedores)).toBe(0)

    // Variante: eliminar ingreso 2 -> cargo-con-pagos
    const { error: errDel2 } = await admin.rpc('sp_cancelar_ingreso', {
      p_id_ingreso: ing2.id_ingreso,
    })
    expect(errDel2?.message).toBe('cargo-con-pagos')

    // Variante: pasar ingreso 1 a cuenta corriente sin plazo
    await unwrapRpc(
      'ing1 a cuenta corriente',
      admin.rpc('sp_cambiar_condicion_ingreso', {
        p_id_ingreso: ing1.id_ingreso,
        p_condicion: 'cuenta_corriente',
        p_plazo_dias: null,
      }),
    )
    const [flujoMarzoVar] = await unwrapRpc<Array<Record<string, unknown>>>(
      'flujo marzo var',
      admin.rpc('rf_finanzas_flujo', { p_desde: m1Ini, p_hasta: m1Fin }),
    )
    expect(Number(flujoMarzoVar.compras_mercaderia)).toBe(0)
    expect(Number(flujoMarzoVar.flujo_neto)).toBe(-150000)

    const provsVar = await unwrapRpc<Array<Record<string, unknown>>>(
      'rf_cta_cte_proveedores var',
      admin.rpc('rf_cta_cte_proveedores'),
    )
    const p1Ars = provsVar.find((r) => r.id_proveedor === p1.id_proveedor && r.moneda === 'ARS')!
    expect(Number(p1Ars.saldo)).toBe(100000)

    // Variante: ingreso nuevo a P2 sin costo en cuenta corriente -> 1 sin valorizar
    await unwrapRpc(
      'ing sin costo P2',
      admin.rpc('sp_crear_ingreso_completo', {
        p_id_proveedor: p2.id_proveedor,
        p_tipo_ingreso: 'compra',
        p_moneda: 'ARS',
        p_condicion: 'cuenta_corriente',
        p_lineas: [
          {
            esNuevo: true,
            idProducto: null,
            idCategoria: cat.id_categoria,
            nombre: 'Prod Sin Costo',
            partes: [{ talle: null, cantidad: 2 }],
          },
        ],
      }),
    )
    const provsSinVal = await unwrapRpc<Array<Record<string, unknown>>>(
      'rf_cta_cte_proveedores sin val',
      admin.rpc('rf_cta_cte_proveedores'),
    )
    const p2ArsSv = provsSinVal.find((r) => r.id_proveedor === p2.id_proveedor && r.moneda === 'ARS')!
    expect(Number(p2ArsSv.saldo)).toBe(40000)
    expect(Number(p2ArsSv.sin_valorizar)).toBe(1)

    // Variante: corregir costo de ingreso 2 a US$ 15 -> total US$ 150, pagado US$ 160, saldo -10 (a favor)
    const det2 = unwrapFixture(
      'det2',
      await admin
        .from('ingreso_mercaderia_detalle')
        .select('id_detalle, id_producto')
        .eq('id_ingreso', ing2.id_ingreso)
        .single(),
    )
    await unwrapRpc(
      'corregir costo ing2 a 15 USD',
      admin.rpc('sp_corregir_costo_ingreso_producto', {
        p_id_ingreso: ing2.id_ingreso,
        p_id_producto: det2.id_producto,
        p_costo: 15,
        p_motivo: 'Corrección golden',
      }),
    )
    const provsCorr = await unwrapRpc<Array<Record<string, unknown>>>(
      'rf_cta_cte_proveedores corr',
      admin.rpc('rf_cta_cte_proveedores'),
    )
    const p2UsdCorr = provsCorr.find((r) => r.id_proveedor === p2.id_proveedor && r.moneda === 'USD')!
    expect(Number(p2UsdCorr.saldo)).toBe(-10)

    const cargosP2Corr = await unwrapRpc<Array<Record<string, unknown>>>(
      'cargos P2 corr',
      admin.rpc('rf_cta_cte_proveedor_cargos', { p_id_proveedor: p2.id_proveedor }),
    )
    const cargoIng2Corr = cargosP2Corr.find((c) => c.id_ingreso === ing2.id_ingreso)!
    expect(Number(cargoIng2Corr.total)).toBe(150)
    expect(Number(cargoIng2Corr.resta)).toBe(0)

    const { data: pagosUsd } = await admin
      .from('pago_proveedor')
      .select('monto_aplicado')
      .eq('id_proveedor', p2.id_proveedor)
      .eq('moneda_deuda', 'USD')
    const totalPagadoUsd = (pagosUsd ?? []).reduce((a, r) => a + Number(r.monto_aplicado), 0)
    expect(totalPagadoUsd).toBe(160)

    // Vencimiento relativo a hoy: vence hoy = 0 vencido; venció ayer = vencido (> 0)
    const pHoy = await crearProveedor(f.serviceRole, f.tenantId, 'Prov Hoy')
    await unwrapRpc(
      'saldo inicial vence hoy',
      admin.rpc('sp_registrar_saldo_inicial_proveedor', {
        p_id_proveedor: pHoy.id_proveedor,
        p_moneda: 'ARS',
        p_monto: 1000,
        p_fecha: addDays(hoy, -10),
        p_fecha_vencimiento: hoy,
      }),
    )
    const provsHoy = await unwrapRpc<Array<Record<string, unknown>>>(
      'rf_cta_cte_proveedores hoy',
      admin.rpc('rf_cta_cte_proveedores'),
    )
    const rHoy = provsHoy.find((r) => r.id_proveedor === pHoy.id_proveedor)!
    expect(Number(rHoy.vencido)).toBe(0)

    const pAyer = await crearProveedor(f.serviceRole, f.tenantId, 'Prov Ayer')
    await unwrapRpc(
      'saldo inicial vencio ayer',
      admin.rpc('sp_registrar_saldo_inicial_proveedor', {
        p_id_proveedor: pAyer.id_proveedor,
        p_moneda: 'ARS',
        p_monto: 1000,
        p_fecha: addDays(hoy, -10),
        p_fecha_vencimiento: addDays(hoy, -1),
      }),
    )
    const provsAyer = await unwrapRpc<Array<Record<string, unknown>>>(
      'rf_cta_cte_proveedores ayer',
      admin.rpc('rf_cta_cte_proveedores'),
    )
    const rAyer = provsAyer.find((r) => r.id_proveedor === pAyer.id_proveedor)!
    expect(Number(rAyer.vencido)).toBe(1000)
  })

  it('golden.md imputación: dirigido a C (50) y a cuenta (120) -> A 0, B 80, C 50', async () => {
    const f = await createTenantWithUser('ccp_golden_imp')
    await habilitarCuentaCorriente(f.serviceRole, f.tenantId)
    const admin = await signInAs(f)
    const cat = await crearCategoria(f.serviceRole, f.tenantId)
    const prov = await crearProveedor(f.serviceRole, f.tenantId, 'Prov Imp')

    const crearCargo = async (nombre: string, fecha: string) => {
      const ing = (await unwrapRpc(
        nombre,
        admin.rpc('sp_crear_ingreso_completo', {
          p_id_proveedor: prov.id_proveedor,
          p_tipo_ingreso: 'compra',
          p_moneda: 'ARS',
          p_condicion: 'cuenta_corriente',
          p_lineas: [
            {
              esNuevo: true,
              idProducto: null,
              idCategoria: cat.id_categoria,
              nombre,
              costoUnitario: 100,
              partes: [{ talle: null, cantidad: 1 }],
            },
          ],
        }),
      )) as { id_ingreso: string }
      await setIngresoFecha(admin, f.serviceRole, ing.id_ingreso, fecha, null)
      return ing.id_ingreso
    }

    const idIngA = await crearCargo('Cargo A', '2025-03-01')
    const idIngB = await crearCargo('Cargo B', '2025-03-05')
    const idIngC = await crearCargo('Cargo C', '2025-03-10')

    const cargoC = unwrapFixture(
      'cargoC',
      await admin.from('cargo_proveedor').select('id_cargo').eq('id_ingreso', idIngC).single(),
    )

    await unwrapRpc(
      'pago dirigido a C',
      admin.rpc('sp_registrar_pago_proveedor', {
        p_id_proveedor: prov.id_proveedor,
        p_fecha: '2025-03-15',
        p_moneda_deuda: 'ARS',
        p_moneda_entrega: 'ARS',
        p_monto_entrega: 50,
        p_cotizacion: null,
        p_medio_pago: 'efectivo',
        p_id_cuenta_destino: null,
        p_referencia: null,
        p_id_cargo: cargoC.id_cargo,
        p_id_operacion: crypto.randomUUID(),
      }),
    )

    await unwrapRpc(
      'pago a cuenta 120',
      admin.rpc('sp_registrar_pago_proveedor', {
        p_id_proveedor: prov.id_proveedor,
        p_fecha: '2025-03-16',
        p_moneda_deuda: 'ARS',
        p_moneda_entrega: 'ARS',
        p_monto_entrega: 120,
        p_cotizacion: null,
        p_medio_pago: 'efectivo',
        p_id_cuenta_destino: null,
        p_referencia: null,
        p_id_cargo: null,
        p_id_operacion: crypto.randomUUID(),
      }),
    )

    const cargos = await unwrapRpc<Array<Record<string, unknown>>>(
      'cargos imputados',
      admin.rpc('rf_cta_cte_proveedor_cargos', { p_id_proveedor: prov.id_proveedor }),
    )
    const a = cargos.find((c) => c.id_ingreso === idIngA)!
    const b = cargos.find((c) => c.id_ingreso === idIngB)!
    const c = cargos.find((c) => c.id_ingreso === idIngC)!

    expect(Number(a.dirigido)).toBe(0)
    expect(Number(a.a_cuenta)).toBe(100)
    expect(Number(a.resta)).toBe(0)

    expect(Number(b.dirigido)).toBe(0)
    expect(Number(b.a_cuenta)).toBe(20)
    expect(Number(b.resta)).toBe(80)

    expect(Number(c.dirigido)).toBe(50)
    expect(Number(c.a_cuenta)).toBe(0)
    expect(Number(c.resta)).toBe(50)
  })

  it('rf_finanzas_flujo: sin ver_costos devuelve null; sin cuenta_corriente.ver pero con ver_costos devuelve monto correcto', async () => {
    const f = await createTenantWithUser('ccp_flujo_perms')
    await habilitarCuentaCorriente(f.serviceRole, f.tenantId)
    const admin = await signInAs(f)
    const prov = await crearProveedor(f.serviceRole, f.tenantId, 'Prov Flujo')

    await unwrapRpc(
      'pago flujo',
      admin.rpc('sp_registrar_pago_proveedor', {
        p_id_proveedor: prov.id_proveedor,
        p_fecha: '2025-03-10',
        p_moneda_deuda: 'ARS',
        p_moneda_entrega: 'ARS',
        p_monto_entrega: 7500,
        p_cotizacion: null,
        p_medio_pago: 'efectivo',
        p_id_cuenta_destino: null,
        p_referencia: null,
        p_id_cargo: null,
        p_id_operacion: crypto.randomUUID(),
      }),
    )

    const sinCostos = await crearUsuarioConPermisos(f, { reportes: ['ver'] }, 'rep_nocost')
    const [flujoSinCostos] = await unwrapRpc<Array<Record<string, unknown>>>(
      'flujo sin ver_costos',
      sinCostos.rpc('rf_finanzas_flujo', { p_desde: '2025-03-01', p_hasta: '2025-03-31' }),
    )
    expect(flujoSinCostos.compras_mercaderia).toBeNull()
    expect(flujoSinCostos.pagos_cuenta_corriente).toBeNull()
    expect(flujoSinCostos.flujo_neto).toBeNull()

    const conCostosSinCtaCte = await crearUsuarioConPermisos(
      f,
      { reportes: ['ver'], inventario: ['ver', 'ver_costos'] },
      'rep_cost_no_cc',
    )
    const [flujoConCostos] = await unwrapRpc<Array<Record<string, unknown>>>(
      'flujo con ver_costos sin cc',
      conCostosSinCtaCte.rpc('rf_finanzas_flujo', { p_desde: '2025-03-01', p_hasta: '2025-03-31' }),
    )
    expect(Number(flujoConCostos.pagos_cuenta_corriente)).toBe(7500)
  })

  it('REQ-CCP-12 N1/N2/N3/N4: paginado, búsqueda, filtros con 200 proveedores, sin permiso, otro tenant y módulo apagado', async () => {
    const f = await createTenantWithUser('ccp12_paginado')
    await habilitarCuentaCorriente(f.serviceRole, f.tenantId)
    const admin = await signInAs(f)

    // N1: sin cuenta_corriente.ver -> no-permission
    const sinVer = await crearUsuarioConPermisos(f, { ventas: ['ver'] }, 'sin_cc_ver')
    const { error: eN1 } = await sinVer.rpc('rf_cta_cte_proveedores_paginado', {
      p_busqueda: null,
      p_filtro: 'todos',
      p_limite: 25,
      p_desplazamiento: 0,
    })
    expect(eN1?.message).toBe('no-permission')

    // N2: otro tenant -> 0 filas
    const otro = await createTenantWithUser('ccp12_otro')
    await habilitarCuentaCorriente(otro.serviceRole, otro.tenantId)
    const otroAdmin = await signInAs(otro)

    // N4: 200 proveedores en tenant f
    const provsData = Array.from({ length: 200 }, (_, idx) => ({
      id_tenant: f.tenantId,
      nombre: `Proveedor ${String(idx + 1).padStart(3, '0')}`,
      tipo: 'mayorista',
      activo: true,
    }))
    const { data: provsInserted, error: pErr } = await f.serviceRole
      .from('proveedor')
      .insert(provsData)
      .select('id_proveedor, nombre')
    if (pErr) throw new Error(pErr.message)

    const hoy = await unwrapRpc<string>('fn_hoy_tenant', admin.rpc('fn_hoy_tenant'))
    const ayer = addDays(hoy, -1)
    const cargosData = (provsInserted ?? []).map((p, idx) => ({
      id_tenant: f.tenantId,
      id_proveedor: p.id_proveedor,
      origen: 'saldo_inicial',
      fecha: ayer,
      fecha_vencimiento: idx === 0 ? ayer : null,
      moneda: 'ARS',
      total: 1000,
    }))
    const { error: cErr } = await f.serviceRole.from('cargo_proveedor').insert(cargosData)
    if (cErr) throw new Error(cErr.message)

    const pagina1 = await unwrapRpc<Array<Record<string, unknown>>>(
      'pagina 1',
      admin.rpc('rf_cta_cte_proveedores_paginado', {
        p_busqueda: null,
        p_filtro: 'todos',
        p_limite: 25,
        p_desplazamiento: 0,
      }),
    )
    expect(pagina1.length).toBe(25)
    expect(Number(pagina1[0].total_count)).toBe(200)

    const pagina2 = await unwrapRpc<Array<Record<string, unknown>>>(
      'pagina 2',
      admin.rpc('rf_cta_cte_proveedores_paginado', {
        p_busqueda: null,
        p_filtro: 'todos',
        p_limite: 25,
        p_desplazamiento: 25,
      }),
    )
    expect(pagina2.length).toBe(25)
    const idsP1 = new Set(pagina1.map((r) => r.id_proveedor))
    expect(pagina2.some((r) => idsP1.has(r.id_proveedor))).toBe(false)

    const conDeuda = await unwrapRpc<Array<Record<string, unknown>>>(
      'con_deuda',
      admin.rpc('rf_cta_cte_proveedores_paginado', {
        p_busqueda: null,
        p_filtro: 'con_deuda',
        p_limite: 25,
        p_desplazamiento: 0,
      }),
    )
    expect(Number(conDeuda[0].total_count)).toBe(200)

    // Proveedor de baja con saldo aparece; de baja con saldo 0 no aparece
    const provBajaConSaldo = await crearProveedor(f.serviceRole, f.tenantId, 'Zeta Baja Con Saldo')
    await unwrapRpc(
      'saldo baja con deuda',
      admin.rpc('sp_registrar_saldo_inicial_proveedor', {
        p_id_proveedor: provBajaConSaldo.id_proveedor,
        p_moneda: 'ARS',
        p_monto: 500,
        p_fecha: ayer,
        p_fecha_vencimiento: null,
      }),
    )
    await f.serviceRole
      .from('proveedor')
      .update({ activo: false })
      .eq('id_proveedor', provBajaConSaldo.id_proveedor)

    const provBajaSaldado = await crearProveedor(f.serviceRole, f.tenantId, 'Zeta Baja Saldado')
    await unwrapRpc(
      'saldo baja saldado',
      admin.rpc('sp_registrar_saldo_inicial_proveedor', {
        p_id_proveedor: provBajaSaldado.id_proveedor,
        p_moneda: 'ARS',
        p_monto: 500,
        p_fecha: ayer,
        p_fecha_vencimiento: null,
      }),
    )
    await unwrapRpc(
      'pago baja saldado',
      admin.rpc('sp_registrar_pago_proveedor', {
        p_id_proveedor: provBajaSaldado.id_proveedor,
        p_fecha: hoy,
        p_moneda_deuda: 'ARS',
        p_moneda_entrega: 'ARS',
        p_monto_entrega: 500,
        p_cotizacion: null,
        p_medio_pago: 'efectivo',
        p_id_cuenta_destino: null,
        p_referencia: null,
        p_id_cargo: null,
        p_id_operacion: crypto.randomUUID(),
      }),
    )
    await f.serviceRole
      .from('proveedor')
      .update({ activo: false })
      .eq('id_proveedor', provBajaSaldado.id_proveedor)

    const resBaja = await unwrapRpc<Array<Record<string, unknown>>>(
      'busqueda Zeta Baja',
      admin.rpc('rf_cta_cte_proveedores_paginado', {
        p_busqueda: 'Zeta Baja',
        p_filtro: 'todos',
        p_limite: 25,
        p_desplazamiento: 0,
      }),
    )
    expect(resBaja.map((r) => r.id_proveedor)).toEqual([provBajaConSaldo.id_proveedor])

    const busqueda = await unwrapRpc<Array<Record<string, unknown>>>(
      'busqueda 042',
      admin.rpc('rf_cta_cte_proveedores_paginado', {
        p_busqueda: '042',
        p_filtro: 'todos',
        p_limite: 25,
        p_desplazamiento: 0,
      }),
    )
    expect(busqueda.length).toBe(1)
    expect(busqueda[0].nombre).toBe('Proveedor 042')

    const vencidos = await unwrapRpc<Array<Record<string, unknown>>>(
      'vencidos',
      admin.rpc('rf_cta_cte_proveedores_paginado', {
        p_busqueda: null,
        p_filtro: 'vencidos',
        p_limite: 25,
        p_desplazamiento: 0,
      }),
    )
    expect(vencidos.length).toBe(1)
    expect(vencidos[0].nombre).toBe('Proveedor 001')

    // N2: otro tenant sigue viendo 0 filas
    const otroRows = await unwrapRpc<Array<Record<string, unknown>>>(
      'otro tenant',
      otroAdmin.rpc('rf_cta_cte_proveedores_paginado', {
        p_busqueda: null,
        p_filtro: 'todos',
        p_limite: 25,
        p_desplazamiento: 0,
      }),
    )
    expect(otroRows.length).toBe(0)

    // N3: módulo apagado -> 0 filas
    const fOff = await createTenantWithUser('ccp12_apagado')
    const adminOff = await signInAs(fOff)

    const apagado = await unwrapRpc<Array<Record<string, unknown>>>(
      'apagado',
      adminOff.rpc('rf_cta_cte_proveedores_paginado', {
        p_busqueda: null,
        p_filtro: 'todos',
        p_limite: 25,
        p_desplazamiento: 0,
      }),
    )
    expect(apagado.length).toBe(0)
  })

  it('rf_cta_cte_proveedor_sin_valorizar: costo 0 no aparece, línea sin costo aparece, coincide con sin_valorizar y respeta permisos/tenant/módulo', async () => {
    const f = await createTenantWithUser('ccp_sin_val_rpc')
    await habilitarCuentaCorriente(f.serviceRole, f.tenantId)
    const admin = await signInAs(f)
    const cat = await crearCategoria(f.serviceRole, f.tenantId)
    const prov = await crearProveedor(f.serviceRole, f.tenantId, 'Prov SinVal')

    // Ingreso a costo 0: NO aparece
    await unwrapRpc(
      'ingreso costo 0',
      admin.rpc('sp_crear_ingreso_completo', {
        p_id_proveedor: prov.id_proveedor,
        p_tipo_ingreso: 'compra',
        p_moneda: 'ARS',
        p_condicion: 'cuenta_corriente',
        p_lineas: [
          {
            esNuevo: true,
            idProducto: null,
            idCategoria: cat.id_categoria,
            nombre: 'Prod Costo Cero',
            costoUnitario: 0,
            partes: [{ talle: null, cantidad: 2 }],
          },
        ],
      }),
    )

    // Ingreso con una línea sin costo: SÍ aparece
    const ingSinCosto = (await unwrapRpc(
      'ingreso sin costo',
      admin.rpc('sp_crear_ingreso_completo', {
        p_id_proveedor: prov.id_proveedor,
        p_tipo_ingreso: 'compra',
        p_moneda: 'ARS',
        p_condicion: 'cuenta_corriente',
        p_lineas: [
          {
            esNuevo: true,
            idProducto: null,
            idCategoria: cat.id_categoria,
            nombre: 'Prod Sin Costo',
            partes: [{ talle: null, cantidad: 3 }],
          },
        ],
      }),
    )) as { id_ingreso: string }

    const lista = await unwrapRpc<Array<Record<string, unknown>>>(
      'rf_cta_cte_proveedor_sin_valorizar',
      admin.rpc('rf_cta_cte_proveedor_sin_valorizar', {
        p_id_proveedor: prov.id_proveedor,
      }),
    )
    expect(lista.map((r) => r.id_ingreso)).toEqual([ingSinCosto.id_ingreso])

    const provs = await unwrapRpc<Array<Record<string, unknown>>>(
      'rf_cta_cte_proveedores',
      admin.rpc('rf_cta_cte_proveedores'),
    )
    const resumenProv = provs.find((r) => r.id_proveedor === prov.id_proveedor)!
    expect(Number(resumenProv.sin_valorizar)).toBe(lista.length)

    // Sin permiso -> no-permission
    const sinPermiso = await crearUsuarioConPermisos(f, { ventas: ['ver'] }, 'sin_sv_perm')
    const { error: errPerm } = await sinPermiso.rpc('rf_cta_cte_proveedor_sin_valorizar', {
      p_id_proveedor: prov.id_proveedor,
    })
    expect(errPerm?.message).toBe('no-permission')

    // Otro tenant -> 0 filas
    const otro = await createTenantWithUser('ccp_sv_otro')
    await habilitarCuentaCorriente(otro.serviceRole, otro.tenantId)
    const otroAdmin = await signInAs(otro)
    const otroLista = await unwrapRpc<Array<Record<string, unknown>>>(
      'otro tenant sin_val',
      otroAdmin.rpc('rf_cta_cte_proveedor_sin_valorizar', {
        p_id_proveedor: prov.id_proveedor,
      }),
    )
    expect(otroLista).toEqual([])

    // Módulo apagado -> 0 filas
    const fOff = await createTenantWithUser('ccp_sv_off')
    const offAdmin = await signInAs(fOff)
    const offLista = await unwrapRpc<Array<Record<string, unknown>>>(
      'modulo apagado sin_val',
      offAdmin.rpc('rf_cta_cte_proveedor_sin_valorizar', {
        p_id_proveedor: prov.id_proveedor,
      }),
    )
    expect(offLista).toEqual([])
  })
})
