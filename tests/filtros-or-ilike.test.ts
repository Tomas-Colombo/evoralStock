/**
 * Un `ilike` dentro de `.or()` se arma solo con `filtroOrContiene`.
 *
 * Había cuatro copias escritas a mano con el texto del usuario sin comillas:
 * en Clientes y Cuotas, tipear una coma o un paréntesis rompía la búsqueda.
 */
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const PERMITIDO = 'lib/utils/patron-like.ts'

describe('búsquedas por texto en PostgREST', () => {
  it('nadie arma `columna.ilike.…` a mano', () => {
    const copias = (readdirSync(path.join(process.cwd(), 'lib'), { recursive: true }) as string[])
      .map((f) => `lib/${f.replace(/\\/g, '/')}`)
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && f !== PERMITIDO)
      .filter((f) => /\w\.ilike\./.test(readFileSync(path.join(process.cwd(), f), 'utf8')))
    expect(copias).toEqual([])
  })
})
