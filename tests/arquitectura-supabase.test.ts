/**
 * Regla de aislamiento de Supabase y uso de `createServiceClient`.
 *
 * 1. `lib/dal/` es la única capa que habla con Supabase. Importar
 *    `@/lib/dal/supabase` o `@supabase/*` fuera de `lib/dal/**` acopla la UI
 *    o las actions al cliente de base de datos y esquiva las fronteras del DAL.
 * 2. `createServiceClient` usa la clave service-role, que saltea RLS por
 *    completo. Solo los archivos explícitamente aprobados pueden usarlo.
 */

import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const RAIZ = process.cwd()
const DIRECTORIOS = ['app', 'components', 'lib']

const EXCEPCIONES_SUPABASE: Record<string, string> = {
  'proxy.ts': 'refresca la sesión de Supabase en cada request (auth)',
  'app/(auth)/login/actions.ts': 'autentica con signInWithPassword (auth)',
  'lib/auth/actions.ts': 'cierra la sesión con signOut (auth)',
  'app/(auth)/settings/password-actions.ts': 'refresca la sesión tras cambiar contraseña (auth)',
  'components/theming/persistThemePreference.ts': 'deuda conocida, no sumar (AGENTS.md)',
}

const PERMITIDOS_SERVICE_CLIENT: Record<string, string> = {
  'lib/dal/supabase.ts': 'define y exporta createServiceClient',
  'lib/dal/session.ts': 'resuelve membresía y sesión del usuario',
  'lib/dal/revendedoras/acceso.ts': 'enlaza y revoca acceso de revendedoras en auth',
  'lib/dal/plataforma/tenants.ts': 'administra tenants en el módulo de plataforma',
  'lib/dal/plataforma/movimientos.ts': 'consulta movimientos cross-tenant para plataforma',
  'lib/dal/plataforma/guard.ts': 'verifica acceso de superadmin',
  'lib/dal/administracion/administracion.ts': 'gestiona usuarios del tenant vía Admin API',
  'lib/dal/administracion/acceso.ts': 'gestiona accesos e invitaciones de usuarios',
}

function listarArchivos(dir: string): string[] {
  return readdirSync(path.join(RAIZ, dir), { withFileTypes: true }).flatMap((e) => {
    const ruta = `${dir}/${e.name}`.replace(/\\/g, '/')
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : listarArchivos(ruta)
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [ruta] : []
  })
}

function archivosObjetivo(): string[] {
  return [...DIRECTORIOS.flatMap((d) => listarArchivos(d)), 'proxy.ts']
}

function esImportSupabase(especificador: string, origen: string): boolean {
  if (especificador.startsWith('@supabase/')) return true

  let destino: string | null = null
  if (especificador.startsWith('@/')) {
    destino = path.posix.normalize(especificador.slice(2))
  } else if (especificador.startsWith('.')) {
    destino = path.posix.normalize(path.posix.join(path.posix.dirname(origen), especificador))
  }

  return destino !== null && (destino === 'lib/dal/supabase' || destino.startsWith('lib/dal/supabase/'))
}

export function detectarImportsSupabase(ruta: string, fuente: string): string[] {
  if (ruta.startsWith('lib/dal/')) return []

  const info = ts.preProcessFile(fuente, true, true)
  const violaciones: string[] = []
  for (const imp of info.importedFiles) {
    if (esImportSupabase(imp.fileName, ruta)) {
      violaciones.push(
        `${ruta} importa '${imp.fileName}': lib/dal/ es el único lugar que habla con Supabase. Mové la consulta o mutación a lib/dal/.`,
      )
    }
  }
  return violaciones
}

export function detectarServiceClient(ruta: string, fuente: string): string[] {
  if (/\bcreateServiceClient\b/.test(fuente)) {
    return [
      `${ruta} usa createServiceClient: el service-role saltea RLS; sumarlo a la lista es una decisión, no un detalle.`,
    ]
  }
  return []
}

describe('Frontera de Supabase fuera de lib/dal', () => {
  it('detecta imports prohibidos de Supabase en un caso sintético', () => {
    const fuente = `
      import { createServerClient } from '@/lib/dal/supabase'
      import { createClient } from '@supabase/supabase-js'
    `
    const violaciones = detectarImportsSupabase('app/(app)/ventas/actions.ts', fuente)
    expect(violaciones.length).toBeGreaterThanOrEqual(2)
  })

  it('nadie fuera de lib/dal/** importa @/lib/dal/supabase ni @supabase/*', () => {
    const archivos = archivosObjetivo()
    expect(archivos.length).toBeGreaterThan(0)

    const vistos = new Set(archivos)
    const excepcionesObsoletas: string[] = []
    const violaciones: string[] = []

    for (const ruta of Object.keys(EXCEPCIONES_SUPABASE)) {
      if (!vistos.has(ruta)) {
        excepcionesObsoletas.push(`${ruta}: la excepción ya no existe en el repo; sacala de EXCEPCIONES_SUPABASE`)
      }
    }

    for (const ruta of archivos) {
      const fuente = readFileSync(path.join(RAIZ, ruta), 'utf8')
      const hallazgos = detectarImportsSupabase(ruta, fuente)
      if (ruta in EXCEPCIONES_SUPABASE) {
        if (hallazgos.length === 0) {
          excepcionesObsoletas.push(`${ruta}: ya cumple la regla; sacala de EXCEPCIONES_SUPABASE`)
        }
        continue
      }
      violaciones.push(...hallazgos)
    }

    expect(excepcionesObsoletas).toEqual([])
    expect(violaciones).toEqual([])
  })
})

describe('Uso restringido de createServiceClient', () => {
  it('detecta createServiceClient en un caso sintético', () => {
    const violaciones = detectarServiceClient('lib/dal/ventas/ventas.ts', 'const db = createServiceClient()')
    expect(violaciones.length).toBeGreaterThanOrEqual(1)
  })

  it('createServiceClient solo aparece en los 8 archivos permitidos', () => {
    const archivos = archivosObjetivo()
    expect(archivos.length).toBeGreaterThan(0)

    const vistos = new Set(archivos)
    const permitidosObsoletos: string[] = []
    const violaciones: string[] = []

    for (const ruta of Object.keys(PERMITIDOS_SERVICE_CLIENT)) {
      if (!vistos.has(ruta)) {
        permitidosObsoletos.push(`${ruta}: ya no existe en el repo; sacalo de PERMITIDOS_SERVICE_CLIENT`)
      }
    }

    for (const ruta of archivos) {
      const fuente = readFileSync(path.join(RAIZ, ruta), 'utf8')
      const hallazgos = detectarServiceClient(ruta, fuente)
      if (ruta in PERMITIDOS_SERVICE_CLIENT) {
        if (hallazgos.length === 0) {
          permitidosObsoletos.push(`${ruta}: ya no usa createServiceClient; sacalo de PERMITIDOS_SERVICE_CLIENT`)
        }
        continue
      }
      violaciones.push(...hallazgos)
    }

    expect(permitidosObsoletos).toEqual([])
    expect(violaciones).toEqual([])
  })
})
