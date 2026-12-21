/**
 * Escapa comodines de LIKE/ILIKE (`\`, `%`, `_`) en ese orden para que
 * entradas como `"%%%"` o `"___"` busquen esos caracteres literales y no
 * matcheen toda la tabla.
 */
export function escaparPatronLike(texto: string): string {
  return texto.replace(/[\\%_]/g, (c) => `\\${c}`)
}
