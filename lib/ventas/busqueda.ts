/**
 * Escapa comodines de LIKE/ILIKE (`\`, `%`, `_`) en ese orden para que
 * entradas como `"%%%"` o `"___"` busquen esos caracteres literales y no
 * matcheen toda la tabla.
 */
export function escaparPatronIlike(texto: string): string {
  return texto
    .replace(/\\/g, '\\\\')
    .replace(/%/g, '\\%')
    .replace(/_/g, '\\_')
}
