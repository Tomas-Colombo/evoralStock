/**
 * Regla de pureza del dominio: `lib/<modulo>/dominio/**` es lógica pura.
 *
 * El dominio no puede importar `lib/dal` (ni con `@/` ni relativo),
 * `server-only`, `next/*`, `@supabase/*` ni `@google/genai`. Así se puede
 * testear sin mocks de red, base de datos ni runtime de Next.js, y se evita
 * acoplar las reglas de negocio a la infraestructura.
 *
 * Cómo se arregla: mové la lectura/escritura a `lib/dal/` o a una Server
 * Action, y pasale al dominio los datos ya resueltos por parámetro.
 */

import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const RAIZ = process.cwd()

function listarArchivosDominio(dir = 'lib'): string[] {
  return readdirSync(path.join(RAIZ, dir), { withFileTypes: true }).flatMap((e) => {
    const ruta = `${dir}/${e.name}`.replace(/\\/g, '/')
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : listarArchivosDominio(ruta)
    if (!/^lib\/[^/]+\/dominio\//.test(ruta)) return []
    return /\.tsx?$/.test(ruta) && !/\.test\.tsx?$/.test(ruta) ? [ruta] : []
  })
}

function esImportProhibido(especificador: string, origen: string): boolean {
  if (
    especificador === 'server-only' ||
    especificador === 'next' ||
    especificador.startsWith('next/') ||
    especificador.startsWith('@supabase/') ||
    especificador === '@google/genai' ||
    especificador.startsWith('@google/genai/')
  ) {
    return true
  }

  let destino: string | null = null
  if (especificador.startsWith('@/')) {
    destino = path.posix.normalize(especificador.slice(2))
  } else if (especificador.startsWith('.')) {
    destino = path.posix.normalize(path.posix.join(path.posix.dirname(origen), especificador))
  }

  return destino !== null && (destino === 'lib/dal' || destino.startsWith('lib/dal/'))
}

export function detectarViolacionesDominio(ruta: string, fuente: string): string[] {
  const info = ts.preProcessFile(fuente, true, true)
  const violaciones: string[] = []
  for (const imp of info.importedFiles) {
    if (esImportProhibido(imp.fileName, ruta)) {
      violaciones.push(
        `${ruta} importa '${imp.fileName}': el dominio es puro y no puede depender de lib/dal, server-only, next/*, @supabase/* ni @google/genai. Pasá los datos por parámetro desde lib/dal/ o la action.`,
      )
    }
  }
  return violaciones
}

describe('Arquitectura de dominio puro', () => {
  it('detecta imports prohibidos en un caso sintético', () => {
    const fuente = `
      import 'server-only'
      import { revalidatePath } from 'next/cache'
      import { createClient } from '@supabase/supabase-js'
      import { GoogleGenAI } from '@google/genai'
      import { leerVentas } from '@/lib/dal/ventas'
      import { getSession } from '../../dal/session'
    `
    const violaciones = detectarViolacionesDominio('lib/ventas/dominio/ejemplo.ts', fuente)
    expect(violaciones.length).toBeGreaterThanOrEqual(6)
  })

  it('ningún archivo de lib/*/dominio/** importa infraestructura ni framework', () => {
    const archivos = listarArchivosDominio()
    expect(archivos.length).toBeGreaterThan(0)

    const violaciones = archivos.flatMap((ruta) => {
      const fuente = readFileSync(path.join(RAIZ, ruta), 'utf8')
      return detectarViolacionesDominio(ruta, fuente)
    })

    expect(violaciones).toEqual([])
  })
})
