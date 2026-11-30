import { describe, expect, it } from 'vitest'
import {
  compactarPermisos,
  createPermisosSchema,
  createRolSchema,
  deleteRolSchema,
  primerReason,
  updateRolSchema,
  updateTenantLogoSchema,
  cambiarPasswordSchema,
} from './administracion'
import { CATALOGO_PERMISOS } from '@/lib/types/administracion'
import { LOGO_MAX_BYTES } from '@/lib/tenant/logo'
import { MODULOS_NUCLEO } from '@/lib/modulos/catalogo'

const UUID = '3f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
const MODULOS_TODOS = Object.keys(CATALOGO_PERMISOS)

describe('createPermisosSchema', () => {
  const permisosSchema = createPermisosSchema(MODULOS_TODOS)
  it('acepta un subconjunto de módulos', () => {
    const r = permisosSchema.safeParse({ inventario: ['ver', 'crear'], revendedoras: ['ver', 'crear'] })
    expect(r.success).toBe(true)
  })

  it('acepta un rol sin ningún permiso', () => {
    // Crear el rol primero y repartirle permisos después es un flujo válido.
    expect(permisosSchema.safeParse({}).success).toBe(true)
  })

  it('rechaza un módulo que no existe en el catálogo', () => {
    const r = permisosSchema.safeParse({ inventario: ['ver'], contabilidad: ['ver'] })
    expect(r.success).toBe(false)
  })

  it('rechaza una acción que ese módulo no tiene', () => {
    // `reportes` no declara `eliminar`: un `record` con un único esquema de
    // valor dejaría pasar esto.
    expect(permisosSchema.safeParse({ reportes: ['eliminar'] }).success).toBe(false)
    expect(permisosSchema.safeParse({ inventario: ['ver', 'eliminar'] }).success).toBe(true)
  })

  it('rechaza una acción sin ver del mismo módulo (el layout no deja entrar)', () => {
    const r = permisosSchema.safeParse({ gastos: ['crear'] })
    expect(r.success).toBe(false)
    expect(r.error?.issues[0]?.message).toBe('accion-requiere-ver')
    expect(permisosSchema.safeParse({ ventas: ['ver_historial'] }).success).toBe(false)
    expect(permisosSchema.safeParse({ ayuda: ['consultar'] }).success).toBe(true)
    expect(permisosSchema.safeParse({ revendedoras: ['ver_propio', 'vender'] }).success).toBe(true)
  })

  it('rechaza acciones inventadas', () => {
    expect(permisosSchema.safeParse({ inventario: ['borrar-todo'] }).success).toBe(false)
  })

  it('rechaza acciones duplicadas', () => {
    expect(permisosSchema.safeParse({ inventario: ['ver', 'ver'] }).success).toBe(false)
  })

  it('rechaza valores que no son arrays de strings', () => {
    expect(permisosSchema.safeParse({ inventario: 'ver' }).success).toBe(false)
    expect(permisosSchema.safeParse({ inventario: [1] }).success).toBe(false)
    expect(permisosSchema.safeParse({ inventario: null }).success).toBe(false)
  })

  it('rechaza permisos que no son un objeto', () => {
    expect(permisosSchema.safeParse(null).success).toBe(false)
    expect(permisosSchema.safeParse([]).success).toBe(false)
    expect(permisosSchema.safeParse('inventario').success).toBe(false)
  })

  it('descarta __proto__ de la salida sin contaminar el prototipo', () => {
    // zod NO lo reporta como clave desconocida (carve-out propio), pero sí lo
    // deja afuera del resultado: lo que importa es que no llegue al SP.
    const evil = JSON.parse('{"__proto__":{"admin":true},"inventario":["ver"]}')
    expect(Object.keys(evil)).toContain('__proto__')
    const r = permisosSchema.safeParse(evil)
    expect(r.success).toBe(true)
    if (r.success) {
      expect(Object.prototype.hasOwnProperty.call(r.data, '__proto__')).toBe(false)
      expect(compactarPermisos(r.data)).toEqual({ inventario: ['ver'] })
    }
    expect(({} as Record<string, unknown>).admin).toBeUndefined()
  })
})

