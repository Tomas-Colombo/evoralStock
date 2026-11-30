import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// A custom property is resolved where it is declared. A token defined on
// :root as `var(--control)` keeps the :root value inside `.band-scope` even
// though the band remaps `--control`. That is how band text went unreadable
// three times (--text, --border-2, --control-active): every token derived
// from a remapped one must be restated inside the band.
function aliasesSinRedeclarar(css: string): string[] {
  const sinComentarios = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const inicio = sinComentarios.indexOf('.band-scope {')
  const fin = sinComentarios.indexOf('}', inicio)
  const banda = sinComentarios.slice(inicio, fin)
  const resto = sinComentarios.slice(0, inicio) + sinComentarios.slice(fin)

  const remapeados = new Set([...banda.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]))
  const faltantes = new Set<string>()
  for (const [, nombre, valor] of resto.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    // `@theme inline` utilities inline the referenced variable at the use site.
    if (nombre.startsWith('--color-')) continue
    const usaRemapeado = [...valor.matchAll(/var\((--[\w-]+)/g)].some((r) => remapeados.has(r[1]))
    if (usaRemapeado && !remapeados.has(nombre)) faltantes.add(nombre)
  }
  return [...faltantes].sort()
}

describe('.band-scope', () => {
  it('restates every token derived from a token it remaps', () => {
    const css = readFileSync(join(process.cwd(), 'app/globals.css'), 'utf8')
    expect(css).toContain('.band-scope {')
    expect(aliasesSinRedeclarar(css)).toEqual([])
  })
})
