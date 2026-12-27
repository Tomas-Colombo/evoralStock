import { describe, expect, it } from 'vitest'
import { escaparPatronLike, filtroOrContiene } from './patron-like'

describe('escaparPatronLike', () => {
  it('escapa porcentajes para que %%% no matchee todo', () => {
    expect(escaparPatronLike('%%%')).toBe('\\%\\%\\%')
  })

  it('escapa guiones bajos', () => {
    expect(escaparPatronLike('a_b')).toBe('a\\_b')
  })

  it('escapa barras invertidas antes que % y _', () => {
    expect(escaparPatronLike('a\\%_b')).toBe('a\\\\\\%\\_b')
  })

  it('escapa los comodines de LIKE y la barra invertida', () => {
    expect(escaparPatronLike('50%_off\\x')).toBe('50\\%\\_off\\\\x')
  })

  it('deja intacto un nombre normal', () => {
    expect(escaparPatronLike('Ana Pérez')).toBe('Ana Pérez')
  })

  it('no toca el texto sin comodines', () => {
    expect(escaparPatronLike('Remera lisa, negra (M)')).toBe('Remera lisa, negra (M)')
  })
})

describe('filtroOrContiene', () => {
  it('busca en todas las columnas, con comas y paréntesis como texto', () => {
    expect(filtroOrContiene(['nombre', 'cuit'], ' Pérez, Juan (h) ')).toBe(
      'nombre.ilike."%Pérez, Juan (h)%",cuit.ilike."%Pérez, Juan (h)%"',
    )
  })

  it('escapa comillas y duplica las barras del escape de LIKE', () => {
    expect(filtroOrContiene(['n'], 'a"b')).toBe('n.ilike."%a\\"b%"')
    expect(filtroOrContiene(['n'], '50%')).toBe('n.ilike."%50\\\\%%"')
  })
})
