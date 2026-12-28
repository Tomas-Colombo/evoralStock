import { describe, expect, it } from 'vitest'
import {
  etiquetaMotivoPrecio,
  opcionesFiltroControlPermitidas,
  resolverFiltroControl,
} from './motivo-precio'

describe('motivo-precio', () => {
  it('N5: filtro inválido o sin permiso cae al valor por defecto', () => {
    expect(
      resolverFiltroControl('invalido', {
        puedeVerCostos: true,
        puedeVerMargenes: true,
        tieneRegla: false,
      }),
    ).toBe('pendientes')

    expect(
      resolverFiltroControl(undefined, {
        puedeVerCostos: true,
        puedeVerMargenes: true,
        tieneRegla: true,
      }),
    ).toBe('todos')

    expect(
      resolverFiltroControl('regla-no-aplicada', {
        puedeVerCostos: false,
        puedeVerMargenes: true,
        tieneRegla: false,
      }),
    ).toBe('pendientes')

    expect(
      resolverFiltroControl('bajo-costo', {
        puedeVerCostos: true,
        puedeVerMargenes: false,
        tieneRegla: false,
      }),
    ).toBe('pendientes')
  })

  it('oculta filtros que revelan costo o regla sin permisos de comparación', () => {
    const sinPermiso = opcionesFiltroControlPermitidas({
      puedeVerCostos: false,
      puedeVerMargenes: true,
    }).map((o) => o.value)
    expect(sinPermiso).toEqual(['pendientes', 'sin-precio', 'cambio', 'todos'])
  })

  it('devuelve etiquetas legibles para cada motivo', () => {
    expect(etiquetaMotivoPrecio('sin-precio')).toBe('Sin precio')
    expect(etiquetaMotivoPrecio('regla-vencio')).toBe('Regla que venció')
    expect(etiquetaMotivoPrecio('regla-empezo')).toBe('Regla que empezó')
    expect(etiquetaMotivoPrecio('cambio')).toBe('Cambio sin aplicar')
    expect(etiquetaMotivoPrecio('bajo-costo')).toBe('Precio menor al costo')
    expect(etiquetaMotivoPrecio('sin-regla')).toBe('Sin regla')
    expect(etiquetaMotivoPrecio(null)).toBe('Al día')
  })
})
