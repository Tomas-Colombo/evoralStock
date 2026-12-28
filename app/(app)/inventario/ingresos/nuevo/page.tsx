import { redirect } from 'next/navigation'
import { Topbar } from '@/components/shell/Topbar'
import { AuthorizationError } from '@/lib/dal/errors'
import { hasModuleAccess, puedeActualizarPrecio, puedeVerProveedores, requireModuleRole } from '@/lib/dal/guard'
import { verifySession } from '@/lib/dal/session'
import { getProveedor, listProveedoresActivos } from '@/lib/dal/inventario/proveedor'
import { listCondicionesProveedor } from '@/lib/dal/cuenta-corriente/condicion'
import { listCategoriasActivas } from '@/lib/dal/inventario/categoria'
import { getProducto, listProductosConDetalle, listProductosSinCosto } from '@/lib/dal/inventario/producto'
import { getIngresoCabecera, getMaxParteRemito } from '@/lib/dal/inventario/ingreso-partes'
import { getUltimoContextoIngresoProducto } from '@/lib/dal/inventario/item'
import { leerCotizacionVigente } from '@/lib/dal/precios/cotizacion'
import { capacidades, tiposIngresoPermitidos, tiposProveedorPermitidos } from '@/lib/modulos/capacidades'
import type { ProveedorCondicionPagoRow } from '@/lib/types/cuenta-corriente'
import type { TipoIngreso } from '@/lib/types/inventario'
import type { Moneda } from '@/lib/types/moneda'
import { hoyISO } from '@/lib/utils/hoy'
import { NuevoIngresoView } from './_components/NuevoIngresoView'
import { safeBackHref } from '@/lib/utils/safeBackHref'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function NuevoIngresoPage(props: {
  searchParams: Promise<{ producto?: string; agregarA?: string; from?: string }>
}) {
  const session = await verifySession()
  try {
    await requireModuleRole(session, 'inventario', 'crear')
  } catch (error) {
    if (error instanceof AuthorizationError) {
      redirect(`/no-autorizado?e=${error.reason}`)
    }
    throw error
  }
  const puedeCargarCostos = hasModuleAccess(session, 'inventario', 'cargar_costos')
  const puedeVerIngresos = hasModuleAccess(session, 'inventario', 'ver_ingresos')
  const verProveedores = puedeVerProveedores(session)
  const cap = capacidades(session.modulosHabilitados)
  const cuentaCorrienteHabilitada = cap.cuentaCorriente
  const puedeEditarCuentaCorriente =
    cuentaCorrienteHabilitada && hasModuleAccess(session, 'cuenta_corriente', 'editar')
  const tiposIngreso = tiposIngresoPermitidos(cap)
  const tiposProveedor = tiposProveedorPermitidos(cap)
  const { producto: idProductoParam, agregarA: agregarAParam, from } = await props.searchParams
  const backHref = safeBackHref(from, '/inventario')

  let agregarAInicial: {
    idIngreso: string
    idProveedor: string | null
    tipoIngreso: TipoIngreso
    numeroRemito: string
    siguienteParte: number
    condicionPago?: 'contado' | 'cuenta_corriente'
    moneda?: Moneda | null
    fechaVencimiento?: string | null
  } | null = null
  if (agregarAParam && UUID_RE.test(agregarAParam)) {
    const origen = await getIngresoCabecera(agregarAParam).catch(() => null)
    if (
      origen &&
      origen.confirmado &&
      origen.cancelado_at == null &&
      origen.numero_remito &&
      tiposIngreso.includes(origen.tipo_ingreso)
    ) {
      const maxParte = await getMaxParteRemito({
        idProveedor: origen.id_proveedor,
        numeroRemito: origen.numero_remito,
      }).catch(() => origen.numero_parte)
      agregarAInicial = {
        idIngreso: origen.id_ingreso,
        idProveedor: origen.id_proveedor,
        tipoIngreso: origen.tipo_ingreso,
        numeroRemito: origen.numero_remito,
        siguienteParte: maxParte + 1,
        condicionPago: origen.condicion_pago ?? 'contado',
        moneda: origen.moneda ?? null,
        fechaVencimiento: origen.fecha_vencimiento ?? null,
      }
    }
  }

  // Todo se carga en una sola pantalla: proveedores para la cabecera y
  // productos/categorías para la carga de líneas (PDF o a mano). El ingreso
  // puede ser «sin proveedor», y el proveedor se crea inline desde el form.
  const [proveedores, productos, categorias, cotizacion, condicionesProveedor] = await Promise.all([
    verProveedores ? listProveedoresActivos() : Promise.resolve([]),
    puedeCargarCostos
      ? listProductosConDetalle({ soloActivos: true })
      : listProductosSinCosto({ soloActivos: true }),
    listCategoriasActivas(),
    leerCotizacionVigente().catch(() => null),
    cuentaCorrienteHabilitada ? listCondicionesProveedor() : Promise.resolve([] as ProveedorCondicionPagoRow[]),
  ])

  if (
    agregarAInicial &&
    verProveedores &&
    agregarAInicial.idProveedor &&
    !proveedores.some((p) => p.id_proveedor === agregarAInicial.idProveedor)
  ) {
    const provInactivo = await getProveedor(agregarAInicial.idProveedor).catch(() => null)
    if (provInactivo) proveedores.push(provInactivo)
  }

  // Modo restock: si viene ?producto=<id>, prefiliamos la línea con ese
  // producto vinculado y bloqueamos el proveedor (mono-proveedor por producto).
  // Arrastramos proveedor y tipo del último ingreso siempre (el proveedor fijo
  // sostiene el mono-proveedor por producto); el costo solo si puedeCargarCostos.
  let prefill: {
    idProducto: string
    idProveedor: string | null
    tipoIngreso: TipoIngreso
    costoUnitario: number | null
  } | null = null
  if (idProductoParam) {
    const [prod, ultimo] = await Promise.all([
      getProducto(idProductoParam),
      getUltimoContextoIngresoProducto(idProductoParam),
    ])
    if (prod) {
      const tipoPrefill = ultimo?.tipoIngreso && tiposIngreso.includes(ultimo.tipoIngreso)
        ? ultimo.tipoIngreso
        : tiposIngreso[0]

      prefill = {
        idProducto: prod.id_producto,
        idProveedor: ultimo?.proveedor?.id_proveedor ?? null,
        tipoIngreso: tipoPrefill,
        costoUnitario: puedeCargarCostos ? (ultimo?.costoUnitario ?? null) : null,
      }
    }
  }

  return (
    <>
      <Topbar
        title={prefill ? 'Restock de producto' : 'Nuevo ingreso'}
        session={session}
        backHref={backHref}
      />
      <main className="flex-1 p-4 sm:p-6">
        <NuevoIngresoView
          proveedores={proveedores}
          productos={productos}
          categorias={categorias}
          prefill={prefill}
          agregarAInicial={agregarAInicial}
          tiposIngreso={tiposIngreso}
          tiposProveedor={tiposProveedor}
          cotizacion={cotizacion}
          puedeCargarCostos={puedeCargarCostos}
          puedeActualizarPrecio={puedeActualizarPrecio(session)}
          puedeVerProveedores={verProveedores}
          puedeVerIngresos={puedeVerIngresos}
          cuentaCorrienteHabilitada={cuentaCorrienteHabilitada}
          puedeEditarCuentaCorriente={puedeEditarCuentaCorriente}
          condicionesProveedor={condicionesProveedor}
          fechaHoyIso={hoyISO()}
          backHref={backHref}
        />
      </main>
    </>
  )
}
