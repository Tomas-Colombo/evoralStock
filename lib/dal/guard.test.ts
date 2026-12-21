import { describe, expect, it } from 'vitest'
import type { Session } from './session'
import { puedeCorregirCostos, puedeVerHistorialVentas, puedeVerProveedores } from './guard'

function makeSession(
  permisos: Record<string, string[]>,
  modulosHabilitados: string[] = ['inventario', 'consignaciones', 'rendiciones'],
): Session {
  return {
    user: { id: 'u-1', email: 'test@example.com' },
    tenantId: 't-1',
    rolId: 'r-1',
    rolNombre: 'Empleado',
    permisos,
    modulosHabilitados,
    subdominioOk: true,
    idRevendedora: null,
    marca: { nombre: 'Tienda', logoUrl: null },
  }
}

describe('puedeVerProveedores', () => {
  it('devuelve false si solo tiene inventario.ver', () => {
    expect(puedeVerProveedores(makeSession({ inventario: ['ver'] }))).toBe(false)
  })

  it('devuelve true si tiene inventario.ver_proveedores', () => {
    expect(puedeVerProveedores(makeSession({ inventario: ['ver', 'ver_proveedores'] }))).toBe(true)
  })

  it('devuelve true si tiene consignaciones.ver aunque no tenga inventario.ver_proveedores', () => {
    expect(puedeVerProveedores(makeSession({ consignaciones: ['ver'] }))).toBe(true)
  })

  it('devuelve true si tiene rendiciones.ver aunque no tenga inventario.ver_proveedores', () => {
    expect(puedeVerProveedores(makeSession({ rendiciones: ['ver'] }))).toBe(true)
  })

  it('devuelve false si el módulo del permiso no está habilitado para el tenant', () => {
    expect(
      puedeVerProveedores(makeSession({ consignaciones: ['ver'] }, ['inventario'])),
    ).toBe(false)
  })
})

describe('puedeVerHistorialVentas', () => {
  it('devuelve true si tiene ventas.ver_historial', () => {
    expect(
      puedeVerHistorialVentas(makeSession({ ventas: ['ver', 'ver_historial'] }, ['ventas'])),
    ).toBe(true)
  })

  it('devuelve false si solo tiene ventas.ver y ventas.crear', () => {
    expect(puedeVerHistorialVentas(makeSession({ ventas: ['ver', 'crear'] }, ['ventas']))).toBe(
      false,
    )
  })

  it('devuelve false si el módulo ventas no está habilitado para el tenant', () => {
    expect(puedeVerHistorialVentas(makeSession({ ventas: ['ver', 'ver_historial'] }, []))).toBe(
      false,
    )
  })
})

describe('puedeCorregirCostos', () => {
  const TODOS = ['crear', 'cargar_costos', 'ver_costos']

  it('devuelve true con los tres permisos que exige la corrección', () => {
    expect(puedeCorregirCostos(makeSession({ inventario: TODOS }))).toBe(true)
  })

  it.each(TODOS)('devuelve false si falta inventario.%s', (falta) => {
    expect(
      puedeCorregirCostos(makeSession({ inventario: TODOS.filter((a) => a !== falta) })),
    ).toBe(false)
  })
})
