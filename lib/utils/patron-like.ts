/**
 * Escapa comodines de LIKE/ILIKE (`\`, `%`, `_`) en ese orden para que
 * entradas como `"%%%"` o `"___"` busquen esos caracteres literales y no
 * matcheen toda la tabla.
 */
export function escaparPatronLike(texto: string): string {
  return texto.replace(/[\\%_]/g, (c) => `\\${c}`)
}

/**
 * Filtro "alguna de estas columnas contiene el texto" para `.or()` de PostgREST.
 * Es la única forma de armar un `ilike` dentro de `.or()`: el texto va entre
 * comillas porque, sin ellas, una coma o un paréntesis tipeados cortan el filtro
 * y la búsqueda falla.
 */
export function filtroOrContiene(columnas: readonly string[], texto: string): string {
  const patron = `%${escaparPatronLike(texto.trim())}%`.replace(/[\\"]/g, (c) => `\\${c}`)
  return columnas.map((c) => `${c}.ilike."${patron}"`).join(',')
}
