import { describe, expect, it } from 'vitest'
import { calcularCostoCobro } from '@/lib/cobros/calcular-costo'
import { convertirUsdEnArs } from '@/lib/cotizacion/convertir'
import { generarPlanCuotas } from '@/lib/cuotas/dominio/generar-plan'
import { estimarComision } from '@/lib/revendedoras/dominio/resolver-comision'
import type { ArancelCobroRow } from '@/lib/types/ventas'
import { hoyISO } from '@/lib/utils/hoy'
import { venderFinanciado, ventaFixture } from './_fixtures-ventas'
import {
  createTenantWithUser,
  hasTestDb,
  runPsql,
  signInAs,
  unwrapFixture,
  withScopedTenant,
} from './_helpers'

describe.skipIf(!hasTestDb)('Paridad TS vs Postgres en cálculos de dinero', () => {
  it('costo de cobro (3 casos de 10,5%, IVA y retenciones) coincide con sp_calcular_costo_cobro', async () => {
    const f = await ventaFixture('paridad-cobro')
    const sr = f.serviceRole

    const cuenta = unwrapFixture(
      'cuenta con retenciones',
      await sr
        .from('cuenta_destino')
        .insert({
          id_tenant: f.tenantId,
          nombre: 'MP Paridad',
          tipo: 'billetera_virtual',
          activo: true,
          ret_iva_pct: 1.5,
          ret_ganancias_pct: 2,
          ret_iibb_pct: 3.125,
          imp_deb_cred_pct: 0.6,
        })
        .select('*')
        .single(),
    )

    const arancel = unwrapFixture(
      'arancel 10.5%',
      await sr
        .from('arancel_cobro')
        .insert({
          id_tenant: f.tenantId,
          id_cuenta_destino: cuenta.id_cuenta_destino,
          medio: 'tarjeta_credito',
          cuotas: 3,
          arancel_pct: 10.5,
          iva_arancel_pct: 21,
          dias_acreditacion: 14,
          vigente_desde: hoyISO(),
        })
        .select('*')
        .single(),
    ) as ArancelCobroRow

    for (const monto of [39551, 79431, 163179]) {
      const { data: spRes, error } = await f.authenticated.rpc('sp_calcular_costo_cobro', {
        p_id_cuenta_destino: cuenta.id_cuenta_destino,
        p_medio: 'tarjeta_credito',
        p_cuotas: 3,
        p_monto: monto,
      })
      expect(error).toBeNull()

      const tsRes = calcularCostoCobro({
        monto,
        arancel,
        retenciones: cuenta,
      })

      expect(tsRes.sin_tarifario).toBe(false)
      if (!tsRes.sin_tarifario) {
        expect(tsRes.arancel_monto).toBe(Number(spRes.arancel_monto))
        expect(tsRes.iva_arancel_monto).toBe(Number(spRes.iva_arancel_monto))
        expect(tsRes.costo_total).toBe(Number(spRes.costo_total))
        expect(tsRes.neto).toBe(Number(spRes.neto))
        expect(tsRes.retenciones).toEqual(
          (spRes.retenciones as Array<{ concepto: string; pct: number; monto: number }>).map((r) => ({
            concepto: r.concepto,
            pct: Number(r.pct),
            monto: Number(r.monto),
          })),
        )
      }
    }
  })

  it('conversión de dólares coincide con round(usd * cotizacion, 2) en Postgres', async () => {
    const casos: Array<[number, number]> = [
      [10.55, 1420.35],
      [33.33, 1546.5],
      [100, 1500],
      [0.01, 1499.99],
    ]
    for (const [usd, cot] of casos) {
      const sqlOut = runPsql(`SELECT round(${usd}::numeric * ${cot}::numeric, 2)`)
      expect(convertirUsdEnArs(usd, cot)).toBe(Number(sqlOut))
    }
  })

  it('plan de cuotas (residuo y fin de mes) coincide con sp_registrar_venta', async () => {
    const f = await ventaFixture('paridad-cuotas')
    const { data: idVenta, error } = await venderFinanciado(f, {
      cuotas: 7,
      primerVencimiento: '2027-01-31',
    })
    expect(error).toBeNull()

    const cuotasDb = unwrapFixture(
      'cuotas db',
      await f.serviceRole
        .from('cuota_financiada')
        .select('numero, monto, fecha_vencimiento')
        .eq('id_venta', idVenta as string)
        .order('numero', { ascending: true }),
    ) as Array<{ numero: number; monto: string; fecha_vencimiento: string }>

    const planTs = generarPlanCuotas({
      montoAFinanciar: f.precio,
      cuotas: 7,
      primerVencimiento: '2027-01-31',
    })

    expect(cuotasDb).toHaveLength(planTs.length)
    cuotasDb.forEach((db, idx) => {
      expect(db.numero).toBe(planTs[idx].numero)
      expect(Number(db.monto)).toBe(planTs[idx].monto)
      expect(db.fecha_vencimiento).toBe(planTs[idx].vencimiento)
    })
  })

  it('comisión de revendedora coincide con preview_liquidacion', async () => {
    const user = await createTenantWithUser('paridad-comision')
    const auth = await signInAs(user)
    const sr = user.serviceRole

    const { data: mod } = await sr
      .from('modulo')
      .select('id_modulo')
      .eq('codigo', 'revendedoras')
      .single()
    await sr
      .from('tenant_modulo')
      .upsert({ id_tenant: user.tenantId, id_modulo: mod!.id_modulo, habilitado: true })

    const cat = unwrapFixture(
      'cat',
      await sr
        .from('categoria')
        .insert({ id_tenant: user.tenantId, nombre: withScopedTenant('cat-par') })
        .select('id_categoria')
        .single(),
    ) as { id_categoria: string }

    const prod = unwrapFixture(
      'prod',
      await sr
        .from('producto')
        .insert({
          id_tenant: user.tenantId,
          id_categoria: cat.id_categoria,
          nombre: withScopedTenant('prod-par'),
          precio_venta: 39551,
          precio_venta_resuelto_at: new Date().toISOString(),
        })
        .select('id_producto')
        .single(),
    ) as { id_producto: string }

    const { data: rev } = await sr
      .from('revendedora')
      .insert({
        id_tenant: user.tenantId,
        nombre: 'Ana',
        apellido: 'Paridad',
        activo: true,
      })
      .select('id_revendedora')
      .single()

    const { data: item } = await sr
      .from('item_producto')
      .insert({
        id_tenant: user.tenantId,
        id_producto: prod.id_producto,
        qr_code: withScopedTenant('qr-par'),
        estado_item: 'disponible',
        tipo_ingreso: 'compra',
      })
      .select('id_item')
      .single()

    // La venta por este canal exige costo cargado y la prenda en poder de la revendedora.
    const { error: errCosto } = await sr
      .from('item_costo')
      .insert({ id_item: item!.id_item, id_tenant: user.tenantId, costo_ingreso: 20000 })
    expect(errCosto).toBeNull()
    const { data: idConsignacion, error: errConsignacion } = await auth.rpc(
      'sp_crear_consignacion_revendedora_con_items',
      { p_id_revendedora: rev!.id_revendedora, p_items: [item!.id_item] },
    )
    expect(errConsignacion).toBeNull()
    const { error: errConfirmar } = await auth.rpc('sp_confirmar_consignacion_revendedora', {
      p_id_consignacion_revendedora: idConsignacion,
    })
    expect(errConfirmar).toBeNull()

    const hoy = hoyISO()
    const { error: errRegla } = await auth.rpc('sp_crear_regla_comision', {
      p_ambito: 'revendedora',
      p_nombre: 'Regla 10.5%',
      p_id_revendedora: rev!.id_revendedora,
      p_vigente_desde: hoy,
      p_vigente_hasta: null,
      p_escalas: [{ objetivo_desde: 0, porcentaje: 10.5 }],
    })
    expect(errRegla).toBeNull()

    const { error: errVenta } = await auth.rpc('sp_registrar_venta', {
      p_lineas: [{ id_item: item!.id_item, descuentos: [] }],
      p_forma_pago: 'efectivo',
      p_canal: 'revendedora',
      p_id_revendedora: rev!.id_revendedora,
    })
    expect(errVenta).toBeNull()

    const { data: prev, error: errPrev } = await auth.rpc('preview_liquidacion', {
      p_id_revendedora: rev!.id_revendedora,
      p_desde: hoy,
      p_hasta: hoy,
      p_postergados: [],
    })
    expect(errPrev).toBeNull()

    const ts = estimarComision(Number(prev.monto_vendido), Number(prev.porcentaje_resuelto))
    expect(ts.montoEstimado).toBe(Number(prev.monto_comision))
    expect(ts.montoEstimado).toBe(4152.86)
  })
})
