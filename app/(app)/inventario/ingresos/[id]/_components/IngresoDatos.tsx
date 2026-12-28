import { Card } from '@/components/ui/Card'
import { formatearRemitoConParte } from '@/lib/inventario/dominio/remito'
import type { IngresoMercaderiaRow, ProveedorRow } from '@/lib/types/inventario'
import { formatearFechaHora } from '@/lib/fechas'

/** Datos de cabecera del ingreso: proveedor, tipo, remito y fecha. */
export function IngresoDatos({
  ingreso,
}: {
  ingreso: Pick<IngresoMercaderiaRow, 'tipo_ingreso' | 'numero_remito' | 'numero_parte' | 'fecha'> & {
    proveedor: Pick<ProveedorRow, 'nombre'> | null
  }
}) {
  const remito = formatearRemitoConParte(ingreso.numero_remito, ingreso.numero_parte)
  return (
    <Card className="grid grid-cols-2 gap-4 text-sm md:grid-cols-4">
      <div>
        <div className="text-xs uppercase text-muted font-mono">Proveedor</div>
        <div className="mt-1">{ingreso.proveedor?.nombre ?? '—'}</div>
      </div>
      <div>
        <div className="text-xs uppercase text-muted font-mono">Tipo</div>
        <div className="mt-1 capitalize">{ingreso.tipo_ingreso}</div>
      </div>
      <div>
        <div className="text-xs uppercase text-muted font-mono">Remito</div>
        <div className="mt-1 font-mono">{remito ?? '—'}</div>
      </div>
      <div>
        <div className="text-xs uppercase text-muted font-mono">Fecha</div>
        <div className="mt-1">{formatearFechaHora(ingreso.fecha)}</div>
      </div>
    </Card>
  )
}
