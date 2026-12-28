import 'server-only'
import { errorDeRpc } from '@/lib/dal/errors'
import { createServerClient } from '@/lib/dal/supabase'
import type { TipoValorRegla } from '@/lib/types/precios'

export const HUELLA_PRECIOS_VACIA = 'd41d8cd98f00b204e9800998ecf8427e'

export interface FilaPrevisualizacionPrecio {
  id_producto: string
  nombre: string
  precio_anterior: number | null
  precio_nuevo: number | null
  costo_nuevo: number | null
  id_regla_margen_resuelta: string | null
  estado: 'sin-permiso' | 'sin-costo' | 'sin-regla' | 'calculado'
  es_primer_precio: boolean
  cambia: boolean
  huella: string
}

export async function calcularPrecioConMargen(input: {
  costo: number
  tipoValor: TipoValorRegla
  valor: number
}): Promise<number | null> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('fn_calcular_precio_con_margen', {
    p_costo: input.costo,
    p_tipo_valor: input.tipoValor,
    p_valor: input.valor,
  })
  if (error) throw new Error(errorDeRpc('fn_calcular_precio_con_margen', error))
  return data == null ? null : Number(data)
}

export async function previsualizarPrecios(input: {
  ids?: string[]
  costos?: (number | null)[]
  simularProveedor?: boolean
  idProveedor?: string | null
  fechaIngreso?: string | null
  idIngreso?: string | null
  costosUsd?: (number | null)[]
  cotizacion?: number | null
  revaluarUsd?: boolean
}): Promise<FilaPrevisualizacionPrecio[]> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('rf_previsualizar_precios', {
    p_ids: input.ids ?? null,
    p_costos: input.costos ?? null,
    p_simular_proveedor: input.simularProveedor ?? false,
    p_id_proveedor: input.idProveedor ?? null,
    p_fecha_ingreso: input.fechaIngreso ?? null,
    p_id_ingreso: input.idIngreso ?? null,
    p_costos_usd: input.costosUsd ?? null,
    p_cotizacion: input.cotizacion ?? null,
    p_revaluar_usd: input.revaluarUsd ?? false,
  })
  if (error) throw new Error(errorDeRpc('rf_previsualizar_precios', error))
  return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
    id_producto: String(r.id_producto),
    nombre: String(r.nombre ?? ''),
    precio_anterior: r.precio_anterior == null ? null : Number(r.precio_anterior),
    precio_nuevo: r.precio_nuevo == null ? null : Number(r.precio_nuevo),
    costo_nuevo: r.costo_nuevo == null ? null : Number(r.costo_nuevo),
    id_regla_margen_resuelta: r.id_regla_margen_resuelta ? String(r.id_regla_margen_resuelta) : null,
    estado: r.estado as FilaPrevisualizacionPrecio['estado'],
    es_primer_precio: Boolean(r.es_primer_precio),
    cambia: Boolean(r.cambia),
    huella: String(r.huella ?? HUELLA_PRECIOS_VACIA),
  }))
}
