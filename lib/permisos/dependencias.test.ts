import { describe, expect, it } from 'vitest'
import { marcarPermiso, requisitosFaltantes } from './dependencias'

const TODOS = ['inventario', 'precios', 'ventas', 'gastos', 'reportes', 'revendedoras', 'ayuda']

describe('marcarPermiso', () => {
  it('tildar editar tilda ver del mismo módulo', () => {
    expect(marcarPermiso({}, { modulo: 'gastos', accion: 'editar' }, true, TODOS)).toEqual({
      gastos: ['editar', 'ver'],
    })
  })

  it('tildar un permiso específico tilda ver del módulo', () => {
    expect(marcarPermiso({}, { modulo: 'ventas', accion: 'ver_historial' }, true, TODOS)).toEqual({
      ventas: ['ver_historial', 'ver'],
    })
  })

  it('sigue la cadena entre módulos: reportes tilda ver costos y ver de inventario', () => {
    expect(marcarPermiso({}, { modulo: 'reportes', accion: 'ver' }, true, TODOS)).toEqual({
      reportes: ['ver'],
      inventario: ['ver_costos', 'ver'],
    })
  })

  it('destildar ver saca todo lo que dependía de él, también en otros módulos', () => {
    const permisos = {
      inventario: ['ver', 'crear', 'ver_costos', 'cargar_costos'],
      reportes: ['ver'],
    }
    expect(marcarPermiso(permisos, { modulo: 'inventario', accion: 'ver' }, false, TODOS)).toEqual({})
  })

  it('no exige un requisito de un módulo que el tenant no tiene', () => {
    expect(marcarPermiso({}, { modulo: 'reportes', accion: 'ver' }, true, ['reportes'])).toEqual({
      reportes: ['ver'],
    })
  })

  it('las acciones del portal de revendedoras no exigen ver', () => {
    expect(
      marcarPermiso({}, { modulo: 'revendedoras', accion: 'vender' }, true, TODOS),
    ).toEqual({ revendedoras: ['vender'] })
  })
})

describe('requisitosFaltantes', () => {
  it('detecta crear sin ver', () => {
    expect(requisitosFaltantes({ gastos: ['crear'] }, TODOS)).toEqual([
      { si: { modulo: 'gastos', accion: 'crear' }, falta: { modulo: 'gastos', accion: 'ver' } },
    ])
  })

  it('un rol completo no tiene faltantes', () => {
    const completo = {
      inventario: ['ver', 'crear', 'ver_costos', 'cargar_costos'],
      reportes: ['ver'],
      ventas: ['ver', 'ver_historial'],
      ayuda: ['consultar'],
    }
    expect(requisitosFaltantes(completo, TODOS)).toEqual([])
  })
})
