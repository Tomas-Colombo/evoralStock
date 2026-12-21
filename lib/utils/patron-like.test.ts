import { describe, expect, it } from 'vitest'
import { escaparPatronLike } from './patron-like'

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
