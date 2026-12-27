import { notFound } from 'next/navigation'
import { agruparCargos } from '@/lib/cuenta-corriente/dominio/agrupar-cargos'
import {
  listCargosImputadosProveedor,
  listIngresosSinValorizarProveedor,
} from '@/lib/dal/cuenta-corriente/cargo'
import { getCondicionProveedor } from '@/lib/dal/cuenta-corriente/condicion'
import { listPagosProveedorPaginado } from '@/lib/dal/cuenta-corriente/pago'
import { getResumenProveedorCuentaCorriente } from '@/lib/dal/cuenta-corriente/resumen'
import { hasModuleAccess } from '@/lib/dal/guard'
import { getProveedor } from '@/lib/dal/inventario/proveedor'
import { leerCotizacionVigente } from '@/lib/dal/precios/cotizacion'
import { verifySession } from '@/lib/dal/session'
import { listCuentasDestino } from '@/lib/dal/ventas/cuenta-destino'
import { hoyISO } from '@/lib/utils/hoy'
import { safeBackHref } from '@/lib/utils/safeBackHref'
import { CuentaCorrienteProveedorView } from './_components/CuentaCorrienteProveedorView'

const PAGE_SIZE_FACTURAS = 25
const PAGE_SIZE_PAGOS = 25
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function parsePagina(raw?: string): number {
  const n = Number.parseInt(raw ?? '1', 10)
  return Number.isFinite(n) && n >= 1 ? n : 1
}

export default async function CuentaCorrienteProveedorPage({
  params,
  searchParams,
}: {
  params: Promise<{ idProveedor: string }>
  searchParams: Promise<{ paginaFacturas?: string; paginaPagos?: string; from?: string }>
}) {
  const { idProveedor } = await params
  if (!UUID_RE.test(idProveedor)) notFound()

  const sp = await searchParams
  const paginaFacturas = parsePagina(sp.paginaFacturas)
  const paginaPagos = parsePagina(sp.paginaPagos)

  // Se vuelve por donde se vino: la ficha del proveedor o el listado filtrado.
  const backHref = safeBackHref(sp.from, '/cuenta-corriente')
  const vistaParams = new URLSearchParams()
  if (paginaFacturas > 1) vistaParams.set('paginaFacturas', String(paginaFacturas))
  if (paginaPagos > 1) vistaParams.set('paginaPagos', String(paginaPagos))
  if (sp.from) vistaParams.set('from', sp.from)
  const vistaQuery = vistaParams.toString()
  const volverAqui = `/cuenta-corriente/${idProveedor}${vistaQuery ? `?${vistaQuery}` : ''}`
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
    cargos,
    sinValorizar,
    pagosPaginados,
    condicion,
    cotizacion,
    cuentasDestino,
  ] = await Promise.all([
    getResumenProveedorCuentaCorriente(idProveedor),
    listCargosImputadosProveedor(idProveedor),
    listIngresosSinValorizarProveedor(idProveedor),
    listPagosProveedorPaginado(idProveedor, {
      pagina: paginaPagos,
      limite: PAGE_SIZE_PAGOS,
    }),
    getCondicionProveedor(idProveedor),
    leerCotizacionVigente(),
    puedePagar ? listCuentasDestino({ soloActivas: true }) : Promise.resolve([]),
  ])

  const gruposTodos = agruparCargos(cargos, sinValorizar)
  const inicioFacturas = (paginaFacturas - 1) * PAGE_SIZE_FACTURAS
  const gruposPagina = gruposTodos.slice(
    inicioFacturas,
    inicioFacturas + PAGE_SIZE_FACTURAS,
  )

  const cargosParaPagar = cargos.filter((c) => c.resta > 0)
  const cargosPorId = new Map(cargos.map((c) => [c.id_cargo, c]))
  const destinosPagos: Record<string, string> = {}
  for (const p of pagosPaginados.items) {
    if (!p.id_cargo) continue
    const cargo = cargosPorId.get(p.id_cargo)
    if (!cargo) continue
    destinosPagos[p.id_pago] =
      cargo.origen === 'saldo_inicial'
        ? 'Saldo inicial'
        : `Remito ${cargo.numero_remito ?? 'S/N'}${cargo.numero_parte ? ` (P${cargo.numero_parte})` : ''}`
  }

  return (
    <CuentaCorrienteProveedorView
      proveedor={{
        id_proveedor: proveedor.id_proveedor,
        nombre: proveedor.nombre,
        activo: proveedor.activo,
      }}
      resumen={resumenProveedor}
      gruposFacturas={gruposPagina}
      totalFacturas={gruposTodos.length}
      paginaFacturas={paginaFacturas}
      pageSizeFacturas={PAGE_SIZE_FACTURAS}
      cargosParaPagar={cargosParaPagar}
      pagos={pagosPaginados.items}
      destinosPagos={destinosPagos}
      totalPagos={pagosPaginados.total}
      paginaPagos={paginaPagos}
      pageSizePagos={PAGE_SIZE_PAGOS}
      condicion={condicion}
      cotizacionVigente={cotizacion?.valor ?? null}
      cuentasDestino={cuentasDestino}
      fechaHoyIso={hoyISO()}
      puedePagar={puedePagar}
      puedeEditar={puedeEditar}
      puedeVerProveedor={puedeVerProveedor}
      puedeVerIngresos={puedeVerIngresos}
      backHref={backHref}
      fichaHref={fichaHref}
      volverHref={volverAqui}
    />
  )
}
