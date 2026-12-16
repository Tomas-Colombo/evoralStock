import type { ReglaVigente } from '@/lib/precios/dominio/conflictosRegla'
import type { ReglaPrecioRow } from '@/lib/types/precios'

/** Reglas de margen que la vista previa de conflictos puede nombrar. */
export function reglasMargenVigentes(rows: ReglaPrecioRow[]): ReglaVigente[] {
  return rows
    .filter((r) => r.tipo_regla === 'margen' && r.fecha_baja == null)
    .map((r) => ({ id: r.id_regla, nombre: r.nombre, alcance: r.alcance }))
}
