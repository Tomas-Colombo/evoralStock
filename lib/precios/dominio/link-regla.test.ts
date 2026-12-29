import { describe, expect, it } from 'vitest'
import { avisoReglaPedida, hrefRegla } from './link-regla'

describe('hrefRegla', () => {
  it('lleva la regla, el ancla y la vista de origen con sus filtros', () => {
    const url = new URL(hrefRegla('r-1', '/precios?gq=remera&gpage=2#ganancia'), 'http://localhost')
    expect(url.pathname).toBe('/precios/reglas')
    expect(url.searchParams.get('regla')).toBe('r-1')
    expect(url.searchParams.get('from')).toBe('/precios?gq=remera&gpage=2#ganancia')
    expect(url.hash).toBe('#regla-r-1')
  })
})

describe('avisoReglaPedida', () => {
  it('sin regla pedida o con la regla a la vista no avisa', () => {
    expect(avisoReglaPedida({ idRegla: null, idsVisibles: [], hayFiltro: false })).toBeNull()
    expect(avisoReglaPedida({ idRegla: 'r-1', idsVisibles: ['r-1'], hayFiltro: true })).toBeNull()
  })

  it('REQ-NR-04 N2: regla que no está en la lista', () => {
    expect(avisoReglaPedida({ idRegla: 'r-1', idsVisibles: ['r-2'], hayFiltro: false })).toBe(
      'Esa regla ya no está activa o no la podés ver.',
    )
  })

  it('REQ-NR-04 N3: con filtros no dice que la regla dejó de existir', () => {
    expect(avisoReglaPedida({ idRegla: 'r-1', idsVisibles: [], hayFiltro: true })).toBe(
      'Esa regla no aparece con los filtros elegidos.',
    )
  })
})
