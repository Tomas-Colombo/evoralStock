import { describe, expect, it } from 'vitest'
import { OPCIONES_FILTRO_ESTADO, resolverFiltroEstado } from './estado'

describe('resolverFiltroEstado', () => {
  it.each([undefined, null, '', 'cualquiera', 'Anuladas'])(
    'con %j oculta las anuladas',
    (param) => {
      expect(resolverFiltroEstado(param)).toEqual({ filtro: 'registradas', estado: 'registrada' })
    },
  )

  it('muestra solo las anuladas o todas cuando se piden', () => {
    expect(resolverFiltroEstado('anuladas')).toEqual({ filtro: 'anuladas', estado: 'anulada' })
    expect(resolverFiltroEstado('todas')).toEqual({ filtro: 'todas', estado: undefined })
  })

  it('cada opción del desplegable se resuelve a sí misma', () => {
    for (const { value } of OPCIONES_FILTRO_ESTADO) {
      expect(resolverFiltroEstado(value).filtro).toBe(value)
    }
  })
})
