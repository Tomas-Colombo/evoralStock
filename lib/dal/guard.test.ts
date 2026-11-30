import { describe, expect, it } from 'vitest'
import { puedeVerHistorialVentas } from './guard'
import type { Session } from './session'

function mockSession(permisos: Record<string, string[]>, modulos = ['ventas']): Session {
  return {
    tenantId: 't-1',
    rolId: 'r-1',
    rolNombre: 'Vendedor',
    modulosHabilitados: modulos,
    permisos,
  } as unknown as Session
}

describe('puedeVerHistorialVentas', () => {
  it('retorna true si tiene módulo ventas habilitado y permiso ver_historial', () => {
    expect(puedeVerHistorialVentas(mockSession({ ventas: ['ver', 'ver_historial'] }))).toBe(true)
  })

  it('retorna false si solo tiene ventas.ver y ventas.crear sin ver_historial', () => {
    expect(puedeVerHistorialVentas(mockSession({ ventas: ['ver', 'crear'] }))).toBe(false)
  })

  it('retorna false si tiene el permiso pero el módulo ventas está deshabilitado', () => {
    expect(puedeVerHistorialVentas(mockSession({ ventas: ['ver', 'ver_historial'] }, []))).toBe(false)
  })
})
