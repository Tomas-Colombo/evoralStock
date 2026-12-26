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
  promise: PromiseLike<{ data: T; error: { message: string } | null }>,
): Promise<T> {
  const { data, error } = await promise
  if (error) throw new Error(`RPC ${what} failed: ${error.message}`)
  return data
}

async function togglePaquete(
  serviceRole: ServiceClient,
  tenantId: string,
  paquete: 'cuentaCorriente' | 'consignacionProveedor',
  habilitado: boolean,
) {
  const email = `${withScopedTenant('sa_mod')}@utopia.test`
  const { data: saUser } = await serviceRole.auth.admin.createUser({
    email,
    password: 'Password123!',
    email_confirm: true,
  })
  if (!saUser?.user) throw new Error('superadmin createUser failed')
  await serviceRole.from('superadmin').insert({ id_auth_user: saUser.user.id })
  const { error } = await serviceRole.rpc('sp_toggle_tenant_modulo_admin', {
    p_id_tenant: tenantId,
    p_paquete: paquete,
    p_habilitado: habilitado,
    p_actor: saUser.user.id,
    p_ip: null,
  })
  if (error) throw new Error(`togglePaquete(${paquete}, ${habilitado}) failed: ${error.message}`)
}

async function habilitarModulo(serviceRole: ServiceClient, tenantId: string, codigo: string) {
  if (codigo === 'consignaciones' || codigo === 'rendiciones') {
    await togglePaquete(serviceRole, tenantId, 'consignacionProveedor', true)
    return
  }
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

  const client = await signInAs({ email, password })
  return { client, userId: authUser.user.id }
}

