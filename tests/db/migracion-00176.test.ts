import { describe, expect, it } from 'vitest'
import { createServiceRoleTestClient } from '@/lib/dal/supabase-test'
import { createTenantWithUser, hasTestDb, signInAs, unwrapFixture } from './_helpers'

describe.skipIf(!hasTestDb)('permiso ventas.ver_historial (00176)', () => {
  it('rol con ventas.ver + ventas.crear sin ver_historial: auth_tiene_permiso retorna false pero puede leer detalle de venta previa', async () => {
    const admin = await createTenantWithUser('vvh-admin')
    const sr = createServiceRoleTestClient()

    const { data: rolVendedor } = await sr
      .from('rol')
      .insert({
        id_tenant: admin.tenantId,
        nombre: 'Vendedor',
        permisos: { ventas: ['ver', 'crear'] },
      })
      .select('id_rol')
      .single()

    const { data: vendedorAuth, error: authErr } = await sr.auth.admin.createUser({
      email: `vendedor-${Date.now()}@test.local`,
      password: 'Password123!',
      email_confirm: true,
      app_metadata: { tenant_id: admin.tenantId },
    })
    expect(authErr).toBeNull()
    const vendedorId = vendedorAuth.user!.id

    await sr.from('usuario').insert({
      id_usuario: vendedorId,
      id_tenant: admin.tenantId,
      email: vendedorAuth.user!.email!,
      nombre_completo: 'Vendedor Test',
      id_rol: rolVendedor!.id_rol,
      estado_usuario: 'activo',
    })

    // Venta de la semana pasada
    const semanaPasada = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
    const venta = unwrapFixture(
      'venta semana pasada',
      await sr
        .from('venta')
        .insert({
          id_tenant: admin.tenantId,
          fecha: semanaPasada,
          forma_pago: 'efectivo',
          canal: 'local',
          total: 0,
          estado_venta: 'registrada',
        })
        .select('id_venta')
        .single(),
    )

    const asVendedor = await signInAs({
      email: vendedorAuth.user!.email!,
      password: 'Password123!',
    })

    const { data: tieneHistorial } = await asVendedor.rpc('auth_tiene_permiso', {
      p_modulo: 'ventas',
      p_accion: 'ver_historial',
    })
    expect(tieneHistorial).toBe(false)

    // Puede abrir el detalle de la venta de la semana pasada (para cambios)
    const { data: detalle, error: detErr } = await asVendedor
      .from('venta')
      .select('id_venta, total')
      .eq('id_venta', venta.id_venta)
      .maybeSingle()

    expect(detErr).toBeNull()
    expect(detalle?.id_venta).toBe(venta.id_venta)
  })

  it('rol Administrador tiene ventas.ver_historial habilitado', async () => {
    const admin = await createTenantWithUser('vvh-adm-ok')
    const asAdmin = await signInAs(admin)

    const { data: tieneHistorial } = await asAdmin.rpc('auth_tiene_permiso', {
      p_modulo: 'ventas',
      p_accion: 'ver_historial',
    })
    expect(tieneHistorial).toBe(true)
  })
})
