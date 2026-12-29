import { notFound } from 'next/navigation'
import { Topbar } from '@/components/shell/Topbar'
import { Badge } from '@/components/ui/Badge'
import { Kpi } from '@/components/ui/Kpi'
import { verifySession } from '@/lib/dal/session'
import { hasPermission, puedeVerHistorialVentas } from '@/lib/dal/guard'
import { getCliente } from '@/lib/dal/clientes/cliente'
import { listVentasPorCliente } from '@/lib/dal/ventas/venta'
import { listReservasPorCliente } from '@/lib/dal/reservas/reserva'
import { listCuotasPorCliente } from '@/lib/dal/cuotas/cuota'
import { listCuentasDestino } from '@/lib/dal/ventas/cuenta-destino'
import { resumenDeuda } from '@/lib/cuotas/dominio/agrupar'
import { nombreCliente } from '@/lib/types/clientes'
import { ClienteDetalleView } from './_components/ClienteDetalleView'
import { CuotasClienteView } from './_components/CuotasClienteView'
import { hoyISO } from '@/lib/utils/hoy'
import { safeBackHref } from '@/lib/utils/safeBackHref'

/**
 * Ficha del cliente: quién es, cuánto compró y cuánto debe.
 *
 * `?from=` trae la URL de la pantalla de origen, con sus filtros, para "volver".
 */
export default async function ClienteDetallePage(props: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ from?: string }>
}) {
  const session = await verifySession()
  const { id } = await props.params
  const { from } = await props.searchParams

  const backHref = safeBackHref(from, '/clientes')
  const volverHref = `/clientes/${id}?from=${encodeURIComponent(backHref)}`

  // `hoy` una sola vez: "vencida" tiene que significar lo mismo en el KPI y
  // en cada fila de la tabla de abajo.
  const hoy = hoyISO()
  const puedeVerHistorial = puedeVerHistorialVentas(session)

  const [cliente, ventas, reservas, cuotas, cuentas] = await Promise.all([
    getCliente(id),
    puedeVerHistorial ? listVentasPorCliente(id) : Promise.resolve([]),
    listReservasPorCliente(id),
    listCuotasPorCliente(id, { estado: 'todas', hoy }),
    listCuentasDestino({ soloActivas: true }),
  ])
  if (!cliente) notFound()

  const registradas = ventas.filter((v) => v.estado_venta === 'registrada')
  const totalComprado = registradas.reduce((a, v) => a + Number(v.total), 0)

  const { adeudado, vencido, pendientes } = resumenDeuda(cuotas, hoy)

  const puedeMarcarIncobrable = hasPermission(session, 'ventas', 'eliminar')

  return (
    <>
      <Topbar
        title={nombreCliente(cliente)}
        session={session}
        backHref={backHref}
        actions={
          <Badge variant={cliente.activo ? 'success' : 'neutral'}>
            {cliente.activo ? 'Activo' : 'De baja'}
          </Badge>
        }
      />
      <main className="flex-1 space-y-6 p-4 sm:p-6">
        <section className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {puedeVerHistorial && (
            <>
              <Kpi label="Compras" value={String(registradas.length)} variant="nested" />
              <Kpi label="Total comprado" value={money(totalComprado)} variant="nested" />
            </>
          )}
          <Kpi
            label="Adeuda"
            value={money(adeudado)}
            variant={adeudado > 0 ? 'highlight' : 'nested'}
            tone={adeudado > 0 ? undefined : 'muted'}
            sub={pendientes > 0 ? `${pendientes} cuotas pendientes` : undefined}
          />
          <Kpi
            label="Vencido"
            value={money(vencido)}
            variant="nested"
            tone={vencido > 0 ? undefined : 'muted'}
            sub={vencido > 0 ? 'Requiere gestión' : undefined}
          />
        </section>

        <ClienteDetalleView
          cliente={cliente}
          ventas={ventas}
          reservas={reservas}
          mostrarHistorial={puedeVerHistorial}
          volverHref={volverHref}
        />

        {/* Sólo si alguna vez compró financiado: en una cartera donde casi
            nadie usa cuotas, una sección vacía en cada ficha es ruido. */}
        {cuotas.length > 0 && (
          <section id="cuotas" className="scroll-mt-16 space-y-3">
            <h2 className="font-display text-lg">Cuotas</h2>
            <CuotasClienteView
              cuotas={cuotas}
              cuentas={cuentas}
              hoy={hoy}
              puedeMarcarIncobrable={puedeMarcarIncobrable}
              volverHref={`${volverHref}#cuotas`}
            />
          </section>
        )}
      </main>
    </>
  )
}

function money(n: number): string {
  return `$ ${n.toLocaleString('es-AR', { maximumFractionDigits: 0 })}`
}
