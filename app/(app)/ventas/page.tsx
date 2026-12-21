import Link from 'next/link'
import { redirect } from 'next/navigation'
import { BandAction } from '@/components/shell/BandAction'
import { PageBand } from '@/components/shell/PageBand'
import { Button } from '@/components/ui/Button'
import { verifySession } from '@/lib/dal/session'
import { hasModuleAccess, puedeVerHistorialVentas } from '@/lib/dal/guard'
import {
  buscarVentasPorProductoOItem,
  buscarVentasPuntual,
  listVentasPaginado,
  resumenVentasPeriodo,
  type VentaListada,
} from '@/lib/dal/ventas/venta'
import { resolverCodigo } from '@/lib/dal/inventario/codigo'
import { listProductosParaBuscador } from '@/lib/dal/inventario/producto'
import { listReservas } from '@/lib/dal/reservas/reserva'
import { listAlertasCuotasVencidas } from '@/lib/dal/reportes/reportes'
import { waMeLink } from '@/lib/utils/waMeLink'
import type { CanalVenta } from '@/lib/types/ventas'
import { codigoResueltoAFiltroVenta, combinarResultadosBusqueda } from '@/lib/ventas/busqueda'
import { OPCIONES_FILTRO_ESTADO, resolverFiltroEstado } from '@/lib/ventas/dominio/estado'
import { resolverPeriodoVentas } from '@/lib/ventas/dominio/periodo'
import {
  BUSQUEDA_VENTA_MAX_RESULTADOS,
  buscarVentasPorProductoSchema,
  buscarVentasPuntualSchema,
} from '@/lib/validation/ventas'
import { mensajeDeError } from '@/lib/errores/mensajes'
import { PaginacionUrl } from '@/components/filtros/PaginacionUrl'
import { SelectUrl } from '@/components/filtros/SelectUrl'
import { FiltroPeriodo } from '@/components/shell/FiltroPeriodo'
import { hoyISO } from '@/lib/utils/hoy'
import { Card } from '@/components/ui/Card'
import { BuscadorVentas } from './_components/BuscadorVentas'
import { TablaVentas } from './_components/TablaVentas'

const PAGE_SIZE = 50

/**
 * Home del módulo Ventas: punto de entrada del vendedor al iniciar sesión.
 *
 * El listado se filtra por período vía URL (`?desde=&hasta=`, días calendario
 * inclusivos). Sin params, muestra el MES EN CURSO — es lo que un vendedor
 * quiere ver al entrar, y además acota la query en vez de traer las últimas
 * 500 ventas de toda la historia.
 *
 * Los KPIs siguen al filtro (no son fijos de "hoy"): un contador que ignora el
 * período activo confunde más de lo que informa. `Reservas activas` es la
 * excepción — no depende del rango, son las que están vivas ahora.
 *
 * Las anuladas se ocultan por defecto (`?estado=anuladas|todas` las muestra).
 * El buscador puntual ignora ese filtro: quien busca una venta concreta tiene
 * que encontrarla aunque esté anulada.
 *
 * La tabla está paginada server-side (`?pagina=`), pero los KPIs y el export
 * CSV se calculan sobre el período COMPLETO: si dependieran de la página
 * visible, cambiarían al pasar de página, que es exactamente lo contrario de
 * lo que un KPI tiene que hacer.
 */
