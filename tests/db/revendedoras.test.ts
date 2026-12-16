import { describe, expect, it } from 'vitest'
import { createServiceRoleTestClient } from '@/lib/dal/supabase-test'
import { createTenantWithUser, hasTestDb, signInAs, unwrapFixture, withScopedTenant } from './_helpers'

describe.skipIf(!hasTestDb)('revendedora — 00076', () => {
  it('aislamiento por tenant (REQ-RV-MOD-04)', async () => {
    const tenantA = await createTenantWithUser('revendedora-a')
    const tenantB = await createTenantWithUser('revendedora-b')

    const authA = await signInAs(tenantA)
    const authB = await signInAs(tenantB)

    const serviceRole = createServiceRoleTestClient()
    const { data: modulo, error: errModulo } = await serviceRole.from('modulo').select('id_modulo').eq('codigo', 'revendedoras').single()
    expect(errModulo).toBeNull()
    const { error: errModA } = await serviceRole.from('tenant_modulo').insert({ id_tenant: tenantA.tenantId, id_modulo: modulo!.id_modulo, habilitado: true })
    expect(errModA).toBeNull()
    const { error: errModB } = await serviceRole.from('tenant_modulo').insert({ id_tenant: tenantB.tenantId, id_modulo: modulo!.id_modulo, habilitado: true })
    expect(errModB).toBeNull()
    
    // A crea revendedora
    const { error: errA, data: idRevA } = await authA.rpc('sp_crear_revendedora', {
      p_nombre: 'Reven A',
      p_apellido: 'A',
      p_telefono: '111',
      p_email: 'a@re.com'
    })
    expect(errA).toBeNull()

    // B no puede ver la de A
    const { data: listB } = await authB.from('revendedora').select('id_revendedora')
    expect(listB).toEqual([])

    // A intenta inserción cruzada (RLS la rechaza o el default lo impide)
    const { error: errCross } = await authA.from('revendedora').insert({
      id_tenant: tenantB.tenantId,
      nombre: 'Hacking',
      apellido: 'B',
    })
    expect(errCross).not.toBeNull()

    // B intenta editar o dar de baja la de A
    const { error: errEditB } = await authB.rpc('sp_editar_revendedora', {
      p_id: idRevA,
      p_nombre: 'Hacking',
      p_apellido: 'A',
    })
    expect(errEditB).not.toBeNull()
    expect(errEditB?.message).toMatch(/revendedora-not-found|P0002/)

    const { error: errBajaB } = await authB.rpc('sp_baja_revendedora', {
      p_id: idRevA,
    })
    expect(errBajaB).not.toBeNull()
    expect(errBajaB?.message).toMatch(/revendedora-not-found|P0002/)
  })

  it('rechaza si el módulo está apagado (REQ-RV-MOD)', async () => {
    const tenant = await createTenantWithUser('revendedora-apagado')
    const auth = await signInAs(tenant)
    // No habilitamos el módulo.

    const { error } = await auth.rpc('sp_crear_revendedora', {
      p_nombre: 'Reven Apagado',
      p_apellido: 'Apagado',
      p_telefono: '222',
      p_email: 'x@re.com'
    })
    
    expect(error).not.toBeNull()
    expect(error?.message).toMatch(/modulo-revendedoras-deshabilitado/)
  })

  it('baja idempotente', async () => {
    const tenant = await createTenantWithUser('revendedora-baja')
    const auth = await signInAs(tenant)
    const serviceRole = createServiceRoleTestClient()
    const { data: modulo } = await serviceRole.from('modulo').select('id_modulo').eq('codigo', 'revendedoras').single()
    await serviceRole.from('tenant_modulo').insert({ id_tenant: tenant.tenantId, id_modulo: modulo!.id_modulo, habilitado: true })

    const { data: id } = await auth.rpc('sp_crear_revendedora', {
      p_nombre: 'A',
      p_apellido: 'B'
    })

    const { error: err1 } = await auth.rpc('sp_baja_revendedora', { p_id: id })
    expect(err1).toBeNull()

    const { error: err2 } = await auth.rpc('sp_baja_revendedora', { p_id: id })
    expect(err2).toBeNull() // idempotente
  })

  it('registra en auditoria y controla email duplicado', async () => {
    const tenant = await createTenantWithUser('revendedora-audit')
    const auth = await signInAs(tenant)
    const serviceRole = createServiceRoleTestClient()
    const { data: modulo } = await serviceRole.from('modulo').select('id_modulo').eq('codigo', 'revendedoras').single()
    await serviceRole.from('tenant_modulo').insert({ id_tenant: tenant.tenantId, id_modulo: modulo!.id_modulo, habilitado: true })

    const { data: id, error: err1 } = await auth.rpc('sp_crear_revendedora', {
      p_nombre: 'C',
      p_apellido: 'D',
      p_email: 'unico@re.com'
    })
    expect(err1).toBeNull()

    // auditoria crear
    const { data: audit1 } = await serviceRole.from('auditoria').select('*').eq('entidad', 'revendedora').eq('accion', 'crear').eq('entidad_id', id)
    expect(audit1).toHaveLength(1)

    // email duplicado
    const { error: errDup } = await auth.rpc('sp_crear_revendedora', {
      p_nombre: 'E',
      p_apellido: 'F',
      p_email: 'unico@re.com'
    })
    expect(errDup?.code).toBe('23505')

    // editar
    const { error: errEdit } = await auth.rpc('sp_editar_revendedora', {
      p_id: id,
      p_nombre: 'CC',
      p_apellido: 'D',
      p_email: 'unico2@re.com'
    })
    expect(errEdit).toBeNull()

    // auditoria editar
    const { data: audit2 } = await serviceRole.from('auditoria').select('*').eq('entidad', 'revendedora').eq('accion', 'editar').eq('entidad_id', id)
    expect(audit2).toHaveLength(1)

    // baja
    await auth.rpc('sp_baja_revendedora', { p_id: id })
    const { data: audit3 } = await serviceRole.from('auditoria').select('*').eq('entidad', 'revendedora').eq('accion', 'baja').eq('entidad_id', id)
    expect(audit3).toHaveLength(1)

    // despues de la baja puedo usar el email
    const { error: errFree } = await auth.rpc('sp_crear_revendedora', {
      p_nombre: 'New',
      p_apellido: 'User',
      p_email: 'unico2@re.com'
    })
    expect(errFree).toBeNull()
  })
})

