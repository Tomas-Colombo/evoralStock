export const MOTIVOS_PRECIO = [
  'sin-precio',
  'regla-vencio',
  'regla-empezo',
  'cambio',
  'bajo-costo',
  'sin-regla',
] as const

export type MotivoPrecio = (typeof MOTIVOS_PRECIO)[number]
export type TipoEstadoPrecio = 'pendiente' | 'aviso' | 'nada'

export const ETIQUETAS_MOTIVO_PRECIO: Record<MotivoPrecio, string> = {
  'sin-precio': 'Sin precio',
  'regla-vencio': 'Regla que venció',
  'regla-empezo': 'Regla que empezó',
  cambio: 'Cambio sin aplicar',
  'bajo-costo': 'Precio menor al costo',
  'sin-regla': 'Sin regla',
}

export const OPCIONES_FILTRO_CONTROL = [
  { value: 'pendientes', label: 'Pendientes', requiereComparar: false },
  { value: 'sin-precio', label: 'Sin precio', requiereComparar: false },
  { value: 'regla-vencio', label: 'Regla que venció', requiereComparar: true },
  { value: 'regla-empezo', label: 'Regla que empezó', requiereComparar: true },
  { value: 'cambio', label: 'Cambio sin aplicar', requiereComparar: false },
  { value: 'regla-no-aplicada', label: 'Regla no aplicada', requiereComparar: true },
  { value: 'avisos', label: 'Avisos', requiereComparar: true },
  { value: 'bajo-costo', label: 'Precio menor al costo', requiereComparar: true },
  { value: 'sin-regla', label: 'Sin regla', requiereComparar: true },
  { value: 'todos', label: 'Todos', requiereComparar: false },
] as const

export type FiltroControlPrecios = (typeof OPCIONES_FILTRO_CONTROL)[number]['value']

export function etiquetaMotivoPrecio(motivo: MotivoPrecio | string | null | undefined): string {
  if (!motivo) return 'Al día'
  return ETIQUETAS_MOTIVO_PRECIO[motivo as MotivoPrecio] ?? motivo
}

export function opcionesFiltroControlPermitidas(permisos: {
  puedeVerCostos: boolean
  puedeVerMargenes: boolean
}) {
  const puedeComparar = permisos.puedeVerCostos && permisos.puedeVerMargenes
  return OPCIONES_FILTRO_CONTROL.filter((o) => !o.requiereComparar || puedeComparar)
}

export function resolverFiltroControl(
  valor: string | undefined,
  opts: {
    puedeVerCostos: boolean
    puedeVerMargenes: boolean
    tieneRegla: boolean
  },
): FiltroControlPrecios {
  const defecto: FiltroControlPrecios = opts.tieneRegla ? 'todos' : 'pendientes'
  if (!valor) return defecto
  const opcion = OPCIONES_FILTRO_CONTROL.find((o) => o.value === valor)
  if (!opcion) return defecto
  const puedeComparar = opts.puedeVerCostos && opts.puedeVerMargenes
  if (opcion.requiereComparar && !puedeComparar) return defecto
  return opcion.value
}
