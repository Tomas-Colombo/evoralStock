import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { Topbar } from '@/components/shell/Topbar'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { AuthorizationError } from '@/lib/dal/errors'
import { hasModuleAccess, puedeActualizarPrecio, puedeCorregirCostos, requireModuleRole } from '@/lib/dal/guard'
import { verifySession } from '@/lib/dal/session'
import {
  omitirCostoProducto,
  proyectarIngresoDetalle,
  proyectarIngresosConResumen,
} from '@/lib/inventario/dominio/proyeccion-costos'
import { getIngreso } from '@/lib/dal/inventario/ingreso'
import { listPartesDeFactura } from '@/lib/dal/inventario/ingreso-partes'
import {
  type CorreccionCostoDetalle,
  getUltimasCorreccionesIngreso,
} from '@/lib/dal/inventario/correccion-costo'
import { listCategoriasActivas } from '@/lib/dal/inventario/categoria'
import { getConteoImprimiblesPorIngreso } from '@/lib/dal/inventario/etiquetas-ingreso'
import { listProductosConDetalle } from '@/lib/dal/inventario/producto'
import { leerCotizacionVigente } from '@/lib/dal/precios/cotizacion'
import { buildEtiquetasIngresoHref } from '@/lib/inventario/dominio/etiquetas'
import { capacidades } from '@/lib/modulos/capacidades'
import { hoyISO } from '@/lib/utils/hoy'
import { IngresoDetalleView } from './_components/IngresoDetalleView'
import { safeBackHref } from '@/lib/utils/safeBackHref'
import { formatearFecha } from '@/lib/fechas'

export default async function IngresoDetallePage(props: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ from?: string }>
}) {
  const session = await verifySession()
  try {
    await requireModuleRole(session, 'inventario', 'ver_ingresos')
  } catch (error) {
    if (error instanceof AuthorizationError) {
      redirect(`/no-autorizado?e=${error.reason}`)
    }
    throw error
  }
  const { id } = await props.params
  const { from } = await props.searchParams
  const puedeVerCostos = hasModuleAccess(session, 'inventario', 'ver_costos')
  const puedeCargarCostos = hasModuleAccess(session, 'inventario', 'cargar_costos')
  const puedeCrear = hasModuleAccess(session, 'inventario', 'crear')
  const puedeCorregirCosto = puedeCorregirCostos(session)
  const cap = capacidades(session.modulosHabilitados)
  const puedeEditarCuentaCorriente = hasModuleAccess(session, 'cuenta_corriente', 'editar')
  const ingresoRaw = await getIngreso(id)
  const ingreso = proyectarIngresoDetalle(ingresoRaw, puedeVerCostos)
  if (!ingreso) notFound()

  const [productos, categorias, conteoImprimibles, cotizacion, correccionesMap, partesRaw] = await Promise.all([
    listProductosConDetalle({ soloActivos: true }),
    listCategoriasActivas(),
    ingreso.confirmado
      ? getConteoImprimiblesPorIngreso(id)
      : Promise.resolve({ total: 0, porProducto: {}, porProductoTalle: {} }),
    // La cotización es pública y el borrador la necesita para estimar líneas en USD.
    leerCotizacionVigente().catch(() => null),
    ingreso.confirmado && puedeVerCostos
      ? getUltimasCorreccionesIngreso(ingreso.detalle.map((d) => d.id_detalle))
      : Promise.resolve(new Map<string, CorreccionCostoDetalle>()),
    ingreso.numero_remito
      ? listPartesDeFactura({
          idProveedor: ingreso.id_proveedor,
          numeroRemito: ingreso.numero_remito,
        })
      : Promise.resolve([]),
  ])
  const correccionesPorDetalle = Object.fromEntries(correccionesMap)
  const partes = proyectarIngresosConResumen(partesRaw, puedeVerCostos)

  const imprimirHref =
    ingreso.confirmado && conteoImprimibles.total > 0
      ? buildEtiquetasIngresoHref(ingreso.id_ingreso)
      : null

  const puedeAgregarProductos =
    ingreso.confirmado && ingreso.cancelado_at == null && !!ingreso.numero_remito && puedeCrear
  const agregarProductosHref = puedeAgregarProductos
    ? `/inventario/ingresos/nuevo?agregarA=${ingreso.id_ingreso}&from=${encodeURIComponent(
        `/inventario/ingresos/${ingreso.id_ingreso}${from ? `?from=${encodeURIComponent(from)}` : ''}`,
      )}`
    : null

  const primeraParte =
    partes.find((p) => p.numero_parte === 1) ?? partes[0] ?? ingreso

  return (
    <>
      <Topbar
        title={`Ingreso ${formatearFecha(ingreso.fecha)}`}
        session={session}
        backHref={safeBackHref(from, '/inventario/ingresos')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {agregarProductosHref && (
              <Link href={agregarProductosHref}>
                <Button size="sm">Agregar productos</Button>
              </Link>
            )}
            {imprimirHref && (
              <Link href={imprimirHref}>
                <Button size="sm" variant="secondary">
                  Imprimir etiquetas ({conteoImprimibles.total})
                </Button>
              </Link>
            )}
            <Badge variant={ingreso.confirmado ? 'success' : 'neutral'}>
              {ingreso.confirmado ? 'Confirmado' : 'Borrador'}
            </Badge>
          </div>
        }
      />
      <main className="flex-1 p-4 sm:p-6">
        <IngresoDetalleView
          ingreso={ingreso}
          productos={puedeCargarCostos || puedeVerCostos ? productos : productos.map(omitirCostoProducto)}
          categorias={categorias}
          conteoImprimibles={conteoImprimibles}
          partes={partes.length > 1 ? partes : []}
          cotizacion={cotizacion}
          puedeVerCostos={puedeVerCostos}
          puedeCargarCostos={puedeCargarCostos}
          puedeCorregirCosto={puedeCorregirCosto}
          puedeActualizarPrecio={puedeActualizarPrecio(session)}
          correccionesPorDetalle={correccionesPorDetalle}
          cuentaCorrienteHabilitada={cap.cuentaCorriente}
          puedeEditarCuentaCorriente={puedeEditarCuentaCorriente}
          fechaIngresoIso={hoyISO(new Date(primeraParte.fecha))}
        />
      </main>
    </>
  )
}
