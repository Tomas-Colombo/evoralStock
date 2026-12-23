import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { AvisoCupoUnidades } from '@/components/inventario/AvisoCupoUnidades'
import { excedeMaximoOperacion } from '@/lib/inventario/dominio/limites'

/** Pie del alta de ingreso: total de la carga y botones de cancelar y guardar. */
export function ResumenIngreso({
  cantidadFilas,
  totalUnidades,
  totalCosto,
  moneda,
  totalEstimadoArs,
  puedeCargarCostos,
  pending,
  onCancelar,
  onGuardar,
}: {
  cantidadFilas: number
  totalUnidades: number
  totalCosto: number
  moneda: 'ARS' | 'USD'
  totalEstimadoArs?: number | null
  puedeCargarCostos: boolean
  pending: boolean
  onCancelar: () => void
  onGuardar: () => void
}) {
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3">
      <AvisoCupoUnidades total={totalUnidades} className="w-full" />
      <div className="text-sm text-muted">
        {cantidadFilas > 0 ? (
          <>
            <b>{totalUnidades}</b> ítem(s)
            {puedeCargarCostos && (
              <>
                {' '}· total{' '}
                {moneda === 'USD' ? (
                  <>
                    <b>USD {totalCosto.toLocaleString('es-AR', { maximumFractionDigits: 2 })}</b>
                    {totalEstimadoArs != null ? (
                      <>
                        {' '}(estimado{' '}
                        <b>
                          $ {totalEstimadoArs.toLocaleString('es-AR', { maximumFractionDigits: 2 })} ARS
                        </b>
                        )
                      </>
                    ) : null}
                  </>
                ) : (
                  <b>$ {totalCosto.toLocaleString('es-AR', { maximumFractionDigits: 0 })}</b>
                )}
              </>
            )}
            . Al guardar se generan los ítems físicos con QR único.
          </>
        ) : (
          'Cargá al menos un producto para poder guardar.'
        )}
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={onCancelar} disabled={pending}>
          Cancelar
        </Button>
        <Button
          onClick={onGuardar}
          disabled={pending || cantidadFilas === 0 || excedeMaximoOperacion(totalUnidades)}
        >
          {pending ? 'Guardando…' : 'Guardar'}
        </Button>
      </div>
    </Card>
  )
}