async function setupRevendedoraAcceso(prefix: string, opts?: { conUsuario?: boolean }) {
  const tenant = await createTenantWithUser(prefix)
  const auth = await signInAs(tenant)
  const { serviceRole } = tenant

  const modulo = unwrapFixture(
    'modulo revendedoras',
    await serviceRole.from('modulo').select('id_modulo').eq('codigo', 'revendedoras').single(),
  )
  const { error: errMod } = await serviceRole
    .from('tenant_modulo')
    .insert({ id_tenant: tenant.tenantId, id_modulo: modulo.id_modulo, habilitado: true })
  if (errMod) throw new Error(`tenant_modulo insert: ${errMod.message}`)

  const { data: idRevendedora, error: errRev } = await auth.rpc('sp_crear_revendedora', {
    p_nombre: 'Rev',
    p_apellido: prefix,
    p_email: `${withScopedTenant(prefix)}@rev.test`,
  })
  if (errRev || !idRevendedora) {
    throw new Error(`sp_crear_revendedora: ${errRev?.message ?? 'sin id'}`)
  }

  if (!opts?.conUsuario) {
    return { tenant, auth, idRevendedora: idRevendedora as string }
  }

  const rolRev = unwrapFixture(
    'rol revendedora',
    await serviceRole
      .from('rol')
      .insert({
        id_tenant: tenant.tenantId,
        nombre: 'Revendedora',
        permisos: { revendedoras: ['ver_propio', 'vender'] },
      })
      .select('id_rol')
      .single(),
  )

  const revEmail = `${withScopedTenant(`${prefix}-rev`)}@example.com`
  const revPassword = 'Rev-Password-1!'
  const { data: authRevUser, error: errAuthRev } = await serviceRole.auth.admin.createUser({
    email: revEmail,
    password: revPassword,
    email_confirm: true,
  })
  if (errAuthRev || !authRevUser?.user) {
    throw new Error(`createUser revendedora: ${errAuthRev?.message ?? 'sin user'}`)
  }

  const { error: errEnlazar } = await serviceRole.rpc('sp_enlazar_revendedora_usuario', {
    p_id_revendedora: idRevendedora,
    p_id_usuario: authRevUser.user.id,
    p_id_tenant: tenant.tenantId,
    p_email: revEmail,
    p_nombre: `Rev ${prefix}`,
    p_id_rol: rolRev.id_rol,
  })
  if (errEnlazar) throw new Error(`sp_enlazar_revendedora_usuario: ${errEnlazar.message}`)

  return {
    tenant,
    auth,
    idRevendedora: idRevendedora as string,
    revUserId: authRevUser.user.id,
    revEmail,
    revPassword,
  }
}

