/**
 * Normaliza un nombre propio (nombre o apellido de persona) al formato
 * "Primera Letra De Cada Palabra En Mayúscula", recortando extremos y
 * colapsando espacios múltiples con locale `es-AR`.
 *
 * Respeta tildes y `ñ`, y capitaliza después de guion y apóstrofo
 * (`"pérez-gil"` → `"Pérez-Gil"`, `"o'connor"` → `"O'Connor"`).
 */
export function nombrePropio(texto: string): string {
  const limpio = texto.trim().replace(/\s+/g, ' ').toLocaleLowerCase('es-AR')
  if (!limpio) return ''
  return limpio.replace(/(^|[\s\-'\u2019])(\p{L})/gu, (_, sep: string, letra: string) => {
    return `${sep}${letra.toLocaleUpperCase('es-AR')}`
  })
}
