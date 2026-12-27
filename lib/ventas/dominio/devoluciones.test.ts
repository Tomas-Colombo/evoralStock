import { describe, expect, it } from 'vitest'
import { resolverTipoMovimiento } from './devoluciones'

describe('resolverTipoMovimiento', () => {
  it('acepta los dos tipos de movimiento', () => {
    expect(resolverTipoMovimiento('devolucion')).toBe('devolucion')
    expect(resolverTipoMovimiento('cambio')).toBe('cambio')
  })

  it('muestra todo sin filtro o con un valor desconocido', () => {
    expect(resolverTipoMovimiento(undefined)).toBe('todos')
    expect(resolverTipoMovimiento('')).toBe('todos')
    expect(resolverTipoMovimiento('otro')).toBe('todos')
  })
})
