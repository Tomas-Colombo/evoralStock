import { describe, expect, it } from 'vitest'
import { hasTestDb, unwrapFixture } from './_helpers'
import {
  cuotasDe,
  venderContado,
  venderFinanciado,
  ventaFixture,
  type VentaFixture,
} from './_fixtures-ventas'

/**
 * Corregir cliente y nota de una venta sin anularla (00185).
 *
 * Las correcciones van con la sesión del tenant; las verificaciones leen con
 * service_role para que RLS no esconda una fila mal escrita. El permiso
 * (`ventas.editar`) se cubre en `rls-por-permiso.test.ts` con el resto del módulo.
 */

function corregir(f: VentaFixture, idVenta: string, idCliente: string | null, nota: string | null = null) {
  return f.authenticated.rpc('sp_corregir_venta', {
    p_id_venta: idVenta,
    p_id_cliente: idCliente,
    p_observaciones: nota,
  })
}

async function otroCliente(f: VentaFixture, activo = true): Promise<string> {
  const c = unwrapFixture(
    'cliente insert',
    await f.serviceRole
      .from('cliente')
      .insert({ id_tenant: f.tenantId, nombre: 'Berta', apellido: 'Gómez', activo })
      .select('id_cliente')
      .single(),
  ) as { id_cliente: string }
  return c.id_cliente
}

async function ventaDe(f: VentaFixture, idVenta: string) {
  return unwrapFixture(
    'venta select',
    await f.serviceRole
      .from('venta')
      .select('id_cliente, observaciones, total, fecha, estado_venta')
      .eq('id_venta', idVenta)
      .single(),
  ) as {
    id_cliente: string | null
    observaciones: string | null
    total: string
    fecha: string
    estado_venta: string
  }
}

async function clientesDeCuotas(f: VentaFixture, idVenta: string) {
  const filas = unwrapFixture(
    'cuotas select',
    await f.serviceRole.from('cuota_financiada').select('id_cliente').eq('id_venta', idVenta),
  ) as Array<{ id_cliente: string }>
  return filas.map((c) => c.id_cliente)
}

async function correccionesAuditadas(f: VentaFixture, idVenta: string) {
  return unwrapFixture(
    'auditoria select',
    await f.serviceRole
      .from('auditoria')
      .select('id_usuario, cambios')
      .eq('id_tenant', f.tenantId)
      .eq('entidad', 'venta')
      .eq('entidad_id', idVenta)
      .eq('accion', 'corregir'),
  ) as Array<{ id_usuario: string; cambios: Record<string, unknown> }>
}

async function venderOk(venta: ReturnType<typeof venderContado>): Promise<string> {
  const { data, error } = await venta
  expect(error, 'sp_registrar_venta').toBeNull()
  return data as string
}

