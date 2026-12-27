import { describe, expect, it } from 'vitest'
import { nombreCliente } from './clientes'

describe('nombreCliente', () => {
  it('sin cliente devuelve Mostrador', () => {
    expect(nombreCliente(null)).toBe('Mostrador')
    expect(nombreCliente(undefined)).toBe('Mostrador')
  })

  it('usa el nombre completo que arma la DB', () => {
    expect(nombreCliente({ nombre: 'Juan', nombre_completo: 'Juan Pérez' })).toBe('Juan Pérez')
  })

  it('cae al nombre cuando no vino el nombre completo', () => {
    // Pasa en los selects que no piden `nombre_completo` — mejor mostrar el
    // nombre que un string vacío.
    expect(nombreCliente({ nombre: 'Juan Pérez' })).toBe('Juan Pérez')
    expect(nombreCliente({ nombre: 'Juan', nombre_completo: null })).toBe('Juan')
  })

  it('cae al nombre si el nombre completo vino en blanco', () => {
    expect(nombreCliente({ nombre: 'Juan', nombre_completo: '   ' })).toBe('Juan')
  })

  it('un cliente anterior a 00058 muestra su nombre tal cual se cargó', () => {
    // apellido NULL ⇒ la columna generada es sólo el nombre.
    expect(
      nombreCliente({ nombre: 'María del Carmen Pérez', nombre_completo: 'María del Carmen Pérez' }),
    ).toBe('María del Carmen Pérez')
  })
})
