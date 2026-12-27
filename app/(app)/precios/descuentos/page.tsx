import { redirect } from 'next/navigation'
import { BusquedaUrl } from '@/components/filtros/BusquedaUrl'
import { PaginacionUrl } from '@/components/filtros/PaginacionUrl'
import { SelectUrl } from '@/components/filtros/SelectUrl'
import { FiltroPeriodo } from '@/components/shell/FiltroPeriodo'
import { PageBand } from '@/components/shell/PageBand'
import { Card } from '@/components/ui/Card'
import { listUsuarios } from '@/lib/dal/administracion/administracion'
import { hasModuleAccess, puedeVerHistorialVentas } from '@/lib/dal/guard'
import { verifySession } from '@/lib/dal/session'
import {
  listDescuentosPorRegla,
  listLineasConDescuentoPaginado,
  resumenDescuentos,
} from '@/lib/dal/ventas/descuento'
import { formatearFecha } from '@/lib/fechas'
import { formatearMontoMoneda, formatearPorcentaje } from '@/lib/utils/moneda'
import { idDeUrl } from '@/lib/ventas/dominio/descuentos'
import { resolverPeriodoVentas } from '@/lib/ventas/dominio/periodo'
import { TablaLineasDescuento } from './_components/TablaLineasDescuento'
import { TablaPorDescuento } from './_components/TablaPorDescuento'

const PAGE_SIZE = 25
/** El resto se elige desde el desplegable del detalle. */
const TOP_DESCUENTOS = 10

export const metadata = { title: 'Descuentos otorgados | Precios | Utopía' }

/**
 * Cuánto se vendió contra lo que valía a precio de lista, y en qué descuentos
 * se fue la diferencia.
 *
 * Los totales siguen al período, al vendedor y a la búsqueda. El filtro por
 * descuento recorta solo el detalle: si recortara también los totales, el
 * porcentaje se mediría contra las prendas que ya tienen ese descuento.
 */
