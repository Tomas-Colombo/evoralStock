const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Id que viene de la URL. Uno mal formado se ignora: en la base sería un error 500. */
export function idDeUrl(valor: string | undefined): string | undefined {
  return valor && UUID.test(valor) ? valor : undefined
}
