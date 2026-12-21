import { describe, expect, it } from 'vitest'
import { parsearEstadoActivo } from './estadoActivo'

describe('parsearEstadoActivo', () => {
  it('acepta los valores válidos "activos", "baja" y "todos"', () => {
    expect(parsearEstadoActivo('activos')).toBe('activos')
    expect(parsearEstadoActivo('baja')).toBe('baja')
    expect(parsearEstadoActivo('todos')).toBe('todos')
  })

  it('vuelve a "activos" si el parámetro falta o es inválido', () => {
    expect(parsearEstadoActivo()).toBe('activos')
    expect(parsearEstadoActivo(undefined)).toBe('activos')
    expect(parsearEstadoActivo(null)).toBe('activos')
    expect(parsearEstadoActivo('')).toBe('activos')
    expect(parsearEstadoActivo('inactivo')).toBe('activos')
  })
})