async function crearProveedor(
  serviceRole: ServiceClient,
  tenantId: string,
  nombre: string,
  tipo: 'mayorista' | 'consignatario' = 'mayorista',
) {
  return unwrapFixture(
    `proveedor ${nombre}`,
    await serviceRole
      .from('proveedor')
      .insert({ id_tenant: tenantId, nombre, tipo, activo: true })
      .select('id_proveedor, nombre, tipo')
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

async function crearProducto(
  serviceRole: ServiceClient,
  tenantId: string,
  idCategoria: string,
  nombre = 'Remera Test',
) {
  return unwrapFixture(
    `producto ${nombre}`,
    await serviceRole
      .from('producto')
      .insert({ id_tenant: tenantId, id_categoria: idCategoria, nombre, activo: true })
      .select('id_producto')
      .single(),
  )
}

describe.skipIf(!hasTestDb)('Cuenta corriente proveedores — Tanda 2 Ingresos (M2)', () => {
  describe('REQ-CCP-04 — Todo ingreso guarda su condición', () => {
    it('REQ-CCP-04 Feliz: vendedor sin cargar_costos ni editar hereda condición y moneda USD habitual', async () => {
      const f = await createTenantWithUser('ccp04_feliz_sin_costos')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const provUsd = await crearProveedor(f.serviceRole, f.tenantId, 'Prov USD')
      const cat = await crearCategoria(f.serviceRole, f.tenantId)
      const vendSinCostos = await crearUsuarioConPermisos(
        f,
        { inventario: ['ver', 'crear', 'ver_proveedores'] },
        'vend_nocost',
      )

      await unwrapRpc(
        'set condicion USD 30d',
        admin.rpc('sp_set_condicion_proveedor', {
          p_id_proveedor: provUsd.id_proveedor,
          p_condicion: 'cuenta_corriente',
          p_plazo_dias: 30,
          p_moneda: 'USD',
        }),
      )

      const r = (await unwrapRpc(
        'ingreso sin costos ni moneda',
        vendSinCostos.client.rpc('sp_crear_ingreso_completo', {
          p_id_proveedor: provUsd.id_proveedor,
          p_tipo_ingreso: 'compra',
          p_moneda: null,
          p_lineas: [
            {
              esNuevo: true,
              idProducto: null,
              idCategoria: cat.id_categoria,
              nombre: 'Prenda Sin Costo',
              partes: [{ talle: null, cantidad: 5 }],
            },
          ],
        }),
      )) as { id_ingreso: string }

      const ing = unwrapFixture(
        'ing',
        await admin
          .from('ingreso_mercaderia')
          .select('condicion_pago, moneda, fecha_vencimiento')
          .eq('id_ingreso', r.id_ingreso)
          .single(),
      )
      expect(ing.condicion_pago).toBe('cuenta_corriente')
      expect(ing.moneda).toBe('USD')
      expect(ing.fecha_vencimiento).not.toBeNull()
    })

    it('REQ-CCP-04 Feliz: con cuenta_corriente.editar cambia la condición antes de guardar', async () => {
      const f = await createTenantWithUser('ccp04_feliz_override')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const provUsd = await crearProveedor(f.serviceRole, f.tenantId, 'Prov USD')
      const cat = await crearCategoria(f.serviceRole, f.tenantId)

      await unwrapRpc(
        'set condicion USD 30d',
        admin.rpc('sp_set_condicion_proveedor', {
          p_id_proveedor: provUsd.id_proveedor,
          p_condicion: 'cuenta_corriente',
          p_plazo_dias: 30,
          p_moneda: 'USD',
        }),
      )

      const r = (await unwrapRpc(
        'admin override contado',
        admin.rpc('sp_crear_ingreso_completo', {
          p_id_proveedor: provUsd.id_proveedor,
          p_tipo_ingreso: 'compra',
          p_moneda: 'ARS',
          p_condicion: 'contado',
          p_lineas: [
            {
              esNuevo: true,
              idProducto: null,
              idCategoria: cat.id_categoria,
              nombre: 'Prenda Admin Contado',
              costoUnitario: 1000,
              partes: [{ talle: null, cantidad: 3 }],
            },
          ],
        }),
      )) as { id_ingreso: string }

      const ing = unwrapFixture(
        'ing',
        await admin
          .from('ingreso_mercaderia')
          .select('condicion_pago, moneda, fecha_vencimiento')
          .eq('id_ingreso', r.id_ingreso)
          .single(),
      )
      expect(ing.condicion_pago).toBe('contado')
      expect(ing.moneda).toBe('ARS')
      expect(ing.fecha_vencimiento).toBeNull()
    })

    it('REQ-CCP-04 N1: sin cuenta_corriente.editar rechaza condición o plazo distinto del habitual', async () => {
      const f = await createTenantWithUser('ccp04_n1')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'Prov N1')
      const cat = await crearCategoria(f.serviceRole, f.tenantId)
      const vend = await crearUsuarioConPermisos(
        f,
        { inventario: ['ver', 'crear', 'cargar_costos', 'ver_costos', 'ver_proveedores'] },
        'vend_n1',
      )

      await unwrapRpc(
        'set condicion 30d',
        admin.rpc('sp_set_condicion_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_condicion: 'cuenta_corriente',
          p_plazo_dias: 30,
          p_moneda: 'ARS',
        }),
      )

      const { error: eCond } = await vend.client.rpc('sp_crear_ingreso_completo', {
        p_id_proveedor: prov.id_proveedor,
        p_tipo_ingreso: 'compra',
        p_moneda: 'ARS',
        p_condicion: 'contado',
        p_lineas: [
          {
            esNuevo: true,
            idProducto: null,
            idCategoria: cat.id_categoria,
            nombre: 'Override Cond',
            costoUnitario: 100,
            partes: [{ talle: null, cantidad: 1 }],
          },
        ],
      })
      expect(eCond?.message).toBe('no-permission')

      const { error: eSinPlazo } = await vend.client.rpc('sp_crear_ingreso_completo', {
        p_id_proveedor: prov.id_proveedor,
        p_tipo_ingreso: 'compra',
        p_moneda: 'ARS',
        p_condicion: 'cuenta_corriente',
        p_plazo_dias: null,
        p_lineas: [
          {
            esNuevo: true,
            idProducto: null,
            idCategoria: cat.id_categoria,
            nombre: 'Sin Plazo',
            costoUnitario: 100,
            partes: [{ talle: null, cantidad: 1 }],
          },
        ],
      })
      expect(eSinPlazo?.message).toBe('no-permission')
    })

    it('REQ-CCP-04 N5: costo sin moneda con proveedor habitual USD → moneda-requerida', async () => {
      const f = await createTenantWithUser('ccp04_n5')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const provUsd = await crearProveedor(f.serviceRole, f.tenantId, 'Prov USD')
      const cat = await crearCategoria(f.serviceRole, f.tenantId)

      await unwrapRpc(
        'set condicion USD',
        admin.rpc('sp_set_condicion_proveedor', {
          p_id_proveedor: provUsd.id_proveedor,
          p_condicion: 'cuenta_corriente',
          p_plazo_dias: null,
          p_moneda: 'USD',
        }),
      )

      const { error } = await admin.rpc('sp_crear_ingreso_completo', {
        p_id_proveedor: provUsd.id_proveedor,
        p_tipo_ingreso: 'compra',
        p_moneda: null,
        p_lineas: [
          {
            esNuevo: true,
            idProducto: null,
            idCategoria: cat.id_categoria,
            nombre: 'Prenda Sin Moneda',
            costoUnitario: 100,
            partes: [{ talle: null, cantidad: 2 }],
          },
        ],
      })
      expect(error?.message).toBe('moneda-requerida')
    })

    it('REQ-CCP-04 N2: agregar parte hereda condición/moneda/vencimiento del origen y maneja costo/sin costo/moneda nula', async () => {
      const f = await createTenantWithUser('ccp04_n2')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'Prov Partes')
      const cat = await crearCategoria(f.serviceRole, f.tenantId)

      const parte1 = (await unwrapRpc(
        'parte 1 USD',
        admin.rpc('sp_crear_ingreso_completo', {
          p_id_proveedor: prov.id_proveedor,
          p_tipo_ingreso: 'compra',
          p_numero_remito: 'REM-USD-1',
          p_moneda: 'USD',
          p_condicion: 'cuenta_corriente',
          p_plazo_dias: 15,
          p_cotizacion_aplicada: 1400,
          p_cotizacion_fecha_valor: '2026-03-10',
          p_lineas: [
            {
              esNuevo: true,
              idProducto: null,
              idCategoria: cat.id_categoria,
              nombre: 'Item P1',
              costoUnitario: 14000,
              costoOriginalUsd: 10,
              partes: [{ talle: null, cantidad: 2 }],
            },
          ],
        }),
      )) as { id_ingreso: string }

      // Con costo y p_moneda null en origen USD → moneda-requerida
      const { error: eMonReq } = await admin.rpc('sp_crear_ingreso_completo', {
        p_agregar_a_ingreso: parte1.id_ingreso,
        p_moneda: null,
        p_lineas: [
          {
            esNuevo: true,
            idProducto: null,
            idCategoria: cat.id_categoria,
            nombre: 'Item P2 Sin Moneda',
            costoUnitario: 5000,
            partes: [{ talle: null, cantidad: 1 }],
          },
        ],
      })
      expect(eMonReq?.message).toBe('moneda-requerida')

      // Con costo y moneda distinta → moneda-ingreso-distinta
      const { error: eOtraMon } = await admin.rpc('sp_crear_ingreso_completo', {
        p_agregar_a_ingreso: parte1.id_ingreso,
        p_moneda: 'ARS',
        p_lineas: [
          {
            esNuevo: true,
            idProducto: null,
            idCategoria: cat.id_categoria,
            nombre: 'Item P2 ARS',
            costoUnitario: 5000,
            partes: [{ talle: null, cantidad: 1 }],
          },
        ],
      })
      expect(eOtraMon?.message).toBe('moneda-ingreso-distinta')

      // Sin ningún costo e incluso pasando p_moneda='ARS' → ignora p_moneda y hereda USD del origen
      const parteSinCosto = (await unwrapRpc(
        'parte sin costo',
        admin.rpc('sp_crear_ingreso_completo', {
          p_agregar_a_ingreso: parte1.id_ingreso,
          p_moneda: 'ARS',
          p_condicion: 'contado',
          p_lineas: [
            {
              esNuevo: true,
              idProducto: null,
              idCategoria: cat.id_categoria,
              nombre: 'Item P2 Sin Costo',
              partes: [{ talle: null, cantidad: 2 }],
            },
          ],
        }),
      )) as { id_ingreso: string }

      const ing1 = unwrapFixture(
        'ing1',
        await admin
          .from('ingreso_mercaderia')
          .select('condicion_pago, moneda, fecha_vencimiento')
          .eq('id_ingreso', parte1.id_ingreso)
          .single(),
      )
      const ingSinCosto = unwrapFixture(
        'ingSinCosto',
        await admin
          .from('ingreso_mercaderia')
          .select('condicion_pago, moneda, fecha_vencimiento')
          .eq('id_ingreso', parteSinCosto.id_ingreso)
          .single(),
      )
      expect(ingSinCosto).toEqual(ing1)

      // Origen anterior con moneda nula → hereda condición y guarda la moneda con la que se carga la parte
      const origenViejo = unwrapFixture(
        'origen viejo moneda null',
        await f.serviceRole
          .from('ingreso_mercaderia')
          .insert({
            id_tenant: f.tenantId,
            id_proveedor: prov.id_proveedor,
            tipo_ingreso: 'compra',
            numero_remito: 'REM-VIEJO',
            numero_parte: 1,
            confirmado: true,
            condicion_pago: 'contado',
            moneda: null,
          })
          .select('id_ingreso')
          .single(),
      )
      const parteOrigenViejo = (await unwrapRpc(
        'parte de origen viejo',
        admin.rpc('sp_crear_ingreso_completo', {
          p_agregar_a_ingreso: origenViejo.id_ingreso,
          p_moneda: 'USD',
          p_cotizacion_aplicada: 1400,
          p_cotizacion_fecha_valor: '2026-03-10',
          p_lineas: [
            {
              esNuevo: true,
              idProducto: null,
              idCategoria: cat.id_categoria,
              nombre: 'Item Viejo USD',
              costoUnitario: 14000,
              costoOriginalUsd: 10,
              partes: [{ talle: null, cantidad: 1 }],
            },
          ],
        }),
      )) as { id_ingreso: string }
      const ingParteViejo = unwrapFixture(
        'ingParteViejo',
        await admin
          .from('ingreso_mercaderia')
          .select('condicion_pago, moneda')
          .eq('id_ingreso', parteOrigenViejo.id_ingreso)
          .single(),
      )
      expect(ingParteViejo.condicion_pago).toBe('contado')
      expect(ingParteViejo.moneda).toBe('USD')
    })

    it('REQ-CCP-04 N4: consignación o sin proveedor rechaza cuenta_corriente', async () => {
      const f = await createTenantWithUser('ccp04_n4')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      await habilitarModulo(f.serviceRole, f.tenantId, 'consignaciones')
      const admin = await signInAs(f)
      const provCons = await crearProveedor(f.serviceRole, f.tenantId, 'Prov Cons', 'consignatario')
      const cat = await crearCategoria(f.serviceRole, f.tenantId)

      const { error: eCons } = await admin.rpc('sp_crear_ingreso_completo', {
        p_id_proveedor: provCons.id_proveedor,
        p_tipo_ingreso: 'consignacion',
        p_moneda: 'ARS',
        p_condicion: 'cuenta_corriente',
        p_lineas: [
          {
            esNuevo: true,
            idProducto: null,
            idCategoria: cat.id_categoria,
            nombre: 'Item Cons',
            costoUnitario: 1000,
            partes: [{ talle: null, cantidad: 1 }],
          },
        ],
      })
      expect(eCons?.message).toBe('condicion-pago-invalida')

      const { error: eSinProv } = await admin.rpc('sp_crear_ingreso_completo', {
        p_id_proveedor: null,
        p_tipo_ingreso: 'compra',
        p_moneda: 'ARS',
        p_condicion: 'cuenta_corriente',
        p_lineas: [
          {
            esNuevo: true,
            idProducto: null,
            idCategoria: cat.id_categoria,
            nombre: 'Item Sin Prov',
            costoUnitario: 1000,
            partes: [{ talle: null, cantidad: 1 }],
          },
        ],
      })
      expect(eSinProv?.message).toBe('condicion-pago-invalida')
    })

    it('REQ-CCP-04 N3: con paquete apagado entra contado aunque proveedor/origen sea cuenta_corriente y parte en otra moneda no falla', async () => {
      const f = await createTenantWithUser('ccp04_n3')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'Prov CC')
      const cat = await crearCategoria(f.serviceRole, f.tenantId)

      await unwrapRpc(
        'set condicion CC',
        admin.rpc('sp_set_condicion_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_condicion: 'cuenta_corriente',
          p_plazo_dias: 30,
          p_moneda: 'USD',
        }),
      )

      const origenCc = (await unwrapRpc(
        'origen CC',
        admin.rpc('sp_crear_ingreso_completo', {
          p_id_proveedor: prov.id_proveedor,
          p_tipo_ingreso: 'compra',
          p_numero_remito: 'REM-CC-OFF',
          p_moneda: 'USD',
          p_cotizacion_aplicada: 1400,
          p_cotizacion_fecha_valor: '2026-03-10',
          p_lineas: [
            {
              esNuevo: true,
              idProducto: null,
              idCategoria: cat.id_categoria,
              nombre: 'Prenda CC',
              costoUnitario: 14000,
              costoOriginalUsd: 10,
              partes: [{ talle: null, cantidad: 1 }],
            },
          ],
        }),
      )) as { id_ingreso: string }

      // Saldar para poder apagar el paquete
      const cargo = unwrapFixture(
        'cargo',
        await admin
          .from('cargo_proveedor')
          .select('id_cargo')
          .eq('id_ingreso', origenCc.id_ingreso)
          .single(),
      )
      await unwrapRpc(
        'saldar',
        admin.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_fecha: '2026-03-11',
          p_moneda_deuda: 'USD',
          p_moneda_entrega: 'USD',
          p_monto_entrega: 10,
          p_cotizacion: 1400,
          p_medio_pago: 'efectivo',
          p_id_cargo: cargo.id_cargo,
        }),
      )
      await togglePaquete(f.serviceRole, f.tenantId, 'cuentaCorriente', false)

      // Pedir cuenta_corriente explícita → module-disabled
      const { error: eModOff } = await admin.rpc('sp_crear_ingreso_completo', {
        p_id_proveedor: prov.id_proveedor,
        p_tipo_ingreso: 'compra',
        p_moneda: 'ARS',
        p_condicion: 'cuenta_corriente',
        p_lineas: [
          {
            esNuevo: true,
            idProducto: null,
            idCategoria: cat.id_categoria,
            nombre: 'Item Mod Off',
            costoUnitario: 1000,
            partes: [{ talle: null, cantidad: 1 }],
          },
        ],
      })
      expect(eModOff?.message).toBe('module-disabled')

      // Nuevo ingreso a proveedor CC con paquete apagado → entra contado
      const nuevoOff = (await unwrapRpc(
        'nuevo con paquete apagado',
        admin.rpc('sp_crear_ingreso_completo', {
          p_id_proveedor: prov.id_proveedor,
          p_tipo_ingreso: 'compra',
          p_moneda: 'ARS',
          p_lineas: [
            {
              esNuevo: true,
              idProducto: null,
              idCategoria: cat.id_categoria,
              nombre: 'Item Contado Off',
              costoUnitario: 1000,
              partes: [{ talle: null, cantidad: 1 }],
            },
          ],
        }),
      )) as { id_ingreso: string }
      const ingNuevoOff = unwrapFixture(
        'ingNuevoOff',
        await admin
          .from('ingreso_mercaderia')
          .select('condicion_pago')
          .eq('id_ingreso', nuevoOff.id_ingreso)
          .single(),
      )
      expect(ingNuevoOff.condicion_pago).toBe('contado')

      // Parte cuyo origen estaba en cuenta_corriente USD, en ARS con paquete apagado → entra contado y no rechaza
      const parteOff = (await unwrapRpc(
        'parte en ARS con paquete apagado',
        admin.rpc('sp_crear_ingreso_completo', {
          p_agregar_a_ingreso: origenCc.id_ingreso,
          p_moneda: 'ARS',
          p_lineas: [
            {
              esNuevo: true,
              idProducto: null,
              idCategoria: cat.id_categoria,
              nombre: 'Parte Off ARS',
              costoUnitario: 5000,
              partes: [{ talle: null, cantidad: 1 }],
            },
          ],
        }),
      )) as { id_ingreso: string }
      const ingParteOff = unwrapFixture(
        'ingParteOff',
        await admin
          .from('ingreso_mercaderia')
          .select('condicion_pago')
          .eq('id_ingreso', parteOff.id_ingreso)
          .single(),
      )
      expect(ingParteOff.condicion_pago).toBe('contado')
    })

    it('REQ-CCP-04 por sp_crear_producto_completo y sp_crear_ingreso_con_stock (paquete encendido): habitual, USD, N1, N4 y N5', async () => {
      const f = await createTenantWithUser('ccp04_prod_stock')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      await habilitarModulo(f.serviceRole, f.tenantId, 'consignaciones')
      const admin = await signInAs(f)
      const provUsd = await crearProveedor(f.serviceRole, f.tenantId, 'Prov Prod USD')
      const provCons = await crearProveedor(f.serviceRole, f.tenantId, 'Prov Prod Cons', 'consignatario')
      const cat = await crearCategoria(f.serviceRole, f.tenantId)
      const prod = await crearProducto(f.serviceRole, f.tenantId, cat.id_categoria, 'Prod Stock')
      const vendSinEditar = await crearUsuarioConPermisos(
        f,
        { inventario: ['ver', 'crear', 'cargar_costos', 'ver_costos', 'ver_proveedores'] },
        'vend_prod',
      )

      await unwrapRpc(
        'set condicion USD',
        admin.rpc('sp_set_condicion_proveedor', {
          p_id_proveedor: provUsd.id_proveedor,
          p_condicion: 'cuenta_corriente',
          p_plazo_dias: 20,
          p_moneda: 'USD',
        }),
      )

      // N5 en sp_crear_producto_completo: costo sin moneda a proveedor habitual USD → moneda-requerida
      const { error: eN5 } = await admin.rpc('sp_crear_producto_completo', {
        p_id_categoria: cat.id_categoria,
        p_nombre: 'Prod N5',
        p_costo_inicial: 100,
        p_moneda: null,
        p_id_proveedor: provUsd.id_proveedor,
        p_stock: [{ talle: null, cantidad: 2 }],
      })
      expect(eN5?.message).toBe('moneda-requerida')

      // N1 en sp_crear_producto_completo: override sin cuenta_corriente.editar → no-permission
      const { error: eN1 } = await vendSinEditar.client.rpc('sp_crear_producto_completo', {
        p_id_categoria: cat.id_categoria,
        p_nombre: 'Prod N1',
        p_costo_inicial: 1000,
        p_moneda: 'ARS',
        p_id_proveedor: provUsd.id_proveedor,
        p_stock: [{ talle: null, cantidad: 2 }],
        p_condicion: 'contado',
      })
      expect(eN1?.message).toBe('no-permission')

      // N4 en sp_crear_ingreso_con_stock: consignación con cuenta_corriente → condicion-pago-invalida
      const { error: eN4 } = await admin.rpc('sp_crear_ingreso_con_stock', {
        p_id_proveedor: provCons.id_proveedor,
        p_id_producto: prod.id_producto,
        p_tipo_ingreso: 'consignacion',
        p_items: [{ talle: null, cantidad: 2 }],
        p_costo_unitario: 1000,
        p_moneda: 'ARS',
        p_condicion: 'cuenta_corriente',
      })
      expect(eN4?.message).toBe('condicion-pago-invalida')

      // Habitual + moneda USD por sp_crear_producto_completo → crea cargo en USD
      const prodOk = (await unwrapRpc(
        'sp_crear_producto_completo USD CC',
        vendSinEditar.client.rpc('sp_crear_producto_completo', {
          p_id_categoria: cat.id_categoria,
          p_nombre: 'Prod CC USD',
          p_costo_inicial: 28000,
          p_moneda: 'USD',
          p_costo_original_usd: 20,
          p_cotizacion_aplicada: 1400,
          p_cotizacion_fecha_valor: '2026-03-10',
          p_id_proveedor: provUsd.id_proveedor,
          p_stock: [{ talle: null, cantidad: 4 }],
        }),
      )) as { id_producto: string; items_creados: number }
      expect(prodOk.items_creados).toBe(4)

      const { data: cargos } = await admin
        .from('cargo_proveedor')
        .select('moneda, total')
        .eq('id_proveedor', provUsd.id_proveedor)
      expect(cargos?.length).toBe(1)
      expect(cargos![0].moneda).toBe('USD')
      expect(Number(cargos![0].total)).toBe(80)
    })
  })

  describe('REQ-CCP-05 — La deuda nace al confirmar', () => {
    it('REQ-CCP-05 Feliz + N4: confirmar en USD crea cargo en USD y resellar es idempotente', async () => {
      const f = await createTenantWithUser('ccp05_feliz_n4')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'Prov 05')
      const cat = await crearCategoria(f.serviceRole, f.tenantId)

      const ingUsd = (await unwrapRpc(
        'ingreso USD',
        admin.rpc('sp_crear_ingreso_completo', {
          p_id_proveedor: prov.id_proveedor,
          p_tipo_ingreso: 'compra',
          p_moneda: 'USD',
          p_condicion: 'cuenta_corriente',
          p_cotizacion_aplicada: 1400,
          p_cotizacion_fecha_valor: '2026-03-10',
          p_lineas: [
            {
              esNuevo: true,
              idProducto: null,
              idCategoria: cat.id_categoria,
              nombre: 'Prenda USD',
              costoUnitario: 28000,
              costoOriginalUsd: 20,
              partes: [{ talle: null, cantidad: 10 }],
            },
          ],
        }),
      )) as { id_ingreso: string }

      await unwrapRpc(
        'resellar',
        admin.rpc('fn_sellar_cargo_ingreso', { p_id_ingreso: ingUsd.id_ingreso }),
      )

      const cargos = unwrapFixture(
        'cargos',
        await admin
          .from('cargo_proveedor')
          .select('moneda, total')
          .eq('id_ingreso', ingUsd.id_ingreso),
      )
      expect(cargos.length).toBe(1)
      expect(cargos[0].moneda).toBe('USD')
      expect(Number(cargos[0].total)).toBe(200)
    })

    it('REQ-CCP-05 N1: si falta costo en una sola línea (aunque otra tenga) no crea cargo', async () => {
      const f = await createTenantWithUser('ccp05_n1_parcial')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'Prov N1')
      const cat = await crearCategoria(f.serviceRole, f.tenantId)

      const ing = (await unwrapRpc(
        'ingreso con una línea sin costo',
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
              nombre: 'Línea Con Costo',
              costoUnitario: 1000,
              partes: [{ talle: null, cantidad: 2 }],
            },
            {
              esNuevo: true,
              idProducto: null,
              idCategoria: cat.id_categoria,
              nombre: 'Línea Sin Costo',
              partes: [{ talle: null, cantidad: 3 }],
            },
          ],
        }),
      )) as { id_ingreso: string }

      const { data: cargo } = await admin
        .from('cargo_proveedor')
        .select('id_cargo')
        .eq('id_ingreso', ing.id_ingreso)
        .maybeSingle()
      expect(cargo).toBeNull()
    })

    it('REQ-CCP-05 N1: un costo heredado del catálogo no crea cargo', async () => {
      const f = await createTenantWithUser('ccp05_n1_catalogo')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'Prov Catalogo')
      const cat = await crearCategoria(f.serviceRole, f.tenantId)
      const prod = await crearProducto(f.serviceRole, f.tenantId, cat.id_categoria, 'Producto Con Catalogo')

      // El producto ya tiene costo en el catálogo (costo_producto) por una compra previa de contado
      await unwrapRpc(
        'compra previa contado para poblar costo catalogo',
        admin.rpc('sp_crear_ingreso_completo', {
          p_id_proveedor: prov.id_proveedor,
          p_tipo_ingreso: 'compra',
          p_moneda: 'ARS',
          p_condicion: 'contado',
          p_lineas: [
            {
              esNuevo: false,
              idProducto: prod.id_producto,
              idCategoria: cat.id_categoria,
              nombre: 'Producto Con Catalogo',
              costoUnitario: 5000,
              partes: [{ talle: null, cantidad: 1 }],
            },
          ],
        }),
      )

      const ing = (await unwrapRpc(
        'ingreso producto existente sin costo en remito',
        admin.rpc('sp_crear_ingreso_completo', {
          p_id_proveedor: prov.id_proveedor,
          p_tipo_ingreso: 'compra',
          p_moneda: 'ARS',
          p_condicion: 'cuenta_corriente',
          p_lineas: [
            {
              esNuevo: false,
              idProducto: prod.id_producto,
              idCategoria: cat.id_categoria,
              nombre: 'Producto Con Catalogo',
              partes: [{ talle: null, cantidad: 4 }],
            },
          ],
        }),
      )) as { id_ingreso: string }

      const { data: cargo } = await admin
        .from('cargo_proveedor')
        .select('id_cargo')
        .eq('id_ingreso', ing.id_ingreso)
        .maybeSingle()
      expect(cargo).toBeNull()
    })

    it('REQ-CCP-05 N2: corregir costo con pago previo recalcula cargo y deja saldo a favor', async () => {
      const f = await createTenantWithUser('ccp05_n2_saldo_favor')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'Prov N2')
      const cat = await crearCategoria(f.serviceRole, f.tenantId)

      const ing = (await unwrapRpc(
        'ingreso USD 200',
        admin.rpc('sp_crear_ingreso_completo', {
          p_id_proveedor: prov.id_proveedor,
          p_tipo_ingreso: 'compra',
          p_moneda: 'USD',
          p_condicion: 'cuenta_corriente',
          p_cotizacion_aplicada: 1400,
          p_cotizacion_fecha_valor: '2026-03-10',
          p_lineas: [
            {
              esNuevo: true,
              idProducto: null,
              idCategoria: cat.id_categoria,
              nombre: 'Prenda 200',
              costoUnitario: 28000,
              costoOriginalUsd: 20,
              partes: [{ talle: null, cantidad: 10 }],
            },
          ],
        }),
      )) as { id_ingreso: string }

      await unwrapRpc(
        'pago 180 USD',
        admin.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_fecha: '2026-03-15',
          p_moneda_deuda: 'USD',
          p_moneda_entrega: 'USD',
          p_monto_entrega: 180,
          p_cotizacion: 1500,
          p_medio_pago: 'efectivo',
        }),
      )

      const det = unwrapFixture(
        'det',
        await admin
          .from('ingreso_mercaderia_detalle')
          .select('id_producto')
          .eq('id_ingreso', ing.id_ingreso)
          .single(),
      )
      await unwrapRpc(
        'corregir a 15 USD',
        admin.rpc('sp_corregir_costo_ingreso_producto', {
          p_id_ingreso: ing.id_ingreso,
          p_id_producto: det.id_producto,
          p_costo: 15,
          p_motivo: 'descuento',
        }),
      )

      const provs = (await unwrapRpc(
        'rf_cta_cte_proveedores',
        admin.rpc('rf_cta_cte_proveedores'),
      )) as Array<{ saldo: number }>
      expect(Number(provs[0].saldo)).toBe(-30)
    })

    it('REQ-CCP-05 N3 y N5: contado/consignación y borrador sin confirmar no tienen cargo', async () => {
      const f = await createTenantWithUser('ccp05_n3_n5')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      await habilitarModulo(f.serviceRole, f.tenantId, 'consignaciones')
      const admin = await signInAs(f)
      const provCont = await crearProveedor(f.serviceRole, f.tenantId, 'Prov Cont')
      const provCons = await crearProveedor(f.serviceRole, f.tenantId, 'Prov Cons', 'consignatario')
      const cat = await crearCategoria(f.serviceRole, f.tenantId)

      const ingCont = (await unwrapRpc(
        'contado',
        admin.rpc('sp_crear_ingreso_completo', {
          p_id_proveedor: provCont.id_proveedor,
          p_tipo_ingreso: 'compra',
          p_moneda: 'ARS',
          p_condicion: 'contado',
          p_lineas: [
            {
              esNuevo: true,
              idProducto: null,
              idCategoria: cat.id_categoria,
              nombre: 'Contado',
              costoUnitario: 1000,
              partes: [{ talle: null, cantidad: 2 }],
            },
          ],
        }),
      )) as { id_ingreso: string }

      const ingCons = (await unwrapRpc(
        'consignacion',
        admin.rpc('sp_crear_ingreso_completo', {
          p_id_proveedor: provCons.id_proveedor,
          p_tipo_ingreso: 'consignacion',
          p_moneda: 'ARS',
          p_lineas: [
            {
              esNuevo: true,
              idProducto: null,
              idCategoria: cat.id_categoria,
              nombre: 'Consignación',
              costoUnitario: 1000,
              partes: [{ talle: null, cantidad: 2 }],
            },
          ],
        }),
      )) as { id_ingreso: string }

      const borrador = unwrapFixture(
        'borrador CC',
        await admin
          .from('ingreso_mercaderia')
          .insert({
            id_tenant: f.tenantId,
            id_proveedor: provCont.id_proveedor,
            tipo_ingreso: 'compra',
            confirmado: false,
            condicion_pago: 'cuenta_corriente',
            moneda: 'ARS',
          })
          .select('id_ingreso')
          .single(),
      )
      await unwrapRpc(
        'sellar borrador',
        admin.rpc('fn_sellar_cargo_ingreso', { p_id_ingreso: borrador.id_ingreso }),
      )

      const { count } = await admin
        .from('cargo_proveedor')
        .select('id_cargo', { count: 'exact', head: true })
        .in('id_ingreso', [ingCont.id_ingreso, ingCons.id_ingreso, borrador.id_ingreso])
      expect(count).toBe(0)
    })
  })

  describe('REQ-CCP-06 — Completar costos en la moneda del ingreso', () => {
    it('REQ-CCP-06 Feliz + N1 + N2 + N3 + N4 + líneas mezcladas + payload viejo', async () => {
      const f = await createTenantWithUser('ccp06')
      const fOtro = await createTenantWithUser('ccp06_otro')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const adminOtro = await signInAs(fOtro)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'Prov 06')
      const cat = await crearCategoria(f.serviceRole, f.tenantId)
      const sinCargar = await crearUsuarioConPermisos(
        f,
        { inventario: ['ver', 'crear', 'ver_costos'] },
        'sin_cargar',
      )

      const ingUsd = (await unwrapRpc(
        'ingreso USD 2 líneas sin costo',
        admin.rpc('sp_crear_ingreso_completo', {
          p_id_proveedor: prov.id_proveedor,
          p_tipo_ingreso: 'compra',
          p_moneda: 'USD',
          p_condicion: 'cuenta_corriente',
          p_lineas: [
            {
              esNuevo: true,
              idProducto: null,
              idCategoria: cat.id_categoria,
              nombre: 'Prenda 1',
              partes: [{ talle: null, cantidad: 3 }],
            },
            {
              esNuevo: true,
              idProducto: null,
              idCategoria: cat.id_categoria,
              nombre: 'Prenda 2',
              partes: [{ talle: null, cantidad: 2 }],
            },
          ],
        }),
      )) as { id_ingreso: string }

      const dets = unwrapFixture(
        'dets',
        await admin
          .from('ingreso_mercaderia_detalle')
          .select('id_detalle')
          .eq('id_ingreso', ingUsd.id_ingreso),
      )

      // N1: sin cargar_costos → no-permission
      const { error: eN1 } = await sinCargar.client.rpc('sp_completar_costo_ingreso', {
        p_id_ingreso: ingUsd.id_ingreso,
        p_lineas: [{ id_detalle: dets[0].id_detalle, costo_original_usd: 20 }],
        p_moneda: 'USD',
        p_cotizacion_aplicada: 1400,
      })
      expect(eN1?.message).toBe('no-permission')

      // N2: ingreso de otro tenant → ingreso-not-found
      const { error: eN2 } = await adminOtro.rpc('sp_completar_costo_ingreso', {
        p_id_ingreso: ingUsd.id_ingreso,
        p_lineas: [{ id_detalle: dets[0].id_detalle, costo_unitario: 20 }],
        p_moneda: 'USD',
        p_cotizacion_aplicada: 1400,
      })
      expect(eN2?.message).toBe('ingreso-not-found')

      // N4: p_moneda null con una línea con costo_original_usd y otra sin costo_original_usd → moneda-ingreso-distinta
      const { error: eMezcla } = await admin.rpc('sp_completar_costo_ingreso', {
        p_id_ingreso: ingUsd.id_ingreso,
        p_lineas: [
          { id_detalle: dets[0].id_detalle, costo_original_usd: 20 },
          { id_detalle: dets[1].id_detalle, costo_unitario: 28000 },
        ],
        p_moneda: null,
        p_cotizacion_aplicada: 1400,
      })
      expect(eMezcla?.message).toBe('moneda-ingreso-distinta')

      // N3: sin cotización → sin-cotizacion-dolar
      const { error: eN3 } = await admin.rpc('sp_completar_costo_ingreso', {
        p_id_ingreso: ingUsd.id_ingreso,
        p_lineas: [{ id_detalle: dets[0].id_detalle, costo_unitario: 20 }],
        p_moneda: 'USD',
        p_cotizacion_aplicada: null,
      })
      expect(eN3?.message).toBe('sin-cotizacion-dolar')

      // Feliz: completar ambas líneas en USD → guarda USD, cotización y pesos, y sella cargo en USD
      await unwrapRpc(
        'completar USD',
        admin.rpc('sp_completar_costo_ingreso', {
          p_id_ingreso: ingUsd.id_ingreso,
          p_lineas: [
            { id_detalle: dets[0].id_detalle, costo_unitario: 20 },
            { id_detalle: dets[1].id_detalle, costo_unitario: 10 },
          ],
          p_moneda: 'USD',
          p_cotizacion_aplicada: 1400,
          p_cotizacion_fecha_valor: '2026-03-10',
        }),
      )

      const cargo = unwrapFixture(
        'cargo USD',
        await admin
          .from('cargo_proveedor')
          .select('moneda, total')
          .eq('id_ingreso', ingUsd.id_ingreso)
          .single(),
      )
      expect(cargo.moneda).toBe('USD')
      expect(Number(cargo.total)).toBe(80)

      // Payload viejo en pesos sobre ingreso ARS sigue funcionando
      const ingArs = (await unwrapRpc(
        'ingreso ARS sin costo',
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
              nombre: 'Prenda ARS',
              partes: [{ talle: null, cantidad: 4 }],
            },
          ],
        }),
      )) as { id_ingreso: string }
      const detArs = unwrapFixture(
        'detArs',
        await admin
          .from('ingreso_mercaderia_detalle')
          .select('id_detalle')
          .eq('id_ingreso', ingArs.id_ingreso)
          .single(),
      )
      await unwrapRpc(
        'completar ARS viejo',
        admin.rpc('sp_completar_costo_ingreso', {
          p_id_ingreso: ingArs.id_ingreso,
          p_lineas: [{ id_detalle: detArs.id_detalle, costo_unitario: 1500 }],
        }),
      )
      const cargoArs = unwrapFixture(
        'cargoArs',
        await admin
          .from('cargo_proveedor')
          .select('moneda, total')
          .eq('id_ingreso', ingArs.id_ingreso)
          .single(),
      )
      expect(cargoArs.moneda).toBe('ARS')
      expect(Number(cargoArs.total)).toBe(6000)
    })
  })

  describe('REQ-CCP-11 y DR-CCP-18 — Eliminar ingreso y concurrencia', () => {
    it('REQ-CCP-11 N1/N2/N3/N4/N6: bloqueo determinístico sin permisos CC, otro tenant, contado, pago anulado, borrador e ingreso sin valorizar con saldo a favor', async () => {
      const f = await createTenantWithUser('ccp11_casos')
      const fOtro = await createTenantWithUser('ccp11_otro')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const adminOtro = await signInAs(fOtro)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'Prov 11')
      const cat = await crearCategoria(f.serviceRole, f.tenantId)
      const elimSinCta = await crearUsuarioConPermisos(
        f,
        { inventario: ['ver', 'crear', 'eliminar'] },
        'elim_sincta',
      )

      // Ingreso con cargo y pago vigente → quien no tiene permisos de CC recibe cargo-con-pagos (N1)
      const ingPagado = (await unwrapRpc(
        'ingPagado',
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
              nombre: 'Prenda Pagada',
              costoUnitario: 1000,
              partes: [{ talle: null, cantidad: 5 }],
            },
          ],
        }),
      )) as { id_ingreso: string }
      const cargo = unwrapFixture(
        'cargo',
        await admin
          .from('cargo_proveedor')
          .select('id_cargo')
          .eq('id_ingreso', ingPagado.id_ingreso)
          .single(),
      )
      const pagoId = (await unwrapRpc(
        'pago dirigido',
        admin.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_fecha: '2026-03-12',
          p_moneda_deuda: 'ARS',
          p_moneda_entrega: 'ARS',
          p_monto_entrega: 1000,
          p_medio_pago: 'efectivo',
          p_id_cargo: cargo.id_cargo,
        }),
      )) as string

      const { error: eN1 } = await elimSinCta.client.rpc('sp_cancelar_ingreso', {
        p_id_ingreso: ingPagado.id_ingreso,
        p_motivo: 'intento',
      })
      expect(eN1?.message).toBe('cargo-con-pagos')

      // N2: otro tenant → ingreso-not-found
      const { error: eN2 } = await adminOtro.rpc('sp_cancelar_ingreso', {
        p_id_ingreso: ingPagado.id_ingreso,
        p_motivo: 'otro',
      })
      expect(eN2?.message).toBe('ingreso-not-found')

      // N4: con pago anulado → se puede eliminar (y el proveedor queda con saldo 0, luego dejamos saldo a favor para N6)
      await unwrapRpc(
        'anular pago',
        admin.rpc('sp_anular_pago_proveedor', {
          p_id_pago: pagoId,
          p_motivo: 'error',
        }),
      )
      await unwrapRpc(
        'cancelar tras anular pago',
        elimSinCta.client.rpc('sp_cancelar_ingreso', {
          p_id_ingreso: ingPagado.id_ingreso,
          p_motivo: 'ok',
        }),
      )

      // N6: proveedor con saldo a favor, borrador e ingreso sin valorizar se eliminan igual
      await unwrapRpc(
        'pago a favor',
        admin.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_fecha: '2026-03-13',
          p_moneda_deuda: 'ARS',
          p_moneda_entrega: 'ARS',
          p_monto_entrega: 500,
          p_medio_pago: 'efectivo',
        }),
      )
      const ingSinValor = (await unwrapRpc(
        'ingSinValor',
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
              nombre: 'Prenda Sin Costo',
              partes: [{ talle: null, cantidad: 2 }],
            },
          ],
        }),
      )) as { id_ingreso: string }
      await unwrapRpc(
        'eliminar sin valorizar con saldo a favor',
        elimSinCta.client.rpc('sp_cancelar_ingreso', {
          p_id_ingreso: ingSinValor.id_ingreso,
          p_motivo: 'ok',
        }),
      )

      const borrador = unwrapFixture(
        'borrador',
        await admin
          .from('ingreso_mercaderia')
          .insert({
            id_tenant: f.tenantId,
            id_proveedor: prov.id_proveedor,
            tipo_ingreso: 'compra',
            confirmado: false,
            condicion_pago: 'cuenta_corriente',
            moneda: 'ARS',
          })
          .select('id_ingreso')
          .single(),
      )
      await unwrapRpc(
        'eliminar borrador con saldo a favor',
        elimSinCta.client.rpc('sp_cancelar_ingreso', {
          p_id_ingreso: borrador.id_ingreso,
          p_motivo: 'ok',
        }),
      )

      // N3: ingreso de contado se elimina normalmente
      const ingContado = (await unwrapRpc(
        'ingContado',
        admin.rpc('sp_crear_ingreso_completo', {
          p_id_proveedor: prov.id_proveedor,
          p_tipo_ingreso: 'compra',
          p_moneda: 'ARS',
          p_condicion: 'contado',
          p_lineas: [
            {
              esNuevo: true,
              idProducto: null,
              idCategoria: cat.id_categoria,
              nombre: 'Contado',
              costoUnitario: 300,
              partes: [{ talle: null, cantidad: 1 }],
            },
          ],
        }),
      )) as { id_ingreso: string }
      await unwrapRpc(
        'eliminar contado',
        elimSinCta.client.rpc('sp_cancelar_ingreso', {
          p_id_ingreso: ingContado.id_ingreso,
          p_motivo: 'ok',
        }),
      )
    })

    it('DR-CCP-18 y REQ-CCP-11 N4: paralelo corregir costo + cambiar condición (sin deadlock) y anular vs pagar', async () => {
      const f = await createTenantWithUser('ccp11_par')
      await habilitarModulo(f.serviceRole, f.tenantId, 'cuenta_corriente')
      const admin = await signInAs(f)
      const prov = await crearProveedor(f.serviceRole, f.tenantId, 'Prov Par')
      const cat = await crearCategoria(f.serviceRole, f.tenantId)
      const elimSinCta = await crearUsuarioConPermisos(
        f,
        { inventario: ['ver', 'crear', 'eliminar'] },
        'elim_par',
      )

      const ingA = (await unwrapRpc(
        'ingA',
        admin.rpc('sp_crear_ingreso_completo', {
          p_id_proveedor: prov.id_proveedor,
          p_tipo_ingreso: 'compra',
          p_moneda: 'ARS',
          p_condicion: 'contado',
          p_lineas: [
            {
              esNuevo: true,
              idProducto: null,
              idCategoria: cat.id_categoria,
              nombre: 'Item Paralelo A',
              costoUnitario: 1000,
              partes: [{ talle: null, cantidad: 5 }],
            },
          ],
        }),
      )) as { id_ingreso: string }
      const detA = unwrapFixture(
        'detA',
        await admin
          .from('ingreso_mercaderia_detalle')
          .select('id_producto')
          .eq('id_ingreso', ingA.id_ingreso)
          .single(),
      )

      const [resCorr, resCambio] = await Promise.all([
        admin.rpc('sp_corregir_costo_ingreso_producto', {
          p_id_ingreso: ingA.id_ingreso,
          p_id_producto: detA.id_producto,
          p_costo: 1200,
          p_motivo: 'paralelo',
        }),
        admin.rpc('sp_cambiar_condicion_ingreso', {
          p_id_ingreso: ingA.id_ingreso,
          p_condicion: 'cuenta_corriente',
          p_plazo_dias: 30,
        }),
      ])
      expect(resCorr.error).toBeNull()
      expect(resCambio.error).toBeNull()

      const cargoA = unwrapFixture(
        'cargoA',
        await admin
          .from('cargo_proveedor')
          .select('id_cargo, total')
          .eq('id_ingreso', ingA.id_ingreso)
          .single(),
      )
      expect(Number(cargoA.total)).toBe(6000)

      const [resCanc, resPago] = await Promise.all([
        elimSinCta.client.rpc('sp_cancelar_ingreso', {
          p_id_ingreso: ingA.id_ingreso,
          p_motivo: 'paralelo',
        }),
        admin.rpc('sp_registrar_pago_proveedor', {
          p_id_proveedor: prov.id_proveedor,
          p_fecha: '2026-03-15',
          p_moneda_deuda: 'ARS',
          p_moneda_entrega: 'ARS',
          p_monto_entrega: 1000,
          p_medio_pago: 'efectivo',
          p_id_cargo: cargoA.id_cargo,
        }),
      ])

      const { data: cargoPost } = await admin
        .from('cargo_proveedor')
        .select('id_cargo')
        .eq('id_ingreso', ingA.id_ingreso)
        .maybeSingle()
      const { data: pagosPost } = await admin
        .from('pago_proveedor')
        .select('id_pago')
        .eq('id_proveedor', prov.id_proveedor)

      if (resPago.error == null) {
        expect(resCanc.error?.message).toBe('cargo-con-pagos')
        expect(cargoPost).not.toBeNull()
        expect(pagosPost?.length).toBe(1)
      } else {
        expect(resCanc.error).toBeNull()
        expect(cargoPost).toBeNull()
        expect(pagosPost?.length).toBe(0)
      }
    })
  })
})