describe('createRolSchema', () => {
  it('recorta el nombre y mide el mínimo sobre lo recortado', () => {
    const r = createRolSchema(MODULOS_TODOS).safeParse({ nombre: '  Vendedora  ', permisos: {} })
    expect(r.success && r.data.nombre).toBe('Vendedora')
    expect(createRolSchema(MODULOS_TODOS).safeParse({ nombre: '  a  ', permisos: {} }).success).toBe(false)
  })

  it('rechaza un nombre demasiado largo', () => {
    const r = createRolSchema(MODULOS_TODOS).safeParse({ nombre: 'x'.repeat(61), permisos: {} })
    expect(r.success).toBe(false)
  })

  it('rechaza un nombre que no es string', () => {
    expect(createRolSchema(MODULOS_TODOS).safeParse({ nombre: 42, permisos: {} }).success).toBe(false)
  })

  it('rechaza campos de más en el payload', () => {
    const r = createRolSchema(MODULOS_TODOS).safeParse({
      nombre: 'Vendedora',
      permisos: {},
      id_tenant: 'otro-tenant',
    })
    expect(r.success).toBe(false)
  })

  it('exige permisos', () => {
    expect(createRolSchema(MODULOS_TODOS).safeParse({ nombre: 'Vendedora' }).success).toBe(false)
  })
})

describe('updateRolSchema / deleteRolSchema', () => {
  it('exigen un uuid', () => {
    expect(deleteRolSchema.safeParse({ idRol: UUID }).success).toBe(true)
    expect(deleteRolSchema.safeParse({ idRol: 'no-soy-un-uuid' }).success).toBe(false)
    expect(
      updateRolSchema(MODULOS_TODOS).safeParse({ idRol: '1', nombre: 'Vendedora', permisos: {} }).success,
    ).toBe(false)
  })

  it('aceptan un payload completo', () => {
    const r = updateRolSchema(MODULOS_TODOS).safeParse({
      idRol: UUID,
      nombre: 'Vendedora',
      permisos: { ventas: ['ver', 'crear'] },
    })
    expect(r.success).toBe(true)
  })
})

describe('updateTenantLogoSchema', () => {
  const archivo = (bytes: number, type: string) => new File([new Uint8Array(bytes)], 'logo', { type })
  const reason = (input: unknown) => {
    const r = updateTenantLogoSchema.safeParse(input)
    return r.success ? null : primerReason(r.error)
  }

  it('acepta un PNG, JPEG o WebP dentro del tope', () => {
    expect(reason({ logo: archivo(1000, 'image/png') })).toBeNull()
    expect(reason({ logo: archivo(1000, 'image/jpeg') })).toBeNull()
    expect(reason({ logo: archivo(LOGO_MAX_BYTES, 'image/webp') })).toBeNull()
  })

  it('rechaza un archivo por encima del tope', () => {
    expect(reason({ logo: archivo(LOGO_MAX_BYTES + 1, 'image/webp') })).toBe('logo-muy-grande (logo)')
  })

  it('rechaza SVG y tipos que no son imagen', () => {
    expect(reason({ logo: archivo(100, 'image/svg+xml') })).toBe('logo-formato-invalido (logo)')
    expect(reason({ logo: archivo(100, 'text/html') })).toBe('logo-formato-invalido (logo)')
  })

  it('rechaza un archivo vacío, un string (data URL) o null', () => {
    expect(reason({ logo: archivo(0, 'image/png') })).toBe('logo-invalido (logo)')
    expect(reason({ logo: 'data:image/png;base64,abc' })).toBe('logo-invalido (logo)')
    expect(reason({ logo: null })).toBe('logo-invalido (logo)')
  })

  it('rechaza campos desconocidos', () => {
    expect(reason({ logo: archivo(100, 'image/png'), extra: true })).toBe('campo-desconocido')
  })
})

