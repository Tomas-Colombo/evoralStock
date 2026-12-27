import { readdirSync } from 'node:fs'
import path from 'node:path'

const RAIZ = process.cwd()
const EXTENSIONES = ['.ts', '.tsx', '/index.ts', '/index.tsx']

export function listarArchivos(dir: string): string[] {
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
