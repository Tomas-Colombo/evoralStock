export interface CategoriaGastoRow {
  id_categoria_gasto: string
  id_tenant: string
  nombre: string
  descripcion: string | null
  presupuesto_mensual: number | null
  activa: boolean
  fecha_baja: string | null
  created_at: string
  updated_at: string
}

export interface GastoNegocioRow {
  id_gasto: string
  id_tenant: string
  id_categoria_gasto: string
  id_usuario_alta: string | null
  fecha: string
  monto: number
  /** Opcional: un gasto puede quedar identificado sólo por categoría + monto. */
  descripcion: string | null
  comprobante_ref: string | null
  created_at: string
  updated_at: string
}

export interface GastoConCategoria extends GastoNegocioRow {
  categoria: { id_categoria_gasto: string; nombre: string } | null
}

/**
 * Status del presupuesto de una categoría en el mes calendario en curso.
 * `gastado_pct = gastado_mes / presupuesto_mensual`. Si presupuesto es
 * null → sin control (`sin_control=true`).
 */
export interface CategoriaGastoStatus {
  id_categoria_gasto: string
  nombre: string
  presupuesto_mensual: number | null
  gastado_mes: number
  gastado_pct: number | null
  restante: number | null
  sin_control: boolean
  alerta: 'ok' | 'cerca' | 'excedido' | 'sin_control'
}
