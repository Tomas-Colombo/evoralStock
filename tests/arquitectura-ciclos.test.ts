/**
 * Prohibición de dependencias circulares entre archivos y entre módulos.
 *
 * Un ciclo acopla dos piezas que deberían poder evolucionar y testearse por
 * separado, y vuelve indeterminado el orden de inicialización en runtime.
 *
 * Regla A: ningún ciclo entre archivos de `app/`, `components/` y `lib/`.
 * Regla B: ningún ciclo entre módulos de `lib/`. Pertenecen al módulo `<m>`:
 * `lib/<m>/**`, `lib/<m>.ts`, `lib/dal/<m>/**`, `lib/dal/<m>.ts`,
 * `lib/types/<m>.ts` y `lib/validation/<m>.ts` (`permisos` ≡ `administracion`).
 */

import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const RAIZ = process.cwd()
const DIRECTORIOS = ['app', 'components', 'lib']
const EXTENSIONES = ['.ts', '.tsx', '/index.ts', '/index.tsx']

function listarArchivos(dir: string): string[] {
  return readdirSync(path.join(RAIZ, dir), { withFileTypes: true }).flatMap((e) => {
    const ruta = `${dir}/${e.name}`.replace(/\\/g, '/')
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : listarArchivos(ruta)
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [ruta] : []
  })
}

export function resolverImport(
  especificador: string,
  origen: string,
  archivosSet: Set<string>,
): string | null {
  let base: string | null = null
  if (especificador.startsWith('@/')) {
    base = path.posix.normalize(especificador.slice(2))
  } else if (especificador.startsWith('.')) {
    base = path.posix.normalize(path.posix.join(path.posix.dirname(origen), especificador))
  }
  if (!base) return null

  if (archivosSet.has(base)) return base
  for (const ext of EXTENSIONES) {
    const candidato = `${base}${ext}`
    if (archivosSet.has(candidato)) return candidato
  }
  return null
}

export function moduloDeArchivo(ruta: string): string | null {
  if (!ruta.startsWith('lib/')) return null
  const partes = ruta.slice('lib/'.length).split('/')
  const primero = partes[0]
  if (!primero) return null

  let modulo: string
  if (primero === 'dal' || primero === 'types' || primero === 'validation') {
    const segundo = partes[1]
    if (!segundo) return null
    modulo = segundo.replace(/\.tsx?$/, '')
  } else {
    modulo = primero.replace(/\.tsx?$/, '')
  }

  return modulo === 'permisos' ? 'administracion' : modulo
}

function extraerImports(ruta: string, fuente: string, archivosSet: Set<string>): string[] {
  const info = ts.preProcessFile(fuente, true, true)
  const destinos = new Set<string>()
  for (const imp of info.importedFiles) {
    const destino = resolverImport(imp.fileName, ruta, archivosSet)
    if (destino) destinos.add(destino)
  }
  return [...destinos].sort()
}

function tarjanSCC(nodos: string[], grafo: Map<string, string[]>): string[][] {
  let indice = 0
  const indices = new Map<string, number>()
  const lowlink = new Map<string, number>()
  const enPila = new Set<string>()
  const pila: string[] = []
  const sccs: string[][] = []

  function strongconnect(v: string) {
    indices.set(v, indice)
    lowlink.set(v, indice)
    indice++
    pila.push(v)
    enPila.add(v)

    for (const w of grafo.get(v) ?? []) {
      if (!indices.has(w)) {
        strongconnect(w)
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!))
      } else if (enPila.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!))
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const scc: string[] = []
      while (true) {
        const w = pila.pop()!
        enPila.delete(w)
        scc.push(w)
        if (w === v) break
      }
      sccs.push(scc.sort())
    }
  }

  for (const v of nodos) {
    if (!indices.has(v)) strongconnect(v)
  }
  return sccs
}

function ciclosEnSCC(scc: string[], grafo: Map<string, string[]>, maxCiclos = 50): string[][] {
  const sccSet = new Set(scc)
  const ciclos: string[][] = []

  for (let i = 0; i < scc.length && ciclos.length < maxCiclos; i++) {
    const inicio = scc[i]
    const permitidos = new Set(scc.slice(i))
    const camino = [inicio]
    const visitados = new Set([inicio])

    function dfs(actual: string) {
      if (ciclos.length >= maxCiclos) return
      for (const sig of grafo.get(actual) ?? []) {
        if (!sccSet.has(sig) || !permitidos.has(sig)) continue
        if (sig === inicio) {
          ciclos.push([...camino, inicio])
        } else if (!visitados.has(sig)) {
          visitados.add(sig)
          camino.push(sig)
          dfs(sig)
          camino.pop()
          visitados.delete(sig)
        }
      }
    }

    dfs(inicio)
  }

  return ciclos
}

export function detectarCiclosArchivos(fuentes: Map<string, string>): string[] {
  const archivosSet = new Set(fuentes.keys())
  const nodos = [...archivosSet].sort()
  const grafo = new Map<string, string[]>()

  for (const archivo of nodos) {
    grafo.set(archivo, extraerImports(archivo, fuentes.get(archivo)!, archivosSet))
  }

  const mensajes: string[] = []
  for (const scc of tarjanSCC(nodos, grafo)) {
    const tieneCiclo =
      scc.length > 1 || (scc.length === 1 && (grafo.get(scc[0]) ?? []).includes(scc[0]))
    if (!tieneCiclo) continue

    for (const ciclo of ciclosEnSCC(scc, grafo)) {
      const pasos = ciclo.slice(0, -1).map((a, idx) => `  ${a} -> ${ciclo[idx + 1]}`)
      mensajes.push(`Ciclo de archivos: ${ciclo.join(' -> ')}\n${pasos.join('\n')}`)
    }
  }
  return mensajes
}