describe('cambiarPasswordSchema', () => {
  it('acepta contraseñas válidas que coinciden', () => {
    const r = cambiarPasswordSchema.safeParse({
      passwordActual: 'OldPass123!',
      passwordNuevo: 'NewPass123!',
      passwordConfirmacion: 'NewPass123!',
    })
    expect(r.success).toBe(true)
  })

  it('rechaza cuando la nueva contraseña es corta', () => {
    const r = cambiarPasswordSchema.safeParse({
      passwordActual: 'OldPass123!',
      passwordNuevo: 'short',
      passwordConfirmacion: 'short',
    })
    expect(r.success).toBe(false)
    if (!r.success) expect(primerReason(r.error)).toBe('password-corto (passwordNuevo)')
  })

  it('rechaza cuando las contraseñas no coinciden', () => {
    const r = cambiarPasswordSchema.safeParse({
      passwordActual: 'OldPass123!',
      passwordNuevo: 'NewPass123!',
      passwordConfirmacion: 'DifferentPass123!',
    })
    expect(r.success).toBe(false)
    if (!r.success) expect(primerReason(r.error)).toBe('passwords-no-coinciden (passwordConfirmacion)')
  })
})

describe('compactarPermisos', () => {
  const permisosSchema = createPermisosSchema(MODULOS_TODOS)
  it('descarta los módulos ausentes en vez de dejarlos como undefined', () => {
    const parsed = permisosSchema.parse({ inventario: ['ver'] })
    const compacto = compactarPermisos(parsed)
    expect(compacto).toEqual({ inventario: ['ver'] })
    expect(Object.keys(compacto)).toEqual(['inventario'])
    // Sin compactar, `JSON.stringify` escribe los ausentes como ausentes pero
    // `Object.keys` ya los expone: el contrato es que no estén.
    expect('ventas' in compacto).toBe(false)
  })
})

describe('primerReason', () => {
  const permisosSchema = createPermisosSchema(MODULOS_TODOS)
  it('devuelve el mensaje con la ruta del campo', () => {
    const r = permisosSchema.safeParse({ reportes: ['eliminar'] })
    expect(r.success).toBe(false)
    if (!r.success) expect(primerReason(r.error)).toContain('reportes')
  })

  it('devuelve el mensaje sin ruta cuando el error es de la raíz', () => {
    const r = permisosSchema.safeParse(null)
    expect(r.success).toBe(false)
    if (!r.success) expect(primerReason(r.error)).not.toContain('(')
  })
})

describe('reasons estables', () => {
  const permisosSchema = createPermisosSchema(MODULOS_TODOS)
  // El `reason` viaja al cliente y `RolesModal` lo traduce por prefijo: si zod
  // devolviera su prosa en inglés, el toast la mostraría cruda.
  const casos: Array<[string, unknown, string]> = [
    ['módulo inexistente', { contabilidad: ['ver'] }, 'modulo-desconocido'],
    ['acción inexistente', { reportes: ['eliminar'] }, 'accion-invalida'],
    ['valor no array', { inventario: 'ver' }, 'permisos-no-array'],
    ['duplicados', { inventario: ['ver', 'ver'] }, 'acciones-duplicadas'],
    ['cargar_costos sin ver_costos', { inventario: ['cargar_costos'] }, 'cargar-costos-requiere-ver-costos'],
    ['no es objeto', null, 'permisos-no-objeto'],
  ]

  it.each(casos)('%s → %s', (_nombre, payload, esperado) => {
    const r = permisosSchema.safeParse(payload)
    expect(r.success).toBe(false)
    if (!r.success) expect(primerReason(r.error)).toMatch(new RegExp(`^${esperado}`))
  })

  it('los errores del payload también son slugs', () => {
    const extra = createRolSchema(MODULOS_TODOS).safeParse({ nombre: 'Vendedora', permisos: {}, x: 1 })
    expect(extra.success).toBe(false)
    if (!extra.success) expect(primerReason(extra.error)).toBe('campo-desconocido')

    const corto = createRolSchema(MODULOS_TODOS).safeParse({ nombre: 'a', permisos: {} })
    expect(corto.success).toBe(false)
    if (!corto.success) expect(primerReason(corto.error)).toBe('nombre-corto (nombre)')

    const uuid = deleteRolSchema.safeParse({ idRol: 'x' })
    expect(uuid.success).toBe(false)
    if (!uuid.success) expect(primerReason(uuid.error)).toBe('id-rol-invalido (idRol)')
  })
})

