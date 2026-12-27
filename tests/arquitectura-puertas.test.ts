/**
 * Regla de puertas entre módulos de `lib/`.
 *
 * Un módulo de `lib/` no puede importar archivos internos de otro módulo.
 * Desde otro módulo (o desde un neutral) solo se puede importar:
 *  - `lib/<m>/publico.ts`: funciones y constantes puras, aptas para el navegador.
 *  - `lib/<m>/servidor.ts`: empieza con `import 'server-only'` y re-exporta DAL.
 *  - `lib/types/<m>.ts` y `lib/validation/<m>.ts`: contratos.
 *  - Neutrales explícitos (ver `esArchivoNeutral`).
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { listarArchivos, moduloDeArchivo, resolverImport } from './arquitectura-helpers'

const RAIZ = process.cwd()

const CARPETAS_NEUTRALES = new Set([
  'utils',
  'errores',
  'modulos',
  'tenant',
  'acceso',
  'auth',
  'design-tokens',
  'export',
])

const DAL_NEUTRALES = new Set([
  'lib/dal/errors.ts',
  'lib/dal/guard.ts',
  'lib/dal/session.ts',
  'lib/dal/supabase.ts',
  'lib/dal/supabase-test.ts',
  'lib/dal/tenant.ts',
  'lib/dal/slug-error.ts',
])

const VALIDATION_NEUTRALES = new Set([
  'lib/validation/razon.ts',
  'lib/validation/fallo.ts',
  'lib/validation/acceso.ts',
])

/**
 * Lista explícita de archivos/carpetas neutrales que se pueden importar directo.
 * Todo módulo nuevo que no esté acá queda controlado por defecto.
 */
export function esArchivoNeutral(ruta: string): boolean {
  if (ruta === 'lib/fechas.ts' || ruta === 'lib/types/moneda.ts') return true
  if (DAL_NEUTRALES.has(ruta) || VALIDATION_NEUTRALES.has(ruta)) return true
  const m = /^lib\/([^/]+)(?:\/|\.tsx?$)/.exec(ruta)
  return m !== null && CARPETAS_NEUTRALES.has(m[1])
}

function esContrato(ruta: string): boolean {
  return /^lib\/(types|validation)\/[^/]+\.tsx?$/.test(ruta)
}

function esPuertaPublica(ruta: string): boolean {
  return /^lib\/[^/]+\/publico\.ts$/.test(ruta)
}

function esPuertaServidor(ruta: string): boolean {
  return /^lib\/[^/]+\/servidor\.ts$/.test(ruta)
}

function esPuerta(ruta: string): boolean {
  return esPuertaPublica(ruta) || esPuertaServidor(ruta)
}

function esAplicacion(ruta: string): boolean {
  return /^lib\/[^/]+\/aplicacion(\/|\.tsx?$)/.test(ruta)
}

function esDominio(ruta: string): boolean {
  return /^lib\/[^/]+\/dominio\//.test(ruta)
}

function extraerEspecificadores(fuente: string): string[] {
  const info = ts.preProcessFile(fuente, true, true)
  return info.importedFiles.map((i) => i.fileName)
}

