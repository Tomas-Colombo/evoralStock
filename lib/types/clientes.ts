// ─── Cliente ─────────────────────────────────────────────────────────

export interface ClienteRow {
  id_cliente: string
  id_tenant: string
  nombre: string
  /** Opcional (00058). NULL en los clientes anteriores a esa migración. */
  apellido: string | null
  /** Generada por la DB: `nombre apellido`. Para MOSTRAR, no para ordenar. */
  nombre_completo: string
  telefono: string | null
  email: string | null
  notas: string | null
  activo: boolean
  created_at: string
  updated_at: string
}

export interface ClienteInsert {
  id_tenant: string
  nombre: string
  apellido?: string | null
  telefono?: string | null
  email?: string | null
  notas?: string | null
  activo?: boolean
}

/**
 * Cómo se ordena una cartera de clientes. El alfabético por apellido usa
 * `apellido` + `nombre`, NO `nombre_completo`: son criterios distintos y el
 * segundo no se puede derivar del primero.
 */
export type OrdenClientes = 'apellido_asc' | 'apellido_desc' | 'nombre_asc'

export const ORDEN_CLIENTES_LABEL: Record<OrdenClientes, string> = {
  apellido_asc: 'Apellido (A-Z)',
  apellido_desc: 'Apellido (Z-A)',
  nombre_asc: 'Nombre (A-Z)',
}

/** El nombre que se muestra. `nombre_completo` cuando está, con fallback. */
export function nombreCliente(
  c: { nombre: string; nombre_completo?: string | null } | null | undefined,
): string {
  if (!c) return 'Mostrador'
  return c.nombre_completo?.trim() || c.nombre
}