export default async function VentasHome(props: {
  searchParams: Promise<{
    desde?: string
    hasta?: string
    pagina?: string
    canal?: string
    estado?: string
    q?: string
    producto?: string
    talle?: string
  }>
}) {
  const session = await verifySession()
  const searchParams = await props.searchParams
  const tieneModuloRevendedoras = hasModuleAccess(session, 'revendedoras', 'ver')
  const puedeVerHistorial = puedeVerHistorialVentas(session)

  let canalFiltro: CanalVenta | undefined = undefined
  if (tieneModuloRevendedoras && searchParams.canal) {
    if (searchParams.canal === 'local' || searchParams.canal === 'revendedora') {
      canalFiltro = searchParams.canal
    }
  }

  const { filtro: filtroEstado, estado } = resolverFiltroEstado(searchParams.estado)

  // La alerta de deuda NO se recorta por el período del filtro: una cuota
  // vencida en julio sigue vencida aunque estés mirando agosto.
  const hoy = hoyISO()

  // Sin `ventas.ver_historial`, el período se fuerza a hoy en el servidor
  // ignorando `desde`/`hasta` de la URL.
  const { desde, hasta, desdeIso, hastaExclusivoIso } = resolverPeriodoVentas({
    puedeVerHistorial,
    desde: searchParams.desde,
    hasta: searchParams.hasta,
    hoy,
  })

  const paginaPedida = Number(searchParams.pagina)
  const pagina = Number.isFinite(paginaPedida) && paginaPedida > 1 ? Math.floor(paginaPedida) : 1

  const periodo = {
    desde: desdeIso,
    hastaExclusivo: hastaExclusivoIso,
  }

  const canalBusqueda =
    canalFiltro === 'local' || canalFiltro === 'revendedora' ? canalFiltro : undefined

  // Un solo campo: texto libre (`q`) busca a la vez por N° de venta, cliente
  // y código (QR/SKU/nombre exacto); elegir una sugerencia busca por producto.
  const busquedaRaw = searchParams.q?.trim() ?? ''
  const productoRaw = searchParams.producto?.trim() ?? ''
  const talleRaw = searchParams.talle?.trim() ?? ''
  const esBusqueda = Boolean(busquedaRaw || productoRaw)

  async function buscarPorCodigo(codigo: string): Promise<VentaListada[]> {
    const traducido = codigoResueltoAFiltroVenta(
      await resolverCodigo(codigo, { sku: true, nombre: true }),
    )
    if (!traducido.ok) return []
    const parsed = buscarVentasPorProductoSchema.safeParse(
      traducido.filtro.tipo === 'item'
        ? { idItem: traducido.filtro.idItem, canal: canalBusqueda }
        : { idProducto: traducido.filtro.idProducto, talle: traducido.filtro.talle, canal: canalBusqueda },
    )
    return parsed.success ? buscarVentasPorProductoOItem(parsed.data) : []
  }

  async function ejecutarBusqueda(): Promise<{ ventas: VentaListada[]; error: string | null }> {
    if (busquedaRaw) {
      const texto = buscarVentasPuntualSchema.safeParse({ q: busquedaRaw, canal: canalBusqueda })
      const [porTexto, porCodigo] = await Promise.all([
        texto.success ? buscarVentasPuntual(texto.data) : Promise.resolve([] as VentaListada[]),
        buscarPorCodigo(busquedaRaw),
      ])
      if (!texto.success && porCodigo.length === 0) {
        return { ventas: [], error: mensajeDeError(texto.error.issues[0]?.message ?? 'busqueda-invalida') }
      }
      return {
        ventas: combinarResultadosBusqueda([porTexto, porCodigo], BUSQUEDA_VENTA_MAX_RESULTADOS),
        error: null,
      }
    }

    const parsed = buscarVentasPorProductoSchema.safeParse({
      idProducto: productoRaw,
      talle: talleRaw || undefined,
      canal: canalBusqueda,
    })
    if (!parsed.success) {
      return { ventas: [], error: mensajeDeError('payload-invalido') }
    }
    return { ventas: await buscarVentasPorProductoOItem(parsed.data), error: null }
  }

  const [
    { rows: ventas, total },
    resumen,
    reservasActivas,
    alertasCuotas,
    productosBuscador,
    resultadoBusqueda,
  ] = await Promise.all([
    listVentasPaginado({ ...periodo, page: pagina, pageSize: PAGE_SIZE, canal: canalFiltro, estado }),
    resumenVentasPeriodo({ ...periodo, canal: canalFiltro }),
    listReservas({ estado: 'activa' }),
    listAlertasCuotasVencidas(hoy),
    listProductosParaBuscador(),
    esBusqueda
      ? ejecutarBusqueda()
      : Promise.resolve({ ventas: [] as VentaListada[], error: null }),
  ])

  const valorInicialBusqueda =
    busquedaRaw ||
    (productoRaw ? productosBuscador.find((p) => p.id_producto === productoRaw)?.nombre ?? '' : '')

  const totalVencido = alertasCuotas.reduce((a, x) => a + x.monto_vencido, 0)

  // `?pagina=` fuera de rango (link viejo, o el período se achicó): mando a la
  // última página real en vez de mostrar una tabla vacía que miente.
  const ultimaPagina = Math.max(1, Math.ceil(total / PAGE_SIZE))
  if (pagina > ultimaPagina && total > 0) {
    const params = new URLSearchParams({ desde, hasta })
    if (canalFiltro) params.set('canal', canalFiltro)
    if (filtroEstado !== 'registradas') params.set('estado', filtroEstado)
    if (ultimaPagina > 1) params.set('pagina', String(ultimaPagina))
    redirect(`/ventas?${params.toString()}`)
  }

  const proximasVencer = contarProximasAVencer(reservasActivas)

  const fmtDia = (f: string) => new Date(`${f}T12:00:00`).toLocaleDateString('es-AR')

  return (
    <>
      <PageBand
        breadcrumb={['Ventas']}
        title="Ventas"
        subtitle={
          puedeVerHistorial
            ? `${resumen.registradas} operaciones registradas`
            : `${resumen.registradas} operaciones registradas hoy`
        }
        filters={
          <div className="flex flex-wrap items-end gap-3">
            {puedeVerHistorial ? (
              <FiltroPeriodo
                ariaLabel="Filtrar ventas por período"
                idPrefix="ventas"
                desde={desde}
                hasta={hasta}
                extras={[
                  {
                    param: 'estado',
                    label: 'Estado',
                    value: filtroEstado,
                    valorPorDefecto: 'registradas',
                    ancho: 'w-36',
                    options: OPCIONES_FILTRO_ESTADO,
                  },
                  ...(tieneModuloRevendedoras
                    ? [
                        {
                          param: 'canal',
                          label: 'Canal',
                          value: canalFiltro ?? '',
                          ancho: 'w-36',
                          options: [
                            { value: '', label: 'Todos' },
                            { value: 'local', label: 'Local' },
                            { value: 'revendedora', label: 'Revendedora' },
                          ],
                        },
                      ]
                    : []),
                ]}
              />
            ) : (
              <div className="w-36">
                <SelectUrl
                  id="ventas-estado"
                  param="estado"
                  label="Estado"
                  valor={filtroEstado}
                  valorPorDefecto="registradas"
                  opciones={OPCIONES_FILTRO_ESTADO}
                />
              </div>
            )}
            <div className="w-full sm:w-96">
              <BuscadorVentas
                productos={productosBuscador}
                valorInicial={valorInicialBusqueda}
                hayBusqueda={esBusqueda}
              />
            </div>
          </div>
        }
        kpis={esBusqueda ? undefined : [
          {
            label: puedeVerHistorial ? 'Ventas del período' : 'Ventas de hoy',
            value: resumen.registradas.toString(),
          },
          {
            label: puedeVerHistorial ? 'Facturado en el período' : 'Facturado hoy',
            value: `$ ${resumen.facturado.toLocaleString('es-AR', { maximumFractionDigits: 0 })}`,
          },
          { label: 'Reservas activas', value: reservasActivas.length.toString() },
          {
            label: 'Vencen pronto',
            value: proximasVencer.toString(),
            tone: proximasVencer > 0 ? 'warn' : 'default',
          },
        ]}
        actions={
          <>
            <BandAction
              href="/ventas/nueva"
              tone="primary"
              title="Nueva venta"
              description="Escaneo QR + búsqueda manual. Precio según forma de pago."
            />
            <BandAction
              href="/ventas/reservas"
              title="Reservas"
              description="Cancelar o convertir en venta"
              badge={proximasVencer > 0 ? `${proximasVencer} vencen` : undefined}
            />
          </>
        }
      />
      <main className="flex-1 p-4 sm:p-6 space-y-6">
        {esBusqueda ? (
          <Card as="section" padding="none">
            <div className="border-b border-border px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-lg">Búsqueda puntual</h3>
              <span className="text-xs text-muted">Máximo 20 resultados · cualquier fecha</span>
            </div>
            {resultadoBusqueda.error ? (
              <div className="p-6 text-center text-sm text-muted">{resultadoBusqueda.error}</div>
            ) : resultadoBusqueda.ventas.length === 0 ? (
              <div className="p-6 text-center text-sm text-muted">
                No se encontraron ventas para esa búsqueda.
              </div>
            ) : (
              <TablaVentas ventas={resultadoBusqueda.ventas} mostrarCanal={tieneModuloRevendedoras} />
            )}
          </Card>
        ) : (
          <>
            {!puedeVerHistorial && (
              <div className="rounded-lg border border-border bg-card px-4 py-2.5 text-xs text-muted">
                Solo ves las ventas de hoy. Podés buscar una venta puntual por número, cliente o producto para hacer un cambio.
              </div>
            )}

            {/* Alerta de deuda vencida. Vive acá y no sólo en /cuotas porque es
                la pantalla que se mira todos los días: una deuda vencida que hay
                que ir a buscar a otra sección no se cobra.

                Una fila por CLIENTE, no por cuota: a la persona se la llama una
                vez por todo lo que debe. Con el link de WhatsApp al lado, que es
                lo que se hace efectivamente con esta información. */}
            {alertasCuotas.length > 0 && (
              <section className="rounded-lg border border-alerta-line bg-card p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-lg text-alerta-ink">Cuotas vencidas</h3>
                  <span className="text-xs text-muted">
                    {alertasCuotas.length} cliente{alertasCuotas.length === 1 ? '' : 's'} ·{' '}
                    <span className="font-mono">
                      $ {totalVencido.toLocaleString('es-AR', { maximumFractionDigits: 0 })}
                    </span>
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  {alertasCuotas.slice(0, 6).map((a) => {
                    const wa = waMeLink(a.cliente_telefono)
                    return (
                      <div
                        key={a.id_cliente}
                        className="flex items-center justify-between gap-2 rounded-md bg-alerta-bg px-3 py-2 text-sm"
                      >
                        <div className="min-w-0">
                          <Link
                            href={`/clientes/${a.id_cliente}?from=cuotas`}
                            className="block truncate font-medium hover:underline"
                          >
                            {a.cliente_nombre}
                          </Link>
                          <div className="truncate text-xs text-muted">
                            {a.cuotas_vencidas} cuota{a.cuotas_vencidas === 1 ? '' : 's'} ·
                            hace {a.dias_vencido} día{a.dias_vencido === 1 ? '' : 's'}
                            {wa && (
                              <>
                                {' · '}
                                <a
                                  href={wa}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-ink underline decoration-line-2 underline-offset-2 hover:decoration-ink"
                                >
                                  WhatsApp
                                </a>
                              </>
                            )}
                          </div>
                        </div>
                        <span className="shrink-0 font-mono font-semibold text-alerta-ink">
                          $ {a.monto_vencido.toLocaleString('es-AR', { maximumFractionDigits: 0 })}
                        </span>
                      </div>
                    )
                  })}
                  {alertasCuotas.length > 6 && (
                    <Link
                      href="/cuotas?estado=vencidas"
                      className="pt-1 text-center text-xs text-muted hover:underline md:col-span-2"
                    >
                      +{alertasCuotas.length - 6} más — ver todas
                    </Link>
                  )}
                </div>
              </section>
            )}

            <Card as="section" padding="none">
              <div className="border-b border-border px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-lg">
                  {puedeVerHistorial ? 'Ventas del período' : 'Ventas de hoy'}
                </h3>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-xs text-muted">
                    {fmtDia(desde)} → {fmtDia(hasta)}
                    {resumen.anuladas > 0 &&
                      ` · ${resumen.anuladas} anulada${resumen.anuladas === 1 ? '' : 's'}`}
                  </span>
                  {/* Exporta el período completo, no la página visible. */}
                  <a
                    href={`/api/ventas/export?desde=${desde}&hasta=${hasta}&estado=${filtroEstado}${canalFiltro ? `&canal=${canalFiltro}` : ''}`}
                    download
                    aria-disabled={total === 0}
                  >
                    <Button size="sm" variant="secondary" disabled={total === 0}>
                      Exportar Excel
                    </Button>
                  </a>
                </div>
              </div>
              {ventas.length === 0 ? (
                <div className="p-6 text-center text-sm text-muted">
                  {filtroEstado === 'anuladas'
                    ? 'No hay ventas anuladas en el período seleccionado.'
                    : 'No hay ventas en el período seleccionado.'}
                </div>
              ) : (
                <TablaVentas ventas={ventas} mostrarCanal={tieneModuloRevendedoras} />
              )}
              {total > PAGE_SIZE && (
                <div className="border-t border-border px-3">
                  <PaginacionUrl page={pagina} pageSize={PAGE_SIZE} total={total} />
                </div>
              )}
            </Card>
          </>
        )}
      </main>
    </>
  )
}


const EN_48_HORAS = 1000 * 60 * 60 * 48

/**
 * Reservas que vencen dentro de las próximas 48 h.
 *
 * Vive fuera del componente a propósito. Lee el reloj, y eso en el cuerpo de
 * un componente es una lectura impura: la regla existe para proteger los
 * re-renders del cliente, donde dos lecturas del mismo render tienen que
 * coincidir. Este es un Server Component, se renderiza una vez por pedido, y
 * "ahora" es justamente un dato del pedido — así que la lectura es correcta y
 * acá queda explícita, con un solo `Date.now()` compartido por todas las filas
 * en vez de uno por iteración.
 */
function contarProximasAVencer(reservas: { fecha_vencimiento: string }[]): number {
  const ahora = Date.now()
  return reservas.filter((r) => {
    const restante = new Date(r.fecha_vencimiento).getTime() - ahora
    return restante > 0 && restante < EN_48_HORAS
  }).length
}