export function detectarViolacionesPuertas(fuentes: Map<string, string>): string[] {
  const archivosSet = new Set(fuentes.keys())
  const nodos = [...archivosSet].filter((r) => r.startsWith('lib/')).sort()
  const violaciones: string[] = []

  // Regla 1 y 3: cruces entre módulos y dominio -> servidor.ts
  for (const origen of nodos) {
    const fuente = fuentes.get(origen)!
    const modOrigen = moduloDeArchivo(origen)
    const esOrigNeutral = esArchivoNeutral(origen)

    for (const esp of extraerEspecificadores(fuente)) {
      const destino = resolverImport(esp, origen, archivosSet)
      if (!destino || !destino.startsWith('lib/')) continue

      if (esDominio(origen) && esPuertaServidor(destino)) {
        violaciones.push(`Regla 3: ${origen} (dominio) importa ${destino}`)
      }

      if (esArchivoNeutral(destino) || esContrato(destino)) continue

      const modDestino = moduloDeArchivo(destino)
      if (!modDestino) continue

      if (!esOrigNeutral && modOrigen === modDestino) {
        if (esPuerta(destino)) {
          violaciones.push(
            `Regla 1: ${origen} importa su propia puerta ${destino}; debe usar archivos directos`,
          )
        }
        continue
      }

      if (!esPuerta(destino)) {
        violaciones.push(
          `Regla 1: ${origen} (${modOrigen}) importa interno ${destino} de ${modDestino}`,
        )
      }
    }
  }

  // Regla 2: publico.ts no llega a lib/dal, server-only, next, @supabase ni aplicacion/
  for (const puerta of nodos.filter(esPuertaPublica)) {
    const visitados = new Set<string>([puerta])
    const cola: Array<{ ruta: string; camino: string[] }> = [{ ruta: puerta, camino: [puerta] }]

    while (cola.length > 0) {
      const { ruta, camino } = cola.shift()!
      const fuente = fuentes.get(ruta)
      if (!fuente) continue

      for (const esp of extraerEspecificadores(fuente)) {
        if (
          esp === 'server-only' ||
          esp === 'next' ||
          esp.startsWith('next/') ||
          esp.startsWith('@supabase/')
        ) {
          violaciones.push(
            `Regla 2: ${puerta} llega a '${esp}' vía ${camino.join(' -> ')}`,
          )
          continue
        }

        const destino = resolverImport(esp, ruta, archivosSet)
        if (!destino) continue

        if (
          destino === 'lib/dal' ||
          destino.startsWith('lib/dal/') ||
          esAplicacion(destino) ||
          esPuertaServidor(destino)
        ) {
          violaciones.push(
            `Regla 2: ${puerta} llega a ${destino} vía ${[...camino, destino].join(' -> ')}`,
          )
          continue
        }

        if (!visitados.has(destino)) {
          visitados.add(destino)
          cola.push({ ruta: destino, camino: [...camino, destino] })
        }
      }
    }
  }

  // Regla 4 y 5: estructura de puertas (sin export *, sin lógica, servidor con server-only y sin aplicacion)
  for (const puerta of nodos.filter(esPuerta)) {
    const fuente = fuentes.get(puerta)!
    const sf = ts.createSourceFile(puerta, fuente, ts.ScriptTarget.Latest, true)

    if (esPuertaServidor(puerta)) {
      const primero = sf.statements[0]
      const empiezaConServerOnly =
        primero !== undefined &&
        ts.isImportDeclaration(primero) &&
        !primero.importClause &&
        ts.isStringLiteral(primero.moduleSpecifier) &&
        primero.moduleSpecifier.text === 'server-only'

      if (!empiezaConServerOnly) {
        violaciones.push(`Regla 4: ${puerta} no empieza con import 'server-only'`)
      }

      for (const esp of extraerEspecificadores(fuente)) {
        const destino = resolverImport(esp, puerta, archivosSet)
        if (destino && esAplicacion(destino)) {
          violaciones.push(`Regla 4: ${puerta} re-exporta aplicacion/ (${destino})`)
        }
      }
    }

    for (const stmt of sf.statements) {
      if (
        esPuertaServidor(puerta) &&
        ts.isImportDeclaration(stmt) &&
        !stmt.importClause &&
        ts.isStringLiteral(stmt.moduleSpecifier) &&
        stmt.moduleSpecifier.text === 'server-only'
      ) {
        continue
      }

      if (ts.isExportDeclaration(stmt)) {
        if (!stmt.exportClause || !ts.isNamedExports(stmt.exportClause)) {
          violaciones.push(`Regla 5: ${puerta} usa export * o namespace export`)
        } else if (!stmt.moduleSpecifier) {
          violaciones.push(`Regla 5: ${puerta} exporta símbolos locales sin re-export`)
        }
        continue
      }

      violaciones.push(`Regla 5: ${puerta} declara lógica o imports que no son re-exports`)
    }
  }

  // Regla 6: todo lo que expone una puerta lo usa al menos otro módulo o un neutral
  const expuestosPorPuerta = new Map<string, Set<string>>()
  for (const puerta of nodos.filter(esPuerta)) {
    const sf = ts.createSourceFile(puerta, fuentes.get(puerta)!, ts.ScriptTarget.Latest, true)
    const nombres = new Set<string>()
    for (const stmt of sf.statements) {
      if (ts.isExportDeclaration(stmt) && stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
        for (const el of stmt.exportClause.elements) {
          nombres.add(el.name.text)
        }
      }
    }
    expuestosPorPuerta.set(puerta, nombres)
  }

  const usadosPorPuerta = new Map<string, Set<string>>(
    [...expuestosPorPuerta.keys()].map((p) => [p, new Set()]),
  )

  for (const origen of nodos) {
    const modOrigen = moduloDeArchivo(origen)
    const esOrigNeutral = esArchivoNeutral(origen)
    const sf = ts.createSourceFile(origen, fuentes.get(origen)!, ts.ScriptTarget.Latest, true)

    for (const stmt of sf.statements) {
      if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue
      const destino = resolverImport(stmt.moduleSpecifier.text, origen, archivosSet)
      if (!destino || !expuestosPorPuerta.has(destino)) continue

      const modDestino = moduloDeArchivo(destino)
      if (!esOrigNeutral && modOrigen === modDestino) continue

      const usados = usadosPorPuerta.get(destino)!
      const clause = stmt.importClause
      if (!clause) continue
      if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
        for (const el of clause.namedBindings.elements) {
          usados.add((el.propertyName ?? el.name).text)
        }
      } else if (clause.namedBindings && ts.isNamespaceImport(clause.namedBindings)) {
        for (const s of expuestosPorPuerta.get(destino)!) usados.add(s)
      }
    }
  }

  for (const [puerta, expuestos] of expuestosPorPuerta) {
    const usados = usadosPorPuerta.get(puerta)!
    for (const simbolo of expuestos) {
      if (!usados.has(simbolo)) {
        violaciones.push(
          `Regla 6: ${puerta} expone '${simbolo}' pero ningún otro módulo ni neutral lo usa`,
        )
      }
    }
  }

  return violaciones
}

