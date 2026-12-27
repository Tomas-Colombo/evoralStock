import { TarjetaAcceso } from '@/components/shell/TarjetaAcceso'
import { Badge } from '@/components/ui/Badge'

/**
 * Los dos accesos de todos los días de Ventas. Compartidos entre `page.tsx` y
 * `loading.tsx` para que no salten al cargar.
 */
export function TarjetasVentas({ reservasPorVencer = 0 }: { reservasPorVencer?: number }) {
  return (
    <section className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <TarjetaAcceso
        href="/ventas/nueva"
        rotulo="Vender"
        titulo="Nueva venta"
        descripcion="Escaneá el código o buscá el producto. El precio sale según la forma de pago."
      />
      <TarjetaAcceso
        href="/ventas/reservas"
        rotulo="Apartados"
        titulo="Reservas"
        descripcion="Prendas apartadas para un cliente: convertilas en venta o cancelalas."
        marca={
          reservasPorVencer > 0 ? (
            <Badge variant="warning">
              {reservasPorVencer} {reservasPorVencer === 1 ? 'vence' : 'vencen'} pronto
            </Badge>
          ) : undefined
        }
      />
    </section>
  )
}
