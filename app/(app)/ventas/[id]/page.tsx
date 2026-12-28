import { notFound } from 'next/navigation'
import { Topbar } from '@/components/shell/Topbar'
import { Badge } from '@/components/ui/Badge'
import { verifySession } from '@/lib/dal/session'
import { hasModuleAccess } from '@/lib/dal/guard'
import { getVentaConDetalle } from '@/lib/dal/ventas/venta'
import { listClientes } from '@/lib/dal/clientes/cliente'
import { listCuotasPorVenta } from '@/lib/dal/cuotas/cuota'
import { getAnchoTicket } from '@/lib/dal/configuracion/ticket'
import { listCuentasDestino } from '@/lib/dal/ventas/cuenta-destino'
import { nombreCliente } from '@/lib/types/clientes'
import { safeBackHref } from '@/lib/utils/safeBackHref'
import { formatearNumeroVenta } from '@/lib/ventas/dominio/formato-numero'
import { VentaDetalleView } from './_components/VentaDetalleView'
import { formatearFechaHora } from '@/lib/fechas'

export default async function VentaDetallePage(props: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ from?: string }>
}) {
  const session = await verifySession()
  const { id } = await props.params
  const { from } = await props.searchParams
  const venta = await getVentaConDetalle(id)
  if (!venta) notFound()

  const puedeEditar =
    venta.estado_venta !== 'anulada' && hasModuleAccess(session, 'ventas', 'editar')
  const [cuotas, cuentas, anchoTicket, clientes] = await Promise.all([
    listCuotasPorVenta(id),
    listCuentasDestino({ soloActivas: true }),
    getAnchoTicket(),
    // La cartera sólo hace falta para el selector de "Editar".
    puedeEditar ? listClientes({ soloActivos: true }) : Promise.resolve([]),
  ])
  const puedeVerInventario = hasModuleAccess(session, 'inventario', 'ver')
  const puedeVerRevendedores = hasModuleAccess(session, 'revendedoras', 'ver')

  return (
    <>
      <Topbar
        title={`Venta ${formatearNumeroVenta(venta.numero)} · ${formatearFechaHora(venta.fecha)}`}
        session={session}
        backHref={safeBackHref(from, '/ventas')}
        actions={
          <Badge variant={venta.estado_venta === 'anulada' ? 'danger' : 'success'}>
            {venta.estado_venta === 'anulada' ? 'Anulada' : 'Registrada'}
          </Badge>
        }
      />
      <main className="flex-1 p-4 sm:p-6">
        <VentaDetalleView
          venta={venta}
          cuotas={cuotas}
          cuentas={cuentas}
          puedeVerInventario={puedeVerInventario}
          puedeVerRevendedores={puedeVerRevendedores}
          puedeEditar={puedeEditar}
          tienda={{ ...session.marca, anchoTicketMm: anchoTicket }}
          clientes={clientes.map((c) => ({
            id: c.id_cliente,
            nombre: nombreCliente(c),
            telefono: c.telefono,
          }))}
        />
      </main>
    </>
  )
}