export default async function DescuentosPage(props: {
  searchParams: Promise<{
    desde?: string
    hasta?: string
    vendedor?: string
    descuento?: string
    q?: string
    pagina?: string
  }>
}) {
  const session = await verifySession()
  // El layout pide `precios.ver`, pero acá se leen ventas de cualquier fecha y se
  // comparan vendedores: hace falta también el historial.
  if (!puedeVerHistorialVentas(session)) redirect('/no-autorizado?e=no-permission')

  const sp = await props.searchParams
  const { desde, hasta, desdeIso, hastaExclusivoIso } = resolverPeriodoVentas({
    puedeVerHistorial: true,
    desde: sp.desde,
    hasta: sp.hasta,
  })
  // La base solo deja leer los nombres de los usuarios con este permiso.
  const puedeVerVendedores = hasModuleAccess(session, 'administracion', 'ver')
  const idVendedor = puedeVerVendedores ? idDeUrl(sp.vendedor) : undefined
  const idRegla = idDeUrl(sp.descuento)
  const busqueda = sp.q?.trim() ?? ''
  const paginaPedida = Number(sp.pagina)
  const pagina = Number.isFinite(paginaPedida) && paginaPedida > 1 ? Math.floor(paginaPedida) : 1

  const filtro = { desde: desdeIso, hastaExclusivo: hastaExclusivoIso, idVendedor, busqueda }
  const [resumen, porRegla, { rows, total }, usuarios] = await Promise.all([
    resumenDescuentos(filtro),
    listDescuentosPorRegla(filtro),
    listLineasConDescuentoPaginado({ ...filtro, idRegla, page: pagina, pageSize: PAGE_SIZE }),
    puedeVerVendedores ? listUsuarios() : Promise.resolve([]),
  ])

  const params = new URLSearchParams({ desde, hasta })
  if (idVendedor) params.set('vendedor', idVendedor)
  if (busqueda) params.set('q', busqueda)
  const hrefDe = (id: string) => {
    const p = new URLSearchParams(params)
    p.set('descuento', id)
    return `/precios/descuentos?${p.toString()}`
  }
  if (idRegla) params.set('descuento', idRegla)
  // Página que ya no existe (link viejo o filtro más chico): a la primera.
  if (pagina > 1 && rows.length === 0) redirect(`/precios/descuentos?${params.toString()}`)
  if (pagina > 1) params.set('pagina', String(pagina))

  const opcionesDescuento = [
    { value: '', label: 'Todos' },
    ...porRegla.map((d) => ({ value: d.idRegla, label: d.nombre })),
  ]
  // Al cambiar el período puede no haberse usado: sin su opción, el filtro
  // seguiría activo pero el desplegable diría "Todos".
  if (idRegla && !porRegla.some((d) => d.idRegla === idRegla)) {
    opcionesDescuento.push({ value: idRegla, label: 'Sin uso en el período' })
  }

  return (
    <>
      <PageBand
        breadcrumb={['Precios y Cuentas', 'Descuentos otorgados']}
        title="Descuentos otorgados"
        subtitle="Precio de lista contra lo que se vendió. Sin ventas anuladas ni prendas devueltas."
        backHref="/precios"
        filters={
          <div className="flex w-full flex-wrap items-end gap-3 sm:w-auto">
            <FiltroPeriodo
              ariaLabel="Filtrar descuentos por período"
              idPrefix="descuentos"
              desde={desde}
              hasta={hasta}
              paramPagina="pagina"
              extras={
                puedeVerVendedores
                  ? [
                      {
                        param: 'vendedor',
                        label: 'Vendedor',
                        value: idVendedor ?? '',
                        ancho: 'w-44',
                        options: [
                          { value: '', label: 'Todos' },
                          ...usuarios.map((u) => ({
                            value: u.id_usuario,
                            label: u.nombre_completo?.trim() || u.email,
                          })),
                        ],
                      },
                    ]
                  : []
              }
            />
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
          {
            label: 'A precio de lista',
            value: formatearMontoMoneda(resumen.aPrecioLista, 'ARS'),
          },
          {
            label: 'Descuentos',
            value: formatearMontoMoneda(resumen.descuento, 'ARS'),
            sub:
              resumen.aPrecioLista > 0
                ? `${formatearPorcentaje((resumen.descuento / resumen.aPrecioLista) * 100)} de la lista`
                : undefined,
          },
          {
            label: 'Vendido',
            value: formatearMontoMoneda(resumen.vendido, 'ARS'),
            sub:
              resumen.recargo > 0
                ? `Más ${formatearMontoMoneda(resumen.recargo, 'ARS')} de recargo por cuotas`
                : undefined,
          },
          {
            label: 'Prendas con descuento',
            value: resumen.prendasConDescuento.toString(),
            sub: `de ${resumen.prendas} vendidas`,
          },
        ]}
      />
      <main className="flex-1 p-4 sm:p-6 space-y-6">
        {porRegla.length > 0 && (
          <Card as="section" padding="none">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
              <h2 className="font-display text-lg">Por descuento</h2>
              {porRegla.length > TOP_DESCUENTOS && (
                <span className="text-xs text-muted">
                  Los {TOP_DESCUENTOS} que más se otorgaron
                </span>
              )}
            </div>
            <TablaPorDescuento
              descuentos={porRegla.slice(0, TOP_DESCUENTOS)}
              totalDescuento={resumen.descuento}
              hrefDe={hrefDe}
            />
          </Card>
        )}

        <Card as="section" padding="none">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border px-4 py-3">
            <div>
              <h2 className="font-display text-lg">Prendas vendidas con descuento</h2>
              <span className="text-xs text-muted">
                {formatearFecha(desde)} → {formatearFecha(hasta)}
              </span>
            </div>
            {(porRegla.length > 0 || idRegla) && (
              <div className="w-full sm:w-56">
                <SelectUrl
                  id="descuentos-regla"
                  param="descuento"
                  label="Descuento"
                  valor={idRegla ?? ''}
                  opciones={opcionesDescuento}
                  paramPagina="pagina"
                  scroll={false}
                />
              </div>
            )}
          </div>
          {rows.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted">
              {busqueda || idVendedor || idRegla
                ? 'No hay prendas con descuento que coincidan con el filtro.'
                : 'No se otorgaron descuentos en el período seleccionado.'}
            </p>
          ) : (
            <TablaLineasDescuento
              lineas={rows}
              puedeVerInventario={hasModuleAccess(session, 'inventario', 'ver')}
              mostrarCanal={hasModuleAccess(session, 'revendedoras', 'ver')}
              mostrarVendedor={puedeVerVendedores}
              from={`/precios/descuentos?${params.toString()}`}
            />
          )}
          {total > PAGE_SIZE && (
            <div className="border-t border-border px-3">
              <PaginacionUrl page={pagina} pageSize={PAGE_SIZE} total={total} scroll={false} />
            </div>
          )}
        </Card>
      </main>
    </>
  )
}
