import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { FiltroPeriodo } from '@/components/shell/FiltroPeriodo'
import { PageBand } from '@/components/shell/PageBand'
import {
  parsearFiltrosCuenta,
  queryFiltrosCuenta,
  type ParamsCuentaProveedor,
} from '@/lib/cuenta-corriente/dominio/filtros-cuenta'
import { listFacturasProveedorPaginado } from '@/lib/dal/cuenta-corriente/cargo'
import { getCondicionProveedor } from '@/lib/dal/cuenta-corriente/condicion'
import { listPagosProveedorPaginado } from '@/lib/dal/cuenta-corriente/pago'
import { getResumenProveedorCuentaCorriente } from '@/lib/dal/cuenta-corriente/resumen'
import { hasModuleAccess } from '@/lib/dal/guard'
import { getProveedor } from '@/lib/dal/inventario/proveedor'
import { leerCotizacionVigente } from '@/lib/dal/precios/cotizacion'
import { verifySession } from '@/lib/dal/session'
import { listCuentasDestino } from '@/lib/dal/ventas/cuenta-destino'
import type { PagoProveedorConDestino } from '@/lib/types/cuenta-corriente'
import { MONEDA_LABEL, MONEDAS } from '@/lib/types/moneda'
import { hoyISO } from '@/lib/utils/hoy'
import { safeBackHref } from '@/lib/utils/safeBackHref'
import { kpisCuentaCorriente } from '../_components/kpisCuentaCorriente'
import { AccionesCuentaProveedor } from './_components/AccionesCuentaProveedor'
import { CuentaCorrienteProveedorView } from './_components/CuentaCorrienteProveedorView'

const PAGE_SIZE_FACTURAS = 25
const PAGE_SIZE_PAGOS = 25
// Período y moneda filtran las dos tablas: al cambiarlos, ambas vuelven a la primera.
const PARAMS_PAGINA = ['paginaFacturas', 'paginaPagos']
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function etiquetaDestino(pago: PagoProveedorConDestino): string | null {
  const { destino } = pago
  if (!destino) return null
  if (destino.origen === 'saldo_inicial') return 'Saldo inicial'
  return `Remito ${destino.numero_remito ?? 'S/N'}${destino.numero_parte ? ` (P${destino.numero_parte})` : ''}`
}

