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

type Cliente = Awaited<ReturnType<typeof signInAs>>

describe.skipIf(!hasTestDb)('Número corrido de regla de precio (REQ-NR)', () => {
  const sr = createServiceRoleTestClient()
  const tenants: string[] = []
  const usuarios: string[] = []

  afterAll(async () => {
    for (const t of tenants) await sr.rpc('sp_borrar_tenant', { p_id: t })
    for (const u of usuarios) await sr.auth.admin.deleteUser(u).catch(() => {})
  }, 60000)

  async function tienda(prefijo: string) {
    const f = await createTenantWithUser(prefijo)
    tenants.push(f.tenantId)
    return { f, admin: await signInAs(f) }
  }

  function crear(c: Cliente, tipo: 'margen' | 'descuento' = 'margen', valor = 0.5) {
    return c.rpc('sp_create_regla_precio', {
      p_nombre: withScopedTenant('regla'),
      p_tipo_regla: tipo,
      p_tipo_valor: 'porcentaje',
      p_valor: valor,
      p_alcance: 'global',
    })
  }

  async function numeroDe(id: string): Promise<number> {
    const r = unwrapFixture(
      'numero',
      await sr.from('regla_precio').select('numero').eq('id_regla', id).single(),
    )
    return r.numero
  }

  async function usuarioCon(f: TenantFixture, permisos: Record<string, string[]>) {
    const rol = unwrapFixture(
      'rol',
      await sr
        .from('rol')
        .insert({ id_tenant: f.tenantId, nombre: withScopedTenant('rol'), permisos })
        .select('id_rol')
        .single(),
    )
    const email = `${withScopedTenant('nr')}@example.com`
    const password = 'Fixture-Password-1!'
    const { data, error } = await sr.auth.admin.createUser({ email, password, email_confirm: true })
    if (error || !data.user) throw new Error(`auth user: ${error?.message}`)
    usuarios.push(data.user.id)
    const { error: errUsuario } = await sr.from('usuario').insert({
      id_usuario: data.user.id,
      id_tenant: f.tenantId,
      email,
      nombre_completo: 'Usuario NR',
      id_rol: rol.id_rol,
      estado_usuario: 'activo',
    })
    if (errUsuario) throw new Error(errUsuario.message)
    return signInAs({ email, password })
  }

  it('REQ-NR-01 feliz y N2: una serie por tienda, compartida entre tipos', async () => {
    const a = await tienda('nr-a')
    const b = await tienda('nr-b')
    const a1 = unwrapFixture('a1', await crear(a.admin)) as string
    const a2 = unwrapFixture('a2', await crear(a.admin, 'descuento', 0.1)) as string
    const b1 = unwrapFixture('b1', await crear(b.admin)) as string
    expect(await Promise.all([a1, a2, b1].map(numeroDe))).toEqual([1, 2, 1])
  })

  it('REQ-NR-01 N1: ignora el número enviado y rechaza cambiarlo', async () => {
    const { f } = await tienda('nr-n1')
    const r = unwrapFixture(
      'insert',
      await sr
        .from('regla_precio')
        .insert({
          id_tenant: f.tenantId,
          nombre: 'Manual',
          tipo_regla: 'margen',
          tipo_valor: 'porcentaje',
          valor: 0.5,
          alcance: 'global',
          numero: 999,
        })
        .select('id_regla, numero')
        .single(),
    )
    expect(r.numero).toBe(1)
    const { error } = await sr.from('regla_precio').update({ numero: 5 }).eq('id_regla', r.id_regla)
    expect(error?.message).toBe('regla-numero-inmutable')
  })

  it('REQ-NR-01 N4: altas simultáneas sin repetir, un alta fallida no gasta número y la baja lo conserva', async () => {
    const { admin } = await tienda('nr-n4')
    const altas = await Promise.all(Array.from({ length: 5 }, () => crear(admin)))
    const ids = altas.map((r) => unwrapFixture('alta', r) as string)
    const numeros = await Promise.all(ids.map(numeroDe))
    expect([...numeros].sort()).toEqual([1, 2, 3, 4, 5])

    const fallida = await admin.rpc('sp_create_regla_precio', {
      p_nombre: 'Sin producto',
      p_tipo_regla: 'margen',
      p_tipo_valor: 'porcentaje',
      p_valor: 0.5,
      p_alcance: 'producto',
    })
    expect(fallida.error).not.toBeNull()

    const { error } = await admin.rpc('sp_baja_regla_precio', { p_id_regla: ids[0] })
    expect(error).toBeNull()
    expect(await numeroDe(ids[0])).toBe(numeros[0])

    const siguiente = unwrapFixture('siguiente', await crear(admin)) as string
    expect(await numeroDe(siguiente)).toBe(6)
  })

  it('REQ-NR-03: devuelve la regla aplicada, avisa si está de baja y no la muestra sin ver_margenes', async () => {
    const { f, admin } = await tienda('nr-gan')
    const idRegla = unwrapFixture('regla', await crear(admin)) as string
    const cat = unwrapFixture(
      'cat',
      await sr
        .from('categoria')
        .insert({ id_tenant: f.tenantId, nombre: withScopedTenant('cat') })
        .select('id_categoria')
        .single(),
    )
    const { error } = await sr.from('producto').insert([
      { id_tenant: f.tenantId, id_categoria: cat.id_categoria, nombre: 'Con regla', precio_venta: 150, id_regla_margen_aplicada: idRegla },
      { id_tenant: f.tenantId, id_categoria: cat.id_categoria, nombre: 'Sin regla', precio_venta: 150 },
    ])
    expect(error).toBeNull()

    const leer = async (c: Cliente) => {
      const { data, error: e } = await c.rpc('rf_ganancia_por_producto')
      expect(e).toBeNull()
      return new Map(
        (data as Array<Record<string, unknown>>).map((r) => [
          r.nombre,
          [r.id_regla_aplicada, r.numero_regla, r.regla_de_baja],
        ]),
      )
    }

    const filas = await leer(admin)
    expect(filas.get('Con regla')).toEqual([idRegla, 1, false])
    expect(filas.get('Sin regla')).toEqual([null, null, false])

    const { error: errBaja } = await admin.rpc('sp_baja_regla_precio', { p_id_regla: idRegla })
    expect(errBaja).toBeNull()
    expect((await leer(admin)).get('Con regla')).toEqual([idRegla, 1, true])

    const limitado = await usuarioCon(f, { precios: ['ver'], inventario: ['ver'] })
    const filasLimitado = await leer(limitado)
    expect(filasLimitado.size).toBe(2)
    expect(filasLimitado.get('Con regla')).toEqual([null, null, false])

    const { admin: ajeno } = await tienda('nr-ajeno')
    expect((await leer(ajeno)).size).toBe(0)
  })
})
