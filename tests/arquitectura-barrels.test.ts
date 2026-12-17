/**
 * Prohibición de archivos barrel (`index.ts` / `index.tsx`).
 *
 * Los barrels ocultan la procedencia real de cada símbolo, rompen el
 * tree-shaking, facilitan ciclos de imports y vuelven ambiguos los controles
 * de fronteras entre capas.
 *
 * Cómo se arregla: borrá el `index.ts`/`index.tsx` e importá del archivo real.
 */

import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const RAIZ = process.cwd()
const DIRECTORIOS = ['app', 'components', 'lib']

function listarArchivos(dir: string): string[] {
  return readdirSync(path.join(RAIZ, dir), { withFileTypes: true }).flatMap((e) => {
    const ruta = `${dir}/${e.name}`.replace(/\\/g, '/')
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : listarArchivos(ruta)
    return /\.tsx?$/.test(e.name) ? [ruta] : []
  })
}

export function detectarViolacionesBarrels(ruta: string, _fuente: string): string[] {
  const nombre = path.posix.basename(ruta)
  if (nombre === 'index.ts' || nombre === 'index.tsx') {
    return [`${ruta}: no uses archivos barrel (${nombre}); importá del archivo real.`]
  }
  return []
}

describe('Arquitectura sin barrels', () => {
  it('detecta un archivo barrel en un caso sintético', () => {
    const violaciones = detectarViolacionesBarrels('components/ui/index.ts', "export * from './button'")
    expect(violaciones.length).toBeGreaterThanOrEqual(1)
  })

  it('no existe index.ts ni index.tsx en app/, components/ ni lib/', () => {
    const archivos = DIRECTORIOS.flatMap((dir) => listarArchivos(dir))
    expect(archivos.length).toBeGreaterThan(0)

    const violaciones = archivos.flatMap((ruta) => {
      const fuente = readFileSync(path.join(RAIZ, ruta), 'utf8')
      return detectarViolacionesBarrels(ruta, fuente)
    })

    expect(violaciones).toEqual([])
  })
})
