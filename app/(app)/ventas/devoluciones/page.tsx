import { redirect } from 'next/navigation'
import { BusquedaUrl } from '@/components/filtros/BusquedaUrl'
import { PaginacionUrl } from '@/components/filtros/PaginacionUrl'
import { SelectUrl } from '@/components/filtros/SelectUrl'
import { FiltroPeriodo } from '@/components/shell/FiltroPeriodo'
import { PageBand } from '@/components/shell/PageBand'
import { Card } from '@/components/ui/Card'
import { hasModuleAccess, puedeVerHistorialVentas } from '@/lib/dal/guard'
import { verifySession } from '@/lib/dal/session'
import {
  listDevolucionesCambiosPaginado,
  resumenDevolucionesCambios,
} from '@/lib/dal/ventas/devolucion-cambio'
import { formatearFecha } from '@/lib/fechas'
import { formatearMontoMoneda } from '@/lib/utils/moneda'
import { OPCIONES_TIPO_MOVIMIENTO, resolverTipoMovimiento } from '@/lib/ventas/dominio/devoluciones'
import { resolverPeriodoVentas } from '@/lib/ventas/dominio/periodo'
import { TablaDevoluciones } from './_components/TablaDevoluciones'

const PAGE_SIZE = 25

export const metadata = { title: 'Devoluciones y cambios | Ventas | Utopía' }

/**
 * Prendas que devolvieron o cambiaron los clientes, una fila por prenda.
 *
 * Es una vista aparte y no un filtro de Ventas porque allá una fila es una
 * venta y el período es el día en que se vendió; acá el período es el día en
 * que la prenda volvió.
 */
export default async function DevolucionesPage(props: {
  searchParams: Promise<{
    desde?: string
    hasta?: string
    tipo?: string
    q?: string
    pagina?: string
  }>
}) {
  const session = await verifySession()
  const sp = await props.searchParams
  const puedeVerHistorial = puedeVerHistorialVentas(session)

  // Igual que Ventas: sin `ventas.ver_historial` el server fuerza el día de hoy.
  const { desde, hasta, desdeIso, hastaExclusivoIso } = resolverPeriodoVentas({
    puedeVerHistorial,
    desde: sp.desde,
    hasta: sp.hasta,
  })
  const tipo = resolverTipoMovimiento(sp.tipo)
  const busqueda = sp.q?.trim() ?? ''
  const paginaPedida = Number(sp.pagina)
  const pagina = Number.isFinite(paginaPedida) && paginaPedida > 1 ? Math.floor(paginaPedida) : 1

  const periodo = { desde: desdeIso, hastaExclusivo: hastaExclusivoIso, busqueda }
  const [{ rows, total }, resumen] = await Promise.all([
    listDevolucionesCambiosPaginado({
      ...periodo,
      tipo: tipo === 'todos' ? undefined : tipo,
      page: pagina,
      pageSize: PAGE_SIZE,
    }),
    resumenDevolucionesCambios(periodo),
  ])

  const params = new URLSearchParams({ desde, hasta })
  if (tipo !== 'todos') params.set('tipo', tipo)
  if (busqueda) params.set('q', busqueda)
  // Página que ya no existe (link viejo o filtro más chico): a la primera.
  if (pagina > 1 && rows.length === 0) redirect(`/ventas/devoluciones?${params.toString()}`)
  if (pagina > 1) params.set('pagina', String(pagina))

  const hayFiltro = Boolean(busqueda) || tipo !== 'todos'

  return (
    <>
      <PageBand
        breadcrumb={['Ventas', 'Devoluciones y cambios']}
        title="Devoluciones y cambios"
        subtitle={
          puedeVerHistorial
            ? 'Prendas que volvieron de los clientes, por fecha de devolución.'
            : 'Prendas que volvieron hoy de los clientes.'
        }
        backHref="/ventas"
        filters={
          <div className="flex w-full flex-wrap items-end gap-3 sm:w-auto">
            {puedeVerHistorial ? (
              <FiltroPeriodo
                ariaLabel="Filtrar devoluciones y cambios por período"
                idPrefix="devoluciones"
                desde={desde}
                hasta={hasta}
                paramPagina="pagina"
                extras={[
                  {
                    param: 'tipo',
                    label: 'Tipo',
                    value: tipo,
                    valorPorDefecto: 'todos',
                    ancho: 'w-36',
                    options: OPCIONES_TIPO_MOVIMIENTO,
                  },
                ]}
              />
            ) : (
              <div className="w-36">
                <SelectUrl
                  id="devoluciones-tipo"
                  param="tipo"
                  label="Tipo"
                  valor={tipo}
                  valorPorDefecto="todos"
                  paramPagina="pagina"
                  opciones={OPCIONES_TIPO_MOVIMIENTO}
                />
              </div>
            )}
            <div className="w-full sm:w-80">
              <BusquedaUrl
                param="q"
                valor={busqueda}
                placeholder="Buscar producto o código"
                paramPagina="pagina"
              />
            </div>
          </div>
        }
        kpis={[
          { label: 'Devoluciones', value: resumen.devoluciones.toString() },
          { label: 'Cambios', value: resumen.cambios.toString() },
          { label: 'Devuelto a clientes', value: formatearMontoMoneda(resumen.reintegrado, 'ARS') },
          {
            label: 'Diferencias cobradas',
            value: formatearMontoMoneda(resumen.diferenciaCobrada, 'ARS'),
          },
        ]}
      />
      <main className="flex-1 p-4 sm:p-6 space-y-6">
        <Card as="section" padding="none">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <h2 className="font-display text-lg">Prendas que volvieron</h2>
            <span className="text-xs text-muted">
              {formatearFecha(desde)} → {formatearFecha(hasta)}
            </span>
          </div>
          {rows.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted">
              {hayFiltro
                ? 'No hay devoluciones ni cambios que coincidan con el filtro.'
                : puedeVerHistorial
                  ? 'No hay devoluciones ni cambios en el período seleccionado.'
                  : 'Hoy no hubo devoluciones ni cambios.'}
            </p>
          ) : (
            <TablaDevoluciones
              filas={rows}
              puedeVerInventario={hasModuleAccess(session, 'inventario', 'ver')}
              mostrarCanal={hasModuleAccess(session, 'revendedoras', 'ver')}
              from={`/ventas/devoluciones?${params.toString()}`}
            />
          )}
          {total > PAGE_SIZE && (
            <div className="border-t border-border px-3">
              <PaginacionUrl page={pagina} pageSize={PAGE_SIZE} total={total} />
            </div>
          )}
        </Card>
      </main>
    </>
  )
}
