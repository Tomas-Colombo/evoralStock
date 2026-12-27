import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createTenantWithUser, hasTestDb, signInAs, unwrapFixture } from './_helpers'

let currentClient: Awaited<ReturnType<typeof signInAs>>

vi.mock('@/lib/dal/supabase', () => ({
  createServerClient: async () => currentClient,
}))

const { listCargosPendientesProveedor, listFacturasProveedorPaginado } = await import(
  '@/lib/dal/cuenta-corriente/cargo'
)
const { listPagosProveedorPaginado } = await import('@/lib/dal/cuenta-corriente/pago')
const { listProveedoresPaginado } = await import('@/lib/dal/inventario/proveedor')

const TODO = { pagina: 1, limite: 25 }

/**
 * Cuenta del proveedor: facturas A-1 en dos partes (100 + 200), B-1 (400) y C-1
 * en dólares (50). Un pago de 150 a cuenta, uno de 400 dirigido a B-1 y uno
 * anulado: quedan A-1 debiendo 150 y B-1 pagada.
 */
describe.skipIf(!hasTestDb)('Cuenta corriente — filtros y paginación en la base', () => {
  let idProveedor: string

  beforeAll(async () => {
    const f = await createTenantWithUser('ccp_filtros')
    const admin = await signInAs(f)
    currentClient = admin
    const db = f.serviceRole
    const modulo = unwrapFixture(
      'modulo',
      await db.from('modulo').select('id_modulo').eq('codigo', 'cuenta_corriente').single(),
    )
    const { error: eMod } = await db
      .from('tenant_modulo')
      .upsert(
        { id_tenant: f.tenantId, id_modulo: modulo.id_modulo, habilitado: true },
        { onConflict: 'id_tenant,id_modulo' },
      )
    if (eMod) throw new Error(eMod.message)

    const proveedores = unwrapFixture(
      'proveedores',
      await db
        .from('proveedor')
        .insert([
          { id_tenant: f.tenantId, nombre: 'Pérez, Juan (h)', tipo: 'mayorista', cuit: '20-111', activo: true },
          { id_tenant: f.tenantId, nombre: 'Baja SA', tipo: 'particular', activo: false },
        ])
        .select('id_proveedor, nombre'),
    )
    idProveedor = proveedores.find((p) => p.nombre !== 'Baja SA')!.id_proveedor

    const cargos: Record<string, string> = {}
    for (const c of [
      { remito: 'A-1', parte: 1, fecha: '2026-03-01', moneda: 'ARS', total: 100 },
      { remito: 'A-1', parte: 2, fecha: '2026-03-20', moneda: 'ARS', total: 200 },
      { remito: 'B-1', parte: 1, fecha: '2026-03-10', moneda: 'ARS', total: 400 },
      { remito: 'C-1', parte: 1, fecha: '2026-04-01', moneda: 'USD', total: 50 },
    ]) {
      const ingreso = unwrapFixture(
        'ingreso',
        // Con la usuaria: un trigger exige el permiso para poner la condición de pago.
        await admin
          .from('ingreso_mercaderia')
          .insert({
            id_tenant: f.tenantId,
            id_proveedor: idProveedor,
            tipo_ingreso: 'compra',
            numero_remito: c.remito,
            numero_parte: c.parte,
            moneda: c.moneda,
            condicion_pago: 'cuenta_corriente',
            fecha: `${c.fecha}T12:00:00-03:00`,
          })
          .select('id_ingreso')
          .single(),
      )
      const cargo = unwrapFixture(
        'cargo',
        await db
          .from('cargo_proveedor')
          .insert({
            id_tenant: f.tenantId,
            id_proveedor: idProveedor,
            origen: 'ingreso',
            id_ingreso: ingreso.id_ingreso,
            fecha: c.fecha,
            moneda: c.moneda,
            total: c.total,
          })
          .select('id_cargo')
          .single(),
      )
      cargos[`${c.remito}/${c.parte}`] = cargo.id_cargo
    }

    async function pagar(monto: number, medio: string, fecha: string, idCargo: string | null) {
      const { data, error } = await admin.rpc('sp_registrar_pago_proveedor', {
        p_id_proveedor: idProveedor,
        p_fecha: fecha,
        p_moneda_deuda: 'ARS',
        p_moneda_entrega: 'ARS',
        p_monto_entrega: monto,
        p_medio_pago: medio,
        p_id_cargo: idCargo,
        p_id_operacion: crypto.randomUUID(),
      })
      if (error) throw new Error(`pagar: ${error.message}`)
      return data as string
    }
    await pagar(150, 'efectivo', '2026-04-05', null)
    await pagar(400, 'transferencia', '2026-04-06', cargos['B-1/1'])
    const anulado = await pagar(10, 'efectivo', '2026-04-07', null)
    const { error: eAnular } = await admin.rpc('sp_anular_pago_proveedor', {
      p_id_pago: anulado,
      p_motivo: 'error de carga',
    })
    if (eAnular) throw new Error(eAnular.message)
  })

  async function facturas(opts: Partial<Parameters<typeof listFacturasProveedorPaginado>[1]> = {}) {
    const { grupos, total } = await listFacturasProveedorPaginado(idProveedor, { ...TODO, ...opts })
    return { grupos: grupos.filter((g) => g.tipo === 'factura'), total }
  }

  async function remitos(opts: Parameters<typeof facturas>[0] = {}) {
    const { grupos, total } = await facturas(opts)
    return { remitos: grupos.map((g) => g.numeroRemito), total }
  }

  it('pagina por factura sin partirla: abiertas de la más vieja a la más nueva, después las pagadas', async () => {
    expect(await remitos()).toEqual({ remitos: ['A-1', 'C-1', 'B-1'], total: 3 })

    const p1 = await facturas({ limite: 1 })
    expect(p1.total).toBe(3)
    expect(p1.grupos).toHaveLength(1)
    expect(p1.grupos[0].partes).toHaveLength(2)
    expect((await remitos({ pagina: 2, limite: 1 })).remitos).toEqual(['C-1'])
  })

  it('filtra después de imputar: cada filtro devuelve lo que resta de verdad', async () => {
    expect((await remitos({ estado: 'pagadas' })).remitos).toEqual(['B-1'])
    expect((await remitos({ estado: 'pendientes' })).remitos).toEqual(['A-1', 'C-1'])
    expect((await remitos({ moneda: 'USD' })).remitos).toEqual(['C-1'])
    expect((await remitos({ desde: '2026-03-05', hasta: '2026-03-31' })).remitos).toEqual(['B-1'])
    expect((await remitos({ remito: 'a-' })).remitos).toEqual(['A-1'])
    expect((await remitos({ remito: '%' })).remitos).toEqual([])

    const { grupos } = await facturas({ remito: 'A-1' })
    expect(grupos[0].resta).toBe(150)
  })

  it('lista para pagar solo lo impago de la moneda, de lo más viejo a lo más nuevo', async () => {
    const { cargos, hayMas } = await listCargosPendientesProveedor({ idProveedor, moneda: 'ARS' })
    expect(cargos.map((c) => [c.numero_remito, c.numero_parte, c.resta])).toEqual([['A-1', 2, 150]])
    expect(hayMas).toBe(false)
  })

  it('filtra pagos por estado, medio y fecha, y trae la factura a la que se dirigió', async () => {
    const montos = async (opts: Parameters<typeof listPagosProveedorPaginado>[1]) =>
      (await listPagosProveedorPaginado(idProveedor, { ...TODO, ...opts })).items.map(
        (p) => p.monto_entrega,
      )
    expect(await montos({})).toEqual([10, 400, 150])
    expect(await montos({ estado: 'vigentes' })).toEqual([400, 150])
    expect(await montos({ estado: 'anulados' })).toEqual([10])
    expect(await montos({ medio: 'efectivo' })).toEqual([10, 150])
    expect(await montos({ desde: '2026-04-06', hasta: '2026-04-06' })).toEqual([400])
    expect(await montos({ moneda: 'USD' })).toEqual([])

    const { items } = await listPagosProveedorPaginado(idProveedor, {
      ...TODO,
      medio: 'transferencia',
    })
    expect(items[0].destino).toEqual({ origen: 'ingreso', numero_remito: 'B-1', numero_parte: 1 })
  })

  it('proveedores: busca con comas y paréntesis, y filtra por estado y tipo', async () => {
    const nombres = async (opts: object) =>
      (await listProveedoresPaginado({ page: 1, pageSize: 25, ...opts })).rows.map((p) => p.nombre)
    expect(await nombres({ search: 'pérez, juan (h' })).toEqual(['Pérez, Juan (h)'])
    expect(await nombres({ search: '20-111' })).toEqual(['Pérez, Juan (h)'])
    expect(await nombres({ search: '%' })).toEqual([])
    expect(await nombres({ estado: 'baja' })).toEqual(['Baja SA'])
    expect(await nombres({ estado: 'activos', tipo: 'particular' })).toEqual([])
  })
})
