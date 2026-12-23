import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'

/**
 * Aviso visible cuando se está cargando una nueva parte sobre una factura/remito
 * ya confirmado, con opción de salir de ese modo sin perder las líneas cargadas.
 */
export function AvisoFacturaPorPartes({
  numeroRemito,
  siguienteParte,
  disabled = false,
  onSalir,
}: {
  numeroRemito: string
  siguienteParte: number
  disabled?: boolean
  onSalir: () => void
}) {
  return (
    <Card
      padding="none"
      className="flex flex-wrap items-center justify-between gap-3 border-border bg-card-2 px-4 py-3"
    >
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant="info">Factura por partes</Badge>
        <span className="font-medium text-ink">
          Agregando a la factura {numeroRemito} · parte {siguienteParte}
        </span>
        <span className="text-xs text-muted">
          Proveedor, remito y tipo quedan fijados al ingreso original.
        </span>
      </div>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={onSalir}
        disabled={disabled}
      >
        Salir de este modo
      </Button>
    </Card>
  )
}