export default async function CuentaCorrienteProveedorPage({
  params,
  searchParams,
}: {
  params: Promise<{ idProveedor: string }>
  searchParams: Promise<ParamsCuentaProveedor & { from?: string }>
}) {
  const { idProveedor } = await params
  if (!UUID_RE.test(idProveedor)) notFound()

  const sp = await searchParams
  const filtros = parsearFiltrosCuenta(sp)

  // Se vuelve por donde se vino: la ficha del proveedor o el listado filtrado.
  const backHref = safeBackHref(sp.from, '/cuenta-corriente')
  function hrefCuenta(f: typeof filtros): string {
    const qs = queryFiltrosCuenta(f)
    if (sp.from) qs.set('from', sp.from)
    const query = qs.toString()
    return `/cuenta-corriente/${idProveedor}${query ? `?${query}` : ''}`
  }
  const volverAqui = hrefCuenta(filtros)
  // Si se vino de la ficha, el link es volver: encadenar otro `from` haría crecer la URL.
  const fichaHref = backHref.startsWith(`/proveedores/${idProveedor}`)
    ? backHref
    : `/proveedores/${idProveedor}?from=${encodeURIComponent(volverAqui)}`

  const session = await verifySession()
  const puedePagar = hasModuleAccess(session, 'cuenta_corriente', 'pagar')
  const puedeEditar = hasModuleAccess(session, 'cuenta_corriente', 'editar')
  const puedeVerProveedor = hasModuleAccess(
    session,
    'inventario',
    'ver_proveedores',
  )
  const puedeVerIngresos = hasModuleAccess(
    session,
    'inventario',
    'ver_ingresos',
  )

  const proveedor = await getProveedor(idProveedor)
  if (!proveedor) notFound()

  const [
    resumenProveedor,
    facturas,
    pagosPaginados,
    condicion,
    cotizacion,
    cuentasDestino,
  ] = await Promise.all([
    getResumenProveedorCuentaCorriente(idProveedor),
    listFacturasProveedorPaginado(idProveedor, {
      estado: filtros.estadoFactura,
      moneda: filtros.moneda || undefined,
      remito: filtros.remito,
      desde: filtros.desde,
      hasta: filtros.hasta,
      pagina: filtros.paginaFacturas,
      limite: PAGE_SIZE_FACTURAS,
    }),
    listPagosProveedorPaginado(idProveedor, {
      desde: filtros.desde,
      hasta: filtros.hasta,
      moneda: filtros.moneda || undefined,
      medio: filtros.medio,
      estado: filtros.estadoPago,
      pagina: filtros.paginaPagos,
      limite: PAGE_SIZE_PAGOS,
    }),
    getCondicionProveedor(idProveedor),
    leerCotizacionVigente(),
    puedePagar ? listCuentasDestino({ soloActivas: true }) : Promise.resolve([]),
  ])

  // Página que ya no existe: se vuelve a la primera sin perder los filtros.
  const facturasFuera = filtros.paginaFacturas > 1 && facturas.grupos.length === 0
  const pagosFuera = filtros.paginaPagos > 1 && pagosPaginados.items.length === 0
  if (facturasFuera || pagosFuera) {
    redirect(
      hrefCuenta({
        ...filtros,
        paginaFacturas: facturasFuera ? 1 : filtros.paginaFacturas,
        paginaPagos: pagosFuera ? 1 : filtros.paginaPagos,
      }),
    )
  }

  const destinosPagos: Record<string, string> = {}
  for (const p of pagosPaginados.items) {
    const etiqueta = etiquetaDestino(p)
    if (etiqueta) destinosPagos[p.id_pago] = etiqueta
  }

  const condicionHabitual =
    !condicion || condicion.condicion_pago === 'contado'
      ? `Contado · ${MONEDA_LABEL[condicion?.moneda ?? 'ARS']}`
      : `Cuenta corriente · ${
          condicion.plazo_dias ? `${condicion.plazo_dias} días` : 'Sin plazo'
        } · ${MONEDA_LABEL[condicion.moneda]}`

  return (
    <>
      <PageBand
        breadcrumb={['Cuenta corriente', proveedor.nombre]}
        title={proveedor.nombre}
        backHref={backHref}
        backLabel="Volver"
        subtitle={
          <>
            {!proveedor.activo && 'De baja · '}
            Condición habitual: {condicionHabitual}
            {puedeVerProveedor && (
              <>
                {' · '}
                <Link
                  href={fichaHref}
                  className="text-band-ink underline underline-offset-2"
                >
                  Ver ficha del proveedor
                </Link>
              </>
            )}
          </>
        }
        filters={
          <FiltroPeriodo
            ariaLabel="Filtrar facturas y pagos"
            idPrefix="cuenta-proveedor"
            desde={filtros.desde}
            hasta={filtros.hasta}
            paramPagina={PARAMS_PAGINA}
            extras={[
              {
                param: 'moneda',
                label: 'Moneda',
                value: filtros.moneda,
                ancho: 'w-36',
                options: [
                  { value: '', label: 'Todas' },
                  ...MONEDAS.map((m) => ({ value: m, label: MONEDA_LABEL[m] })),
                ],
              },
            ]}
          />
        }
        kpis={kpisCuentaCorriente(resumenProveedor)}
        actions={
          puedePagar || puedeEditar ? (
            <AccionesCuentaProveedor
              idProveedor={proveedor.id_proveedor}
              fechaHoyIso={hoyISO()}
              cotizacionVigente={cotizacion?.valor ?? null}
              cuentasDestino={cuentasDestino}
              resumen={resumenProveedor}
              condicion={condicion}
              puedePagar={puedePagar}
              puedeEditar={puedeEditar}
            />
          ) : undefined
        }
      />
      <main className="flex-1 p-4 sm:p-6">
        <CuentaCorrienteProveedorView
          idProveedor={proveedor.id_proveedor}
          volverHref={volverAqui}
          filtros={filtros}
          gruposFacturas={facturas.grupos}
          totalFacturas={facturas.total}
          pageSizeFacturas={PAGE_SIZE_FACTURAS}
          pagos={pagosPaginados.items}
          destinosPagos={destinosPagos}
          totalPagos={pagosPaginados.total}
          pageSizePagos={PAGE_SIZE_PAGOS}
          puedePagar={puedePagar}
          puedeEditar={puedeEditar}
          puedeVerIngresos={puedeVerIngresos}
        />
      </main>
    </>
  )
}
