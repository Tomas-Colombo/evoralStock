/**
 * Regla de capacidades en la UI (`docs/modulos.md`, "Regla de capacidades en la UI").
 *
 * La UI y las Server Actions no pueden chequear códigos de módulo sueltos con
 * `modulosHabilitados.includes(...)`: los módulos de núcleo siempre están
 * activos y los paquetes opcionales agrupan módulos en capacidades.
 *
 * Cómo se arregla: usá `capacidades(session.modulosHabilitados)` para saber si
 * un paquete está activo, o `hasModuleAccess(session, modulo, accion)` si lo
 * que querés controlar es el permiso del usuario.
 */

import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const RAIZ = process.cwd()
const DIRECTORIOS = ['app', 'components']

const EXCEPCIONES: Record<string, string> = {
  'app/(app)/reportes/page.tsx': 'pendiente de decisión',
}

function listarArchivos(dir: string): string[] {
  return readdirSync(path.join(RAIZ, dir), { withFileTypes: true }).flatMap((e) => {
    const ruta = `${dir}/${e.name}`.replace(/\\/g, '/')
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : listarArchivos(ruta)
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [ruta] : []
  })
}

export function detectarModulosCrudos(ruta: string, fuente: string): string[] {
  if (/modulosHabilitados\s*\.\s*includes\s*\(/.test(fuente)) {
    return [
      `${ruta}: usa modulosHabilitados.includes(...); usá capacidades(session.modulosHabilitados) o hasModuleAccess(session, ...) (docs/modulos.md).`,
    ]
  }
  return []
}

describe('Regla de capacidades en la UI', () => {
  it('detecta modulosHabilitados.includes( en un caso sintético', () => {
    const violaciones = detectarModulosCrudos(
      'app/(app)/ejemplo/page.tsx',
      "const ok = session.modulosHabilitados.includes('revendedoras')",
    )
    expect(violaciones.length).toBeGreaterThanOrEqual(1)
  })

  it('prohibido modulosHabilitados.includes( en app/ y components/', () => {
    const archivos = DIRECTORIOS.flatMap((d) => listarArchivos(d))
    expect(archivos.length).toBeGreaterThan(0)

    const vistos = new Set(archivos)
    const excepcionesObsoletas: string[] = []
    const violaciones: string[] = []

    for (const ruta of Object.keys(EXCEPCIONES)) {
      if (!vistos.has(ruta)) {
        excepcionesObsoletas.push(`${ruta}: ya no existe en el repo; sacalo de EXCEPCIONES`)
      }
    }

    for (const ruta of archivos) {
      const fuente = readFileSync(path.join(RAIZ, ruta), 'utf8')
      const hallazgos = detectarModulosCrudos(ruta, fuente)
      if (ruta in EXCEPCIONES) {
        if (hallazgos.length === 0) {
          excepcionesObsoletas.push(`${ruta}: ya cumple la regla; sacalo de EXCEPCIONES`)
        }
        continue
      }
      violaciones.push(...hallazgos)
    }

    expect(excepcionesObsoletas).toEqual([])
    expect(violaciones).toEqual([])
  })
})
