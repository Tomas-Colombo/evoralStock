import {
  ALCANCE_LABEL,
  TIPO_REGLA_LABEL,
  type AlcanceRegla,
  type TipoRegla,
} from '@/lib/types/precios'

const ALCANCES: AlcanceRegla[] = ['global', 'categoria', 'proveedor', 'producto']
const TIPOS: TipoRegla[] = ['margen', 'descuento', 'recargo']

export const OPCIONES_FILTRO_ALCANCE: { value: AlcanceRegla | ''; label: string }[] = [
  { value: '', label: 'Todos los alcances' },
  ...ALCANCES.map((a) => ({ value: a, label: ALCANCE_LABEL[a] })),
]

/** Sin `precios.ver_margenes` la RLS oculta los márgenes: ofrecerlos daría siempre vacío. */
export function opcionesFiltroTipo(
  puedeVerMargenes: boolean,
): { value: TipoRegla | ''; label: string }[] {
  return [
    { value: '', label: 'Todos los tipos' },
    ...TIPOS.filter((t) => puedeVerMargenes || t !== 'margen').map((t) => ({
      value: t,
      label: TIPO_REGLA_LABEL[t],
    })),
  ]
}

export function parsearFiltroAlcance(valor?: string): AlcanceRegla | undefined {
  return ALCANCES.find((a) => a === valor)
}

export function parsearFiltroTipo(
  valor: string | undefined,
  puedeVerMargenes: boolean,
): TipoRegla | undefined {
  return TIPOS.find((t) => t === valor && (puedeVerMargenes || t !== 'margen'))
}