describe.skipIf(!hasTestDb)('sp_corregir_venta (00185)', () => {
  it('pone el cliente olvidado y la nota sin tocar lo demás, y audita el antes y el después', async () => {
    const f = await ventaFixture('corr-olvido')
    const idVenta = await venderOk(venderContado(f, { idCliente: null }))
    const antes = await ventaDe(f, idVenta)
    expect(antes.id_cliente).toBeNull()

    const { error } = await corregir(f, idVenta, f.idCliente, '  Retira el sábado  ')
    expect(error).toBeNull()

    expect(await ventaDe(f, idVenta)).toEqual({
      ...antes,
      id_cliente: f.idCliente,
      observaciones: 'Retira el sábado',
    })

    const auditadas = await correccionesAuditadas(f, idVenta)
    expect(auditadas).toHaveLength(1)
    expect(auditadas[0].id_usuario).toBe(f.userId)
    expect(auditadas[0].cambios).toEqual({
      id_cliente: { antes: null, despues: f.idCliente },
      cuotas_reasignadas: 0,
      observaciones: { antes: antes.observaciones, despues: 'Retira el sábado' },
    })
  })

  it('una venta al contado puede volver a Mostrador', async () => {
    const f = await ventaFixture('corr-mostrador')
    const idVenta = await venderOk(venderContado(f))

    const { error } = await corregir(f, idVenta, null)
    expect(error).toBeNull()
    expect((await ventaDe(f, idVenta)).id_cliente).toBeNull()
  })

  it('guardar sin cambios no deja auditoría', async () => {
    const f = await ventaFixture('corr-sin-cambios')
    const idVenta = await venderOk(venderContado(f))
    const { observaciones } = await ventaDe(f, idVenta)

    const { error } = await corregir(f, idVenta, f.idCliente, observaciones)
    expect(error).toBeNull()
    expect(await correccionesAuditadas(f, idVenta)).toHaveLength(0)
  })

  it('en una venta en cuotas, toda la deuda pasa al cliente nuevo sin cambiar los montos', async () => {
    const f = await ventaFixture('corr-cuotas')
    const idVenta = await venderOk(
      venderFinanciado(f, { cuotas: 3, primerVencimiento: '2027-01-10' }),
    )
    const cuotasAntes = await cuotasDe(f, idVenta)
    const idNuevo = await otroCliente(f)

    const { error } = await corregir(f, idVenta, idNuevo)
    expect(error).toBeNull()

    expect((await ventaDe(f, idVenta)).id_cliente).toBe(idNuevo)
    expect(await clientesDeCuotas(f, idVenta)).toEqual([idNuevo, idNuevo, idNuevo])
    expect(await cuotasDe(f, idVenta)).toEqual(cuotasAntes)

    const [auditada] = await correccionesAuditadas(f, idVenta)
    expect(auditada.cambios).toMatchObject({ cuotas_reasignadas: 3 })
  })

  it('una venta en cuotas no puede quedar sin cliente', async () => {
    const f = await ventaFixture('corr-cuotas-sin-cliente')
    const idVenta = await venderOk(
      venderFinanciado(f, { cuotas: 2, primerVencimiento: '2027-01-10' }),
    )

    const { error } = await corregir(f, idVenta, null)
    expect(error?.message).toContain('financiacion-sin-cliente')
    expect((await ventaDe(f, idVenta)).id_cliente).toBe(f.idCliente)
    expect(await clientesDeCuotas(f, idVenta)).toEqual([f.idCliente, f.idCliente])
  })

  it('con comprobante emitido se rechaza el cambio de cliente pero se acepta la nota', async () => {
    const f = await ventaFixture('corr-comprobante')
    const idVenta = await venderOk(venderContado(f))
    const { error: errComprobante } = await f.authenticated.rpc('sp_emitir_comprobante', {
      p_id_venta: idVenta,
      p_tipo: 'factura_b',
      p_numero: '0001-00000001',
    })
    expect(errComprobante, 'sp_emitir_comprobante').toBeNull()
    const idNuevo = await otroCliente(f)

    const { error: errCliente } = await corregir(f, idVenta, idNuevo, 'No debe guardarse')
    expect(errCliente?.message).toContain('venta-con-comprobante')

    const { error: errNota } = await corregir(f, idVenta, f.idCliente, 'Solo la nota')
    expect(errNota).toBeNull()
    expect(await ventaDe(f, idVenta)).toMatchObject({
      id_cliente: f.idCliente,
      observaciones: 'Solo la nota',
    })
  })

  it('una venta anulada no se corrige', async () => {
    const f = await ventaFixture('corr-anulada')
    const idVenta = await venderOk(venderContado(f))
    const { error: errAnular } = await f.authenticated.rpc('sp_anular_venta', {
      p_id_venta: idVenta,
      p_motivo: 'Prueba',
    })
    expect(errAnular, 'sp_anular_venta').toBeNull()

    const { error } = await corregir(f, idVenta, f.idCliente, 'Tarde')
    expect(error?.message).toContain('venta-ya-anulada')
  })

  it('rechaza un cliente dado de baja y uno de otro negocio', async () => {
    const f = await ventaFixture('corr-cliente-invalido')
    const ajeno = await ventaFixture('corr-cliente-ajeno')
    const idVenta = await venderOk(venderContado(f))

    for (const idCliente of [await otroCliente(f, false), ajeno.idCliente]) {
      const { error } = await corregir(f, idVenta, idCliente)
      expect(error?.message).toContain('cliente-invalido')
    }
    expect((await ventaDe(f, idVenta)).id_cliente).toBe(f.idCliente)
  })

  it('no alcanza la venta de otro negocio', async () => {
    const f = await ventaFixture('corr-tenant-a')
    const ajeno = await ventaFixture('corr-tenant-b')
    const idVenta = await venderOk(venderContado(f))

    const { error } = await corregir(ajeno, idVenta, ajeno.idCliente, 'Intruso')
    expect(error?.message).toContain('venta-not-found')
    expect((await ventaDe(f, idVenta)).id_cliente).toBe(f.idCliente)
  })

  it('rechaza una nota de más de 1000 caracteres', async () => {
    const f = await ventaFixture('corr-nota-larga')
    const idVenta = await venderOk(venderContado(f))

    const { error } = await corregir(f, idVenta, f.idCliente, 'a'.repeat(1001))
    expect(error?.message).toContain('observaciones-largas')
  })

  it('el UPDATE directo de id_cliente sigue bloqueado, incluso después de una corrección', async () => {
    const f = await ventaFixture('corr-update-directo')
    const idVenta = await venderOk(venderContado(f))
    const idNuevo = await otroCliente(f)
    const directo = () =>
      f.authenticated.from('venta').update({ id_cliente: idNuevo }).eq('id_venta', idVenta)

    expect((await directo()).error?.message).toMatch(/^venta-inmutable/)

    const { error } = await corregir(f, idVenta, null)
    expect(error).toBeNull()

    expect((await directo()).error?.message).toMatch(/^venta-inmutable/)
    expect((await ventaDe(f, idVenta)).id_cliente).toBeNull()
  })
})