describe.skipIf(!hasTestDb)('sp_revocar_acceso_revendedora — 00179', () => {
  it('1. caso feliz: desvincula revendedora.id_usuario y pasa usuario a inactivo', async () => {
    const fx = await setupRevendedoraAcceso('revocar-ok', { conUsuario: true })

    const { error } = await fx.auth.rpc('sp_revocar_acceso_revendedora', {
      p_id_revendedora: fx.idRevendedora,
    })
    expect(error).toBeNull()

    const rev = unwrapFixture(
      'revendedora post-revocar',
      await fx.tenant.serviceRole
        .from('revendedora')
        .select('id_usuario')
        .eq('id_revendedora', fx.idRevendedora)
        .single(),
    )
    expect(rev.id_usuario).toBeNull()

    const usr = unwrapFixture(
      'usuario post-revocar',
      await fx.tenant.serviceRole
        .from('usuario')
        .select('estado_usuario')
        .eq('id_usuario', fx.revUserId!)
        .single(),
    )
    expect(usr.estado_usuario).toBe('inactivo')
  })

  it('2. todo o nada: si el usuario no existe en el tenant (usuario-not-found), la revendedora sigue vinculada', async () => {
    const fxA = await setupRevendedoraAcceso('revocar-tx-a', { conUsuario: true })
    const fxB = await createTenantWithUser('revocar-tx-b')

    const { error: errMove } = await fxA.tenant.serviceRole
      .from('usuario')
      .update({ id_tenant: fxB.tenantId })
      .eq('id_usuario', fxA.revUserId!)
    expect(errMove).toBeNull()

    const { error } = await fxA.auth.rpc('sp_revocar_acceso_revendedora', {
      p_id_revendedora: fxA.idRevendedora,
    })
    expect(error).not.toBeNull()
    expect(error?.message).toContain('usuario-not-found')

    const rev = unwrapFixture(
      'revendedora post-rollback',
      await fxA.tenant.serviceRole
        .from('revendedora')
        .select('id_usuario')
        .eq('id_revendedora', fxA.idRevendedora)
        .single(),
    )
    expect(rev.id_usuario).toBe(fxA.revUserId)
  })

  it('3. cruce de tenant: operador de A con revendedora de B -> revendedora-not-found y B intacto', async () => {
    const fxA = await setupRevendedoraAcceso('revocar-cross-a', { conUsuario: false })
    const fxB = await setupRevendedoraAcceso('revocar-cross-b', { conUsuario: true })

    const { error } = await fxA.auth.rpc('sp_revocar_acceso_revendedora', {
      p_id_revendedora: fxB.idRevendedora,
    })
    expect(error).not.toBeNull()
    expect(error?.message).toContain('revendedora-not-found')

    const revB = unwrapFixture(
      'revendedora B intacta',
      await fxB.tenant.serviceRole
        .from('revendedora')
        .select('id_usuario')
        .eq('id_revendedora', fxB.idRevendedora)
        .single(),
    )
    expect(revB.id_usuario).toBe(fxB.revUserId)
  })

  it('4. sin permiso revendedoras.editar -> no-permission', async () => {
    const fx = await setupRevendedoraAcceso('revocar-noperm', { conUsuario: true })
    const { serviceRole } = fx.tenant

    const rolSinEditar = unwrapFixture(
      'rol solo ver',
      await serviceRole
        .from('rol')
        .insert({
          id_tenant: fx.tenant.tenantId,
          nombre: 'Solo ver revendedoras',
          permisos: { revendedoras: ['ver'] },
        })
        .select('id_rol')
        .single(),
    )

    const email = `${withScopedTenant('revocar-operador')}@example.com`
    const password = 'Op-Password-1!'
    const { data: opAuth, error: errOp } = await serviceRole.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    })
    if (errOp || !opAuth?.user) throw new Error(`createUser operador: ${errOp?.message}`)

    unwrapFixture(
      'usuario operador insert',
      await serviceRole
        .from('usuario')
        .insert({
          id_usuario: opAuth.user.id,
          id_tenant: fx.tenant.tenantId,
          email,
          nombre_completo: 'Operador Sin Editar',
          id_rol: rolSinEditar.id_rol,
        })
        .select('id_usuario')
        .single(),
    )

    const authOp = await signInAs({ email, password })
    const { error } = await authOp.rpc('sp_revocar_acceso_revendedora', {
      p_id_revendedora: fx.idRevendedora,
    })
    expect(error).not.toBeNull()
    expect(error?.message).toContain('no-permission')
  })

  it('5. revendedora logueada no puede revocarse a sí misma -> no-permission', async () => {
    const fx = await setupRevendedoraAcceso('revocar-self', { conUsuario: true })
    const authRev = await signInAs({ email: fx.revEmail!, password: fx.revPassword! })

    const { error } = await authRev.rpc('sp_revocar_acceso_revendedora', {
      p_id_revendedora: fx.idRevendedora,
    })
    expect(error).not.toBeNull()
    expect(error?.message).toContain('no-permission')
  })

  it('6. revendedora sin acceso (id_usuario null) -> sin-acceso', async () => {
    const fx = await setupRevendedoraAcceso('revocar-sinacc', { conUsuario: false })

    const { error } = await fx.auth.rpc('sp_revocar_acceso_revendedora', {
      p_id_revendedora: fx.idRevendedora,
    })
    expect(error).not.toBeNull()
    expect(error?.message).toContain('sin-acceso')
  })
})
