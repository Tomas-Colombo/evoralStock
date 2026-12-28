import 'server-only'
import { errorDeRpc } from '@/lib/dal/errors'
import { createServerClient } from '@/lib/dal/supabase'
import type { TipoValorRegla } from '@/lib/types/precios'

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