export function detectarCiclosModulos(fuentes: Map<string, string>): string[] {
  const archivosSet = new Set(fuentes.keys())
  const grafoModulos = new Map<string, Set<string>>()
  const aristasArchivos = new Map<string, string[]>()

  for (const archivo of [...archivosSet].sort()) {
    const modOrigen = moduloDeArchivo(archivo)
    if (!modOrigen) continue
    if (!grafoModulos.has(modOrigen)) grafoModulos.set(modOrigen, new Set())

    for (const destino of extraerImports(archivo, fuentes.get(archivo)!, archivosSet)) {
      const modDestino = moduloDeArchivo(destino)
      if (!modDestino || modDestino === modOrigen) continue

      grafoModulos.get(modOrigen)!.add(modDestino)
      if (!grafoModulos.has(modDestino)) grafoModulos.set(modDestino, new Set())

      const clave = `${modOrigen}->${modDestino}`
      const lista = aristasArchivos.get(clave) ?? []
      lista.push(`${archivo} -> ${destino}`)
      aristasArchivos.set(clave, lista)
    }
  }

  const nodos = [...grafoModulos.keys()].sort()
  const grafo = new Map<string, string[]>(
    nodos.map((m) => [m, [...(grafoModulos.get(m) ?? [])].sort()]),
  )

  const mensajes: string[] = []
  for (const scc of tarjanSCC(nodos, grafo)) {
    if (scc.length <= 1) continue
    for (const ciclo of ciclosEnSCC(scc, grafo)) {
      const detalles: string[] = []
      for (let i = 0; i < ciclo.length - 1; i++) {
        const clave = `${ciclo[i]}->${ciclo[i + 1]}`
        for (const imp of aristasArchivos.get(clave) ?? []) {
          detalles.push(`  ${imp}`)
        }
      }
      mensajes.push(`Ciclo de módulos: ${ciclo.join(' -> ')}\n${detalles.join('\n')}`)
    }
  }
  return mensajes
}

describe('Arquitectura sin ciclos', () => {
  it('detecta un ciclo de 2 archivos en un caso sintético', () => {
    const fuentes = new Map([
      ['lib/a/uno.ts', "import { dos } from '@/lib/b/dos'\nexport const uno = dos"],
      ['lib/b/dos.ts', "import { uno } from '../a/uno'\nexport const dos = uno"],
    ])
    expect(detectarCiclosArchivos(fuentes).length).toBe(1)
    expect(detectarCiclosModulos(fuentes).length).toBe(1)
  })

  it('detecta un ciclo de 3 archivos en un caso sintético', () => {
    const fuentes = new Map([
      ['lib/a/uno.ts', "import { dos } from './dos'\nexport const uno = dos"],
      ['lib/a/dos.ts', "import { tres } from '@/lib/a/tres'\nexport const dos = tres"],
      ['lib/a/tres.ts', "export { uno } from './uno'\nexport const tres = 1"],
    ])
    expect(detectarCiclosArchivos(fuentes).length).toBe(1)
  })

  it('detecta un ciclo formado solo por import type y/o import() dinámico', () => {
    const fuentes = new Map([
      ['lib/a/tipo.ts', "import type { B } from '@/lib/b/tipo'\nexport type A = { b?: B }"],
      ['lib/b/tipo.ts', "import type { A } from '../a/tipo'\nexport type B = { a?: A }"],
    ])
    expect(detectarCiclosArchivos(fuentes).length).toBe(1)
    expect(detectarCiclosModulos(fuentes).length).toBe(1)

    const dinamico = new Map([
      ['lib/a/dyn.ts', "export async function f() { return import('@/lib/b/dyn') }"],
      ['lib/b/dyn.ts', "export * from '../a/dyn'"],
    ])
    expect(detectarCiclosArchivos(dinamico).length).toBe(1)
  })

  it('no marca una cadena sin vuelta', () => {
    const fuentes = new Map([
      ['app/page.tsx', "import { c } from '@/components/c'\nexport default c"],
      ['components/c.tsx', "import { a } from '@/lib/a/uno'\nexport const c = a"],
      ['lib/a/uno.ts', "import { b } from '@/lib/b/dos'\nexport const a = b"],
      ['lib/b/dos.ts', 'export const b = 1'],
    ])
    expect(detectarCiclosArchivos(fuentes)).toEqual([])
    expect(detectarCiclosModulos(fuentes)).toEqual([])
  })

  it('Regla A: no hay ciclos entre archivos de app/, components/ y lib/', () => {
    const fuentes = new Map<string, string>()
    for (const dir of DIRECTORIOS) {
      for (const ruta of listarArchivos(dir)) {
        fuentes.set(ruta, readFileSync(path.join(RAIZ, ruta), 'utf8'))
      }
    }
    expect(detectarCiclosArchivos(fuentes)).toEqual([])
  })

  it('Regla B: no hay ciclos entre módulos de lib/', () => {
    const fuentes = new Map<string, string>()
    for (const ruta of listarArchivos('lib')) {
      fuentes.set(ruta, readFileSync(path.join(RAIZ, ruta), 'utf8'))
    }
    expect(detectarCiclosModulos(fuentes)).toEqual([])
  })
})
