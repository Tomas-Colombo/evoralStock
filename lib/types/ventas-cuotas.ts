/**
 * Tipos de cuotas financiadas e incobrables, separados de `lib/types/ventas.ts`
 * para mantener cada archivo dentro del límite de líneas.
 */

import type { ClienteRow, CuotaFinanciadaRow } from './ventas'

/** Una cuota como la ve el panel de control: con su cliente y su venta. */
export type CuotaListada = CuotaFinanciadaRow & {
  cliente: Pick<ClienteRow, 'id_cliente' | 'nombre' | 'apellido' | 'nombre_completo' | 'telefono'> | null
  venta: { id_venta: string; fecha: string; total: number } | null
}

/** Lo que la UI manda para financiar una venta. */
export interface FinanciacionInput {
  cuotas: number
  /** ISO `YYYY-MM-DD`. Las siguientes van mes a mes desde acá. */
  primer_vencimiento: string
}

/**
 * Una línea del reparto del costo no cubierto. Es una ATRIBUCIÓN proporcional
 * al costo, no un hecho: la plata es fungible y no hay tal cosa como "esta
 * cuota pagó un artículo y no el otro".
 */
export interface LineaCostoNoCubierto {
  id_detalle_venta: string
  producto_nombre: string | null
  producto_sku: string | null
  tipo_ingreso_snapshot: string
  id_proveedor: string | null
  proveedor_nombre: string | null
  costo_linea: number
  costo_cubierto: number
  costo_no_cubierto: number
  /** Excluida de rendición ⇒ no se le paga al proveedor: no sale del bolsillo. */
  excluida_rendicion: boolean
  rendida: boolean
}

/** Respuesta de `sp_perdida_incobrable_venta`. */
export interface PerdidaIncobrable {
  /** Lo que no se cobró de las cuotas marcadas incobrables. */
  monto_adeudado: number
  total_cobrado: number
  costo_total: number
  /** `max(0, costo_total − total_cobrado)`: plata que hay que poner. */
  costo_no_cubierto: number
  detalle: LineaCostoNoCubierto[]
}

// ─── Filtros del panel de cuotas ─────────────────────────────────────

/** Los recortes que ofrece el panel de control. */
export type FiltroEstadoCuotas =
  | 'todas'
  | 'con_deuda'
  | 'vencidas'
  | 'vence_este_mes'
  | 'parciales'
  | 'pagadas'
  | 'incobrables'

export type OrdenCuotas =
  | 'vencimiento_asc'
  | 'vencimiento_desc'
  | 'apellido_asc'
  | 'monto_desc'

export const FILTRO_ESTADO_CUOTAS_LABEL: Record<FiltroEstadoCuotas, string> = {
  todas: 'Todas',
  con_deuda: 'Con deuda',
  vencidas: 'Vencidas',
  vence_este_mes: 'Vence este mes',
  parciales: 'Parciales',
  pagadas: 'Pagadas',
  incobrables: 'Incobrables',
}

export const ORDEN_CUOTAS_LABEL: Record<OrdenCuotas, string> = {
  vencimiento_asc: 'Vencimiento (más próximo)',
  vencimiento_desc: 'Vencimiento (más lejano)',
  apellido_asc: 'Apellido (A-Z)',
  monto_desc: 'Monto adeudado',
}

/**
 * Resultado de `sp_marcar_cuota_incobrable`. Da por perdida la cuota elegida
 * Y todas las POSTERIORES del mismo plan que sigan abiertas: si el cliente no
 * pagó la 3, la 4 no se va a cobrar sola.
 */
export interface ResultadoIncobrable {
  cuotas_afectadas: number
  monto_total: number
  desde: number
  hasta: number
}
