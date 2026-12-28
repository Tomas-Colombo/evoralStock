export const OPCIONES_FILTRO_PRECIO = [
  { value: '', label: 'Todos los precios' },
  { value: 'desactualizado', label: 'Precios desactualizados' },
  { value: 'sin_precio', label: 'Sin precio de venta' },
] as const

export type FiltroPrecio = (typeof OPCIONES_FILTRO_PRECIO)[number]['value']

export function parsearFiltroPrecio(valor?: string): FiltroPrecio {
  return OPCIONES_FILTRO_PRECIO.find((o) => o.value === valor)?.value ?? ''
}
