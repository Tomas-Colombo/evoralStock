import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

export const MAXIMO_LINEAS = 2

export interface CambiosDelDiff {
  agregadas: Map<string, Set<number>>
  quitadas: Set<string>
}

export function leerDiff(diff: string): CambiosDelDiff {
  const agregadas = new Map<string, Set<number>>()
  const quitadas = new Set<string>()
  let actual: Set<number> | null = null
  let enBloque = false
  let linea = 0

  for (const l of diff.split(/\r?\n/)) {
    if (l.startsWith('diff --git ')) {
      enBloque = false
      actual = null
    } else if (l.startsWith('@@')) {
      enBloque = true
      linea = Number(/\+(\d+)/.exec(l)?.[1] ?? 0)
    } else if (!enBloque) {
      if (!l.startsWith('+++ b/')) continue
      actual = new Set()
      agregadas.set(l.slice('+++ b/'.length).trimEnd(), actual)
    } else if (l.startsWith('+')) {
      actual?.add(linea++)
    } else if (l.startsWith('-')) {
      quitadas.add(l.slice(1).trim())
    }
  }
  return { agregadas, quitadas }
}

function textoDe(linea: string): string {
  return linea.replace(/^(\{?\/\*+|\*+(?!\/)|\/\/+)/, '').replace(/\*\/\}?$/, '').trim()
}

/** Líneas donde empieza un comentario tocado que supera el máximo. Mover uno viejo no cuenta. */
export function comentariosLargos(
  fuente: string,
  agregadas: Set<number>,
  quitadas: Set<string>,
): number[] {
  const largos: number[] = []
  let inicio = 0
  let lineasDeTexto = 0
  let tocado = false
  let abierto = false

  const cerrar = () => {
    if (tocado && lineasDeTexto > MAXIMO_LINEAS) largos.push(inicio)
    inicio = 0
    lineasDeTexto = 0
    tocado = false
  }

  fuente.split(/\r?\n/).forEach((cruda, i) => {
    const linea = cruda.trim()
    const abre = /^\{?\/\*/.test(linea)
    if (!abierto && !abre && !linea.startsWith('//')) return cerrar()

    if (abierto || abre) abierto = !linea.includes('*/')
    inicio ||= i + 1
    if (!textoDe(linea)) return
    lineasDeTexto++
    if (agregadas.has(i + 1) && !quitadas.has(linea)) tocado = true
  })
  cerrar()
  return largos
}

function git(args: string[]): string {
  const r = spawnSync('git', ['-c', 'core.quotepath=off', ...args], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  })
  if (r.status !== 0) throw new Error(r.stderr || `git ${args[0]} falló`)
  return r.stdout
}

function main(): number {
  const { agregadas, quitadas } = leerDiff(
    git(['diff', '--cached', '-U0', '-M', '--no-color', '--no-ext-diff', '--', '*.ts', '*.tsx', '*.mts']),
  )
  const avisos = [...agregadas].flatMap(([ruta, lineas]) =>
    comentariosLargos(git(['show', `:${ruta}`]), lineas, quitadas).map((n) => `  ${ruta}:${n}`),
  )
  if (avisos.length === 0) return 0
  console.error(
    `Comentarios nuevos o editados de más de ${MAXIMO_LINEAS} líneas:\n${avisos.join('\n')}\n` +
      'Borralos o dejá solo lo que alguien rompería sin saberlo (AGENTS.md, Conventions).',
  )
  return 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main())
}
