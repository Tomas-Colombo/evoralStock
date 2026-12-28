import { describe, expect, it } from 'vitest'
import { parsearFiltroPrecio } from './filtro-precio'

describe('parsearFiltroPrecio', () => {
  it('acepta solo los valores de la lista', () => {
    expect(parsearFiltroPrecio('sin_precio')).toBe('sin_precio')
    expect(parsearFiltroPrecio('desactualizado')).toBe('desactualizado')
    expect(parsearFiltroPrecio('otro')).toBe('')
    expect(parsearFiltroPrecio(undefined)).toBe('')
  })
})
