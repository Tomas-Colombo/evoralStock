import { describe, expect, it } from 'vitest'
import { escaparPatronIlike } from './busqueda'

describe('escaparPatronIlike', () => {
  it('escapa porcentajes para que %%% no matchee todo', () => {
    expect(escaparPatronIlike('%%%')).toBe('\\%\\%\\%')
  })

  it('escapa guiones bajos', () => {
    expect(escaparPatronIlike('a_b')).toBe('a\\_b')
  })

  it('escapa barras invertidas antes que % y _', () => {
    expect(escaparPatronIlike('a\\%_b')).toBe('a\\\\\\%\\_b')
  })

  it('deja intacto un nombre normal', () => {
    expect(escaparPatronIlike('Ana Pérez')).toBe('Ana Pérez')
  })
})
