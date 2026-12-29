export function anclaRegla(idRegla: string): string {
  return `regla-${idRegla}`
}

export function hrefRegla(idRegla: string, from: string): string {
  const params = new URLSearchParams({ regla: idRegla, from })
  return `/precios/reglas?${params.toString()}#${anclaRegla(idRegla)}`
}

export function avisoReglaPedida(opts: {
  idRegla: string | null
  idsVisibles: string[]
  hayFiltro: boolean
}): string | null {
  if (!opts.idRegla || opts.idsVisibles.includes(opts.idRegla)) return null
  return opts.hayFiltro
    ? 'Esa regla no aparece con los filtros elegidos.'
    : 'Esa regla ya no está activa o no la podés ver.'
}
