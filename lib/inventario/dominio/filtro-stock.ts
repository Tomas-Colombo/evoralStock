/**
 * Filtro "Stock y precio" del listado de Inventario: lo que pide atención en un
 * producto. Es una sola lista porque "sin stock" y "en stock hace N días" se
 * excluyen entre sí. Reportes enlaza con `?stock=sin_precio`.
 */
export const OPCIONES_FILTRO_STOCK = [
  { value: '', label: 'Todo el stock' },
  { value: 'sin_precio', label: 'Sin precio de venta' },
  { value: 'sin', label: 'Sin stock' },
  { value: '30', label: 'En stock hace 30 días o más' },
  { value: '90', label: 'En stock hace 90 días o más' },
  { value: '150', label: 'En stock hace 150 días o más' },
  { value: '365', label: 'En stock hace 1 año o más' },
] as const

export type FiltroStock = (typeof OPCIONES_FILTRO_STOCK)[number]['value']

/** Un valor desconocido en la URL se ignora. */
export function parsearFiltroStock(valor?: string): FiltroStock {
  return OPCIONES_FILTRO_STOCK.find((o) => o.value === valor)?.value ?? ''
}

export function criterioStock(filtro: FiltroStock): {
  sinStock: boolean
  sinPrecio: boolean
  diasMinimos: number | null
} {
  const dias = Number(filtro)
  return {
    sinStock: filtro === 'sin',
    sinPrecio: filtro === 'sin_precio',
    diasMinimos: dias > 0 ? dias : null,
  }
}
