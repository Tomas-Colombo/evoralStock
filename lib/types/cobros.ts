/**
 * Tipos de cobranza, cuentas destino, aranceles y costos de cobro (00047, 00057).
 */

/**
 * Por dónde ENTRÓ la plata. Distinto de `FormaPago`, que es cómo se PRECIÓ la
 * venta (esa define el recargo por regla; ésta no toca el precio).
 */
export type MedioPago = 'efectivo' | 'transferencia' | 'tarjeta_debito' | 'tarjeta_credito' | 'cuenta_revendedora'
export type TipoCuentaDestino = 'efectivo' | 'banco' | 'billetera_virtual'

export const MEDIO_PAGO_LABEL: Record<MedioPago, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  tarjeta_debito: 'Tarjeta de débito',
  tarjeta_credito: 'Tarjeta de crédito',
  cuenta_revendedora: 'Cuenta revendedor',
}
export const TIPO_CUENTA_DESTINO_LABEL: Record<TipoCuentaDestino, string> = {
  efectivo: 'Efectivo',
  banco: 'Cuenta bancaria',
  billetera_virtual: 'Billetera virtual',
}

// ─── Cobranza (00047) ────────────────────────────────────────────────

export interface CuentaDestinoRow {
  id_cuenta_destino: string
  id_tenant: string
  nombre: string
  tipo: TipoCuentaDestino
  titular: string | null
  identificador: string | null
  activo: boolean
  es_predeterminada: boolean
  /** Retenciones (00057). Dependen de la situación fiscal del comercio, no
   *  del plan de cuotas: por eso viven acá y no en el tarifario. */
  ret_iva_pct: number
  ret_ganancias_pct: number
  ret_iibb_pct: number
  /** Impuesto a los débitos y créditos. Sólo si la plata toca un banco. */
  imp_deb_cred_pct: number
  created_at: string
  updated_at: string
}

// ─── Costo de cobro (00057) ──────────────────────────────────────────

/** Tarifario de un procesador para (cuenta, medio, plan de cuotas). */
export interface ArancelCobroRow {
  id_arancel_cobro: string
  id_tenant: string
  id_cuenta_destino: string
  medio: MedioPago
  /** `null` = comodín: aplica a cualquier plan de ese medio. */
  cuotas: number | null
  arancel_pct: number
  /** IVA SOBRE EL ARANCEL, no sobre la venta. */
  iva_arancel_pct: number
  dias_acreditacion: number
  vigente_desde: string
  /** `null` = vigente. Los aranceles no se borran: se cierra la vigencia. */
  vigente_hasta: string | null
  notas: string | null
  created_at: string
  updated_at: string
}

export interface ArancelCobroInsert {
  id_cuenta_destino: string
  medio: MedioPago
  cuotas?: number | null
  arancel_pct: number
  iva_arancel_pct?: number
  dias_acreditacion?: number
  vigente_desde?: string
  notas?: string | null
}

export type ConceptoRetencion = 'iva' | 'ganancias' | 'iibb' | 'imp_deb_cred'

export const CONCEPTO_RETENCION_LABEL: Record<ConceptoRetencion, string> = {
  iva: 'Retención IVA',
  ganancias: 'Retención Ganancias',
  iibb: 'Retención IIBB',
  imp_deb_cred: 'Impuesto débitos y créditos',
}

export interface RetencionAplicada {
  concepto: ConceptoRetencion
  pct: number
  monto: number
}

/**
 * Desglose del costo de un cobro, tal como lo devuelve
 * `sp_calcular_costo_cobro` y como queda persistido en `pago_venta`.
 *
 * `sin_tarifario: true` no es un error: significa que ese medio todavía no
 * tiene arancel cargado y el pago se registró con costo 0. La venta nunca se
 * bloquea por esto.
 */
export type DesgloseCosto =
  | {
      sin_tarifario: true
      costo_total: number
      neto: number
      dias_acreditacion: number
    }
  | {
      sin_tarifario: false
      id_arancel_cobro: string
      arancel_pct: number
      arancel_monto: number
      iva_arancel_pct: number
      iva_arancel_monto: number
      retenciones: RetencionAplicada[]
      costo_total: number
      neto: number
      dias_acreditacion: number
    }

/**
 * Lo que puede venir en la columna: un desglose real, o `{}` para los pagos
 * anteriores a 00057. Se mantiene aparte de `DesgloseCosto` para que el
 * narrowing por `sin_tarifario` siga funcionando en el resto del código.
 */
export type DesgloseCostoGuardado = DesgloseCosto | Record<string, never>

/** `{}` de un pago viejo → `null`. Cualquier otra cosa es un desglose real. */
export function desgloseCosto(d: DesgloseCostoGuardado): DesgloseCosto | null {
  return d && typeof (d as DesgloseCosto).sin_tarifario === 'boolean'
    ? (d as DesgloseCosto)
    : null
}
