import { describe, expect, it } from 'vitest'
import { nombrePropio } from './nombrePropio'

describe('nombrePropio', () => {
  it('convierte todo mayúsculas y todo minúsculas a nombre propio', () => {
    expect(nombrePropio('MARÍA JOSÉ')).toBe('María José')
    expect(nombrePropio('juan pablo')).toBe('Juan Pablo')
  })

  it('normaliza mezcla de mayúsculas y minúsculas', () => {
    expect(nombrePropio('mArÍa dEl cArMeN')).toBe('María Del Carmen')
  })

  it('recorta extremos y colapsa espacios múltiples', () => {
    expect(nombrePropio('   ana    lucía   ')).toBe('Ana Lucía')
  })

  it('respeta tildes y ñ', () => {
    expect(nombrePropio('ñáñez pérez')).toBe('Ñáñez Pérez')
    expect(nombrePropio('ÍAÑEZ')).toBe('Íañez')
  })

  it('capitaliza después de guion y apóstrofo (recto y tipográfico)', () => {
    expect(nombrePropio('pérez-gil')).toBe('Pérez-Gil')
    expect(nombrePropio("o'connor")).toBe("O'Connor")
    expect(nombrePropio('o\u2019connor')).toBe('O\u2019Connor')
    expect(nombrePropio("d'alessandro-ñáñez")).toBe("D'Alessandro-Ñáñez")
  })

  it('devuelve cadena vacía si está vacío o solo tiene espacios', () => {
    expect(nombrePropio('')).toBe('')
    expect(nombrePropio('   \t\n  ')).toBe('')
  })
})
