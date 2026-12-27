import Link from 'next/link'
import { Card } from '@/components/ui/Card'
import { Kpi } from '@/components/ui/Kpi'
import type { ResumenCuentaCorrienteMoneda } from '@/lib/types/cuenta-corriente'
import { MONEDA_LABEL } from '@/lib/types/moneda'
import { formatearMontoMoneda } from '@/lib/utils/moneda'

export function SaldoCuentaCorrienteCard({
  idProveedor,
  volverHref,
  resumen,
}: {
  idProveedor: string
  /** URL de esta ficha: la cuenta la recibe en `?from=` para volver acá. */
  volverHref: string
  resumen: ResumenCuentaCorrienteMoneda[]
}) {
  const kpis =
    resumen.length > 0
      ? resumen
      : [{ moneda: 'ARS' as const, saldo: 0, vencido: 0, sin_valorizar: 0 }]

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg">Cuenta corriente</h2>
        <Link
          href={`/cuenta-corriente/${idProveedor}?from=${encodeURIComponent(volverHref)}`}
          className="text-xs font-medium text-ink underline hover:text-ink/80"
        >
          Ver cuenta corriente →
        </Link>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {kpis.map((k) => (
          <Kpi
            key={k.moneda}
            label={`Saldo ${MONEDA_LABEL[k.moneda]}`}
            value={`${formatearMontoMoneda(k.saldo, k.moneda)}${k.saldo < 0 ? ' (a favor)' : ''}`}
            variant={k.vencido > 0 ? 'alert' : 'default'}
            sub={
              <span>
                Vencido: {formatearMontoMoneda(k.vencido, k.moneda)}
                {k.sin_valorizar > 0 ? ` · ${k.sin_valorizar} sin valorizar` : ''}
              </span>
            }
          />
        ))}
      </div>
    </Card>
  )
}
