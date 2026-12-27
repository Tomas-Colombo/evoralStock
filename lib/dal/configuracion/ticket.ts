import 'server-only'
import { createServerClient } from '@/lib/dal/supabase'
import { errorDeRpc } from '@/lib/dal/errors'
import { resolverAnchoTicket, type AnchoTicketMm } from '@/lib/configuracion/dominio/ancho-ticket'

/** Ancho del rollo del ticket de venta. Lo lee quien vende, no sólo quien configura. */
export async function getAnchoTicket(): Promise<AnchoTicketMm> {
  const supabase = await createServerClient()
  const { data, error } = await supabase
    .from('configuracion')
    .select('valor')
    .eq('seccion', 'ventas')
    .eq('clave', 'ticket_ancho_mm')
    .maybeSingle()
  if (error) throw new Error(`getAnchoTicket: ${error.message}`)
  return resolverAnchoTicket(data?.valor)
}

export async function spSetAnchoTicket(anchoMm: AnchoTicketMm): Promise<void> {
  const supabase = await createServerClient()
  const { error } = await supabase.rpc('sp_set_ticket_ancho_mm', { p_ancho_mm: anchoMm })
  if (error) throw new Error(errorDeRpc('sp_set_ticket_ancho_mm', error))
}
