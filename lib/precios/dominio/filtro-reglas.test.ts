import { describe, expect, it } from 'vitest'
import {
  OPCIONES_FILTRO_ALCANCE,
  opcionesFiltroTipo,
  parsearFiltroAlcance,
  parsearFiltroTipo,
} from './filtro-reglas'

describe('filtros de reglas', () => {
  it('aceptan cada opción ofrecida', () => {
    for (const { value } of OPCIONES_FILTRO_ALCANCE.filter((o) => o.value !== '')) {
      expect(parsearFiltroAlcance(value)).toBe(value)
    }
    for (const { value } of opcionesFiltroTipo(true).filter((o) => o.value !== '')) {
      expect(parsearFiltroTipo(value, true)).toBe(value)
    }
  })

  it('sin valor o con uno desconocido no filtran', () => {
    for (const valor of [undefined, '', 'toString']) {
      expect(parsearFiltroAlcance(valor)).toBeUndefined()
      expect(parsearFiltroTipo(valor, true)).toBeUndefined()
    }
  })

  it('sin permiso para ver márgenes no se ofrece ni se acepta Margen', () => {
    expect(opcionesFiltroTipo(false).map((o) => o.value)).toEqual(['', 'descuento', 'recargo'])
    expect(parsearFiltroTipo('margen', false)).toBeUndefined()
  })
})
