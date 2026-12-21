/**
 * Regla de arquitectura de la capa `lib/<modulo>/aplicacion/**`:
 * coordina varios pasos (DAL + dominio), recibe datos ya validados y
 * devuelve `{ ok: true, data } | { ok: false, reason }`.
 *
 * - Cada archivo empieza con `import 'server-only'` y no hay `index.ts`.
 * - Prohibido importar `next`, `next/*`, `react`, `react/*`, `@supabase/*`,
 *   `lib/dal/supabase*`, `app/` o `components/`.
 * - Prohibido llamar a `verifySession`, `requireModuleRole` o `requireSuperAdmin`
 *   (puede recibir `Session` por parámetro y usar `hasModuleAccess`).
 * - Ni `lib/dal/**` ni `lib/<modulo>/dominio/**` pueden importar `lib/<modulo>/aplicacion/**`.
 */

import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const RAIZ = process.cwd()

function listarArchivosEn(dir: string, filtro: (ruta: string) => boolean): string[] {
  return readdirSync(path.join(RAIZ, dir), { withFileTypes: true }).flatMap((e) => {
    const ruta = `${dir}/${e.name}`.replace(/\\/g, '/')
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : listarArchivosEn(ruta, filtro)
    return filtro(ruta) ? [ruta] : []
  })
}

function resolverDestino(especificador: string, origen: string): string | null {
  if (especificador.startsWith('@/')) {
    return path.posix.normalize(especificador.slice(2))
  }
  if (especificador.startsWith('.')) {
    return path.posix.normalize(path.posix.join(path.posix.dirname(origen), especificador))
  }
  return null
}

function esImportProhibidoEnAplicacion(especificador: string, origen: string): boolean {
  if (
    especificador === 'next' ||
    especificador.startsWith('next/') ||
    especificador === 'react' ||
    especificador.startsWith('react/') ||
    especificador.startsWith('@supabase/')
  ) {
    return true
  }

  const destino = resolverDestino(especificador, origen)
  if (!destino) return false

  return (
    destino === 'app' ||
    destino.startsWith('app/') ||
    destino === 'components' ||
    destino.startsWith('components/') ||
    destino === 'lib/dal/supabase' ||
    destino.startsWith('lib/dal/supabase/') ||
    destino.startsWith('lib/dal/supabase-')
  )
}

function empiezaConServerOnly(fuente: ts.SourceFile): boolean {
  const primero = fuente.statements[0]
  return (
    primeraEsServerOnly(primero)
  )
}

function primeraEsServerOnly(stmt: ts.Statement | undefined): boolean {
  return (
    stmt !== undefined &&
    ts.isImportDeclaration(stmt) &&
    ts.isStringLiteral(stmt.moduleSpecifier) &&
    stmt.moduleSpecifier.text === 'server-only' &&
    !stmt.importClause
  )
}

const LLAMADAS_PROHIBIDAS = new Set([
  'verifySession',
  'requireModuleRole',
  'requireSuperAdmin',
])

export function detectarViolacionesAplicacion(ruta: string, fuente: string): string[] {
  const violaciones: string[] = []

  if (path.posix.basename(ruta) === 'index.ts') {
    violaciones.push(`${ruta}: no puede existir index.ts en lib/<modulo>/aplicacion/.`)
  }

  const sf = ts.createSourceFile(ruta, fuente, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  if (!empiezaConServerOnly(sf)) {
    violaciones.push(`${ruta}: debe empezar con \`import 'server-only'\`.`)
  }

  const info = ts.preProcessFile(fuente, true, true)
  for (const imp of info.importedFiles) {
    if (esImportProhibidoEnAplicacion(imp.fileName, ruta)) {
      violaciones.push(`${ruta} importa '${imp.fileName}': prohibido en aplicacion/.`)
    }
  }

  const visitar = (n: ts.Node) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
      const nombre = n.expression.text
      if (LLAMADAS_PROHIBIDAS.has(nombre)) {
        violaciones.push(`${ruta} llama a '${nombre}': prohibido en aplicacion/.`)
      }
    }
    ts.forEachChild(n, visitar)
  }
  visitar(sf)

  return violaciones
}

export function detectarImportsHaciaAplicacion(ruta: string, fuente: string): string[] {
  const info = ts.preProcessFile(fuente, true, true)
  const violaciones: string[] = []
  for (const imp of info.importedFiles) {
    const destino = resolverDestino(imp.fileName, ruta)
    if (destino && /^lib\/[^/]+\/aplicacion(\/|$)/.test(destino)) {
      violaciones.push(
        `${ruta} importa '${imp.fileName}': ni lib/dal ni dominio/ pueden importar aplicacion/.`,
      )
    }
  }
  return violaciones
}

describe('Arquitectura de capa aplicacion/', () => {
  it('detecta violaciones en un caso sintético', () => {
    const fuente = `
      import { revalidatePath } from 'next/cache'
      import { useState } from 'react'
      import { createClient } from '@supabase/supabase-js'
      import { createServerClient } from '@/lib/dal/supabase'
      import { Algo } from '@/app/(app)/inventario/algo'
      import { Boton } from '@/components/ui/button'
      export async function casoDeUso() {
        const s = await verifySession()
        await requireModuleRole(s, 'inventario', 'crear')
        await requireSuperAdmin(s)
      }
    `
    const violaciones = detectarViolacionesAplicacion(
      'lib/inventario/aplicacion/index.ts',
      fuente,
    )
    // index.ts + sin server-only + 6 imports prohibidos + 3 llamadas prohibidas
    expect(violaciones.length).toBeGreaterThanOrEqual(11)
  })

  it('detecta imports inversos desde lib/dal y dominio/ en un caso sintético', () => {
    const fuenteDal = `import { crearProducto } from '@/lib/inventario/aplicacion/crear-producto'`
    const fuenteDom = `import { crearProducto } from '../aplicacion/crear-producto'`

    expect(detectarImportsHaciaAplicacion('lib/dal/inventario/producto.ts', fuenteDal)).toHaveLength(1)
    expect(detectarImportsHaciaAplicacion('lib/inventario/dominio/talles.ts', fuenteDom)).toHaveLength(1)
  })

  it('ningún archivo de lib/*/aplicacion/** viola las reglas de la capa', () => {
    const archivos = listarArchivosEn(
      'lib',
      (ruta) => /^lib\/[^/]+\/aplicacion\//.test(ruta) && /\.tsx?$/.test(ruta) && !/\.test\.tsx?$/.test(ruta),
    )
    expect(archivos.length).toBeGreaterThan(0)

    const violaciones = archivos.flatMap((ruta) => {
      const fuente = readFileSync(path.join(RAIZ, ruta), 'utf8')
      return detectarViolacionesAplicacion(ruta, fuente)
    })

    expect(violaciones).toEqual([])
  })

  it('ni lib/dal/** ni lib/*/dominio/** importan lib/*/aplicacion/**', () => {
    const archivos = listarArchivosEn(
      'lib',
      (ruta) =>
        (/^(lib\/dal\/|lib\/[^/]+\/dominio\/)/.test(ruta)) &&
        /\.tsx?$/.test(ruta) &&
        !/\.test\.tsx?$/.test(ruta),
    )
    expect(archivos.length).toBeGreaterThan(0)

    const violaciones = archivos.flatMap((ruta) => {
      const fuente = readFileSync(path.join(RAIZ, ruta), 'utf8')
      return detectarImportsHaciaAplicacion(ruta, fuente)
    })

    expect(violaciones).toEqual([])
  })
})