describe('payloads que no son objetos', () => {
  it('caen en payload-invalido, no en campo-desconocido', () => {
    for (const schema of [createRolSchema(MODULOS_TODOS), updateRolSchema(MODULOS_TODOS), deleteRolSchema, updateTenantLogoSchema, cambiarPasswordSchema]) {
      const r = schema.safeParse(null)
      expect(r.success).toBe(false)
      if (!r.success) expect(primerReason(r.error)).toBe('payload-invalido')
    }
  })
})

describe('REQ-MODOP-09: schemas de rol con módulos visibles', () => {
  it('REQ-MODOP-09 Feliz: solo núcleo → acepta', () => {
    const schema = createRolSchema(MODULOS_NUCLEO)
    const res = schema.safeParse({
      nombre: 'Vendedora',
      permisos: { ventas: ['ver', 'crear'] },
    })
    expect(res.success).toBe(true)
  })

  it('REQ-MODOP-09 N1: permisos de un módulo no visible → rechazo', () => {
    const schema = createRolSchema(MODULOS_NUCLEO)
    const res = schema.safeParse({
      nombre: 'Vendedora',
      permisos: { revendedoras: ['ver'] },
    })
    expect(res.success).toBe(false)
    if (!res.success) {
      expect(primerReason(res.error)).toBe('modulo-desconocido (permisos)')
    }
  })
})

describe('D-CPC-05: cargar_costos implica ver_costos', () => {
  const permisosSchema = createPermisosSchema(MODULOS_TODOS)

  it('acepta rol con ver_costos y cargar_costos en inventario', () => {
    const r = permisosSchema.safeParse({
      inventario: ['ver', 'ver_costos', 'cargar_costos'],
    })
    expect(r.success).toBe(true)
  })

  it('acepta rol con ver_costos sin cargar_costos en inventario', () => {
    const r = permisosSchema.safeParse({
      inventario: ['ver', 'ver_costos'],
    })
    expect(r.success).toBe(true)
  })

  it('acepta rol con ver_margenes en precios', () => {
    const r = permisosSchema.safeParse({
      precios: ['ver', 'ver_margenes'],
    })
    expect(r.success).toBe(true)
  })

  it('rechaza rol con cargar_costos sin ver_costos en inventario', () => {
    const r = permisosSchema.safeParse({
      inventario: ['ver', 'cargar_costos'],
    })
    expect(r.success).toBe(false)
    if (!r.success) {
      expect(primerReason(r.error)).toBe('cargar-costos-requiere-ver-costos (inventario)')
    }
  })

  it('createRolSchema rechaza cargar_costos sin ver_costos', () => {
    const r = createRolSchema(MODULOS_TODOS).safeParse({
      nombre: 'Encargado depósito',
      permisos: { inventario: ['cargar_costos'] },
    })
    expect(r.success).toBe(false)
    if (!r.success) {
      expect(primerReason(r.error)).toBe('cargar-costos-requiere-ver-costos (permisos.inventario)')
    }
  })
})

describe('Reportes exige ver costos', () => {
  const permisosSchema = createPermisosSchema(MODULOS_TODOS)

  it('acepta reportes con ver_costos en inventario', () => {
    const r = permisosSchema.safeParse({
      reportes: ['ver'],
      inventario: ['ver', 'ver_costos'],
    })
    expect(r.success).toBe(true)
  })

  it('rechaza reportes sin ver_costos en inventario', () => {
    const r = permisosSchema.safeParse({
      reportes: ['ver'],
      inventario: ['ver'],
    })
    expect(r.success).toBe(false)
    if (!r.success) {
      expect(primerReason(r.error)).toBe('reportes-requiere-ver-costos (reportes)')
    }
  })

  it('no exige nada si el tenant no ve inventario', () => {
    const r = createPermisosSchema(['reportes']).safeParse({ reportes: ['ver'] })
    expect(r.success).toBe(true)
  })
})