describe('Arquitectura de puertas entre módulos', () => {
  it('pasa en un caso sintético válido', () => {
    const fuentes = new Map([
      ['lib/a/dominio/calc.ts', 'export const suma = (x: number) => x + 1'],
      ['lib/a/publico.ts', "export { suma } from './dominio/calc'"],
      ['lib/dal/a/repo.ts', 'export const leerA = async () => 1'],
      ['lib/a/servidor.ts', "import 'server-only'\nexport { leerA } from '@/lib/dal/a/repo'"],
      ['lib/b/dominio/regla.ts', "import { suma } from '@/lib/a/publico'\nexport const r = suma(1)"],
      ['lib/b/aplicacion/caso.ts', "import { leerA } from '@/lib/a/servidor'\nexport const c = leerA"],
    ])
    expect(detectarViolacionesPuertas(fuentes)).toEqual([])
  })

  it('Regla 1 y 7: detecta cruce a interno de otro módulo (incluido un módulo nuevo)', () => {
    const fuentes = new Map([
      ['lib/nuevo/interno.ts', 'export const x = 1'],
      ['lib/otro/uso.ts', "import { x } from '@/lib/nuevo/interno'\nexport const y = x"],
    ])
    const v = detectarViolacionesPuertas(fuentes)
    expect(v.some((m) => m.startsWith('Regla 1:'))).toBe(true)
  })

  it('Regla 2: detecta publico.ts que llega transitivamente a lib/dal, server-only, next, @supabase o aplicacion/', () => {
    const casos = [
      ['lib/a/helper.ts', "import { createServerClient } from '@/lib/dal/supabase'\nexport const f = createServerClient"],
      ['lib/a/helper.ts', "import 'server-only'\nexport const f = 1"],
      ['lib/a/helper.ts', "import { revalidatePath } from 'next/cache'\nexport const f = revalidatePath"],
      ['lib/a/helper.ts', "import { createClient } from '@supabase/supabase-js'\nexport const f = createClient"],
      ['lib/a/helper.ts', "import { caso } from '@/lib/a/aplicacion/caso'\nexport const f = caso"],
    ] as const

    for (const [rutaHelper, codigoHelper] of casos) {
      const fuentes = new Map([
        [rutaHelper, codigoHelper],
        ['lib/a/aplicacion/caso.ts', 'export const caso = 1'],
        ['lib/dal/supabase.ts', 'export const createServerClient = 1'],
        ['lib/a/publico.ts', "export { f } from './helper'"],
        ['lib/b/uso.ts', "import { f } from '@/lib/a/publico'\nexport const y = f"],
      ])
      const v = detectarViolacionesPuertas(fuentes)
      expect(v.some((m) => m.startsWith('Regla 2:'))).toBe(true)
    }
  })

  it('Regla 3: detecta dominio/ que importa servidor.ts', () => {
    const fuentes = new Map([
      ['lib/dal/a/repo.ts', 'export const leerA = async () => 1'],
      ['lib/a/servidor.ts', "import 'server-only'\nexport { leerA } from '@/lib/dal/a/repo'"],
      ['lib/b/dominio/regla.ts', "import { leerA } from '@/lib/a/servidor'\nexport const r = leerA"],
    ])
    const v = detectarViolacionesPuertas(fuentes)
    expect(v.some((m) => m.startsWith('Regla 3:'))).toBe(true)
  })

  it('Regla 4: detecta servidor.ts sin server-only o que re-exporta aplicacion/', () => {
    const sinServerOnly = new Map([
      ['lib/dal/a/repo.ts', 'export const leerA = async () => 1'],
      ['lib/a/servidor.ts', "export { leerA } from '@/lib/dal/a/repo'"],
      ['lib/b/uso.ts', "import { leerA } from '@/lib/a/servidor'\nexport const y = leerA"],
    ])
    expect(detectarViolacionesPuertas(sinServerOnly).some((m) => m.startsWith('Regla 4:'))).toBe(true)

    const conAplicacion = new Map([
      ['lib/a/aplicacion/caso.ts', 'export const caso = 1'],
      ['lib/a/servidor.ts', "import 'server-only'\nexport { caso } from './aplicacion/caso'"],
      ['lib/b/uso.ts', "import { caso } from '@/lib/a/servidor'\nexport const y = caso"],
    ])
    expect(detectarViolacionesPuertas(conAplicacion).some((m) => m.startsWith('Regla 4:'))).toBe(true)
  })

  it('Regla 5: detecta export * o lógica declarada en una puerta', () => {
    const conExportStar = new Map([
      ['lib/a/uno.ts', 'export const x = 1'],
      ['lib/a/publico.ts', "export * from './uno'"],
    ])
    expect(detectarViolacionesPuertas(conExportStar).some((m) => m.startsWith('Regla 5:'))).toBe(true)

    const conLogica = new Map([
      ['lib/a/uno.ts', 'export const x = 1'],
      ['lib/a/publico.ts', "export { x } from './uno'\nexport const extra = 2"],
      ['lib/b/uso.ts', "import { x } from '@/lib/a/publico'\nexport const y = x"],
    ])
    expect(detectarViolacionesPuertas(conLogica).some((m) => m.startsWith('Regla 5:'))).toBe(true)
  })

  it('Regla 6: detecta símbolo expuesto en puerta que nadie fuera del módulo usa', () => {
    const fuentes = new Map([
      ['lib/a/uno.ts', 'export const usado = 1\nexport const huerfano = 2'],
      ['lib/a/publico.ts', "export { usado, huerfano } from './uno'"],
      ['lib/b/uso.ts', "import { usado } from '@/lib/a/publico'\nexport const y = usado"],
    ])
    const v = detectarViolacionesPuertas(fuentes)
    expect(v.some((m) => m.startsWith('Regla 6:') && m.includes('huerfano'))).toBe(true)
  })

  it('el código real de lib/ cumple todas las reglas de puertas sin excepciones', () => {
    const fuentes = new Map<string, string>()
    for (const ruta of listarArchivos('lib')) {
      fuentes.set(ruta, readFileSync(path.join(RAIZ, ruta), 'utf8'))
    }
    expect(detectarViolacionesPuertas(fuentes)).toEqual([])
  })
})
