/** Los dos rollos térmicos que se venden. La base valida la misma lista (00186). */
export const ANCHOS_TICKET_MM = [58, 80] as const

export type AnchoTicketMm = (typeof ANCHOS_TICKET_MM)[number]

export const ANCHO_TICKET_DEFECTO: AnchoTicketMm = 80

/** Lo guardado en `configuracion`, o 80 si la tienda todavía no eligió. */
export function resolverAnchoTicket(valor: unknown): AnchoTicketMm {
  return ANCHOS_TICKET_MM.find((a) => a === valor) ?? ANCHO_TICKET_DEFECTO
}
