import { redirect } from 'next/navigation'
import { BusquedaUrl } from '@/components/filtros/BusquedaUrl'
import { BandAction } from '@/components/shell/BandAction'
import { FiltroPeriodo } from '@/components/shell/FiltroPeriodo'
import { Topbar } from '@/components/shell/Topbar'
import { hasModuleAccess, puedeVerProveedores, requireModuleRole } from '@/lib/dal/guard'
import { AuthorizationError } from '@/lib/dal/errors'
import { verifySession } from '@/lib/dal/session'
import { proyectarIngresosConResumen } from '@/lib/inventario/dominio/proyeccion-costos'
import {
  INGRESOS_PAGE_SIZE,
  contarIngresosBorrador,
  listIngresosConResumen,
} from '@/lib/dal/inventario/ingreso'
import { listProveedores } from '@/lib/dal/inventario/proveedor'
import { esFechaValida, inicioDelDia, inicioDelDiaSiguiente } from '@/lib/fechas'
import { capacidades, tiposIngresoPermitidos } from '@/lib/modulos/capacidades'
import type { TipoIngreso } from '@/lib/types/inventario'
import { IngresosTable } from './_components/IngresosTable'

const TIPO_LABEL: Record<TipoIngreso, string> = {
  compra: 'Compra',
  consignacion: 'Consignación',
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/**
 * Listado de ingresos. Los filtros viven en la URL y se aplican en la query,
 * porque la tabla se pagina en el servidor. Sin params muestra todo el
 * historial; un param inválido se ignora.
 */
export default async function IngresosPage(props: {
  searchParams: Promise<{
    page?: string
    desde?: string
    hasta?: string
    proveedor?: string
    tipo?: string
    estado?: string
    remito?: string
  }>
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
  const searchParams = await props.searchParams
  const page = Math.max(1, Number.parseInt(searchParams.page ?? '1', 10) || 1)
  const puedeVerCostos = hasModuleAccess(session, 'inventario', 'ver_costos')
  const puedeCrear = hasModuleAccess(session, 'inventario', 'crear')
  const puedeEliminar = hasModuleAccess(session, 'inventario', 'eliminar')
  const verProveedores = puedeVerProveedores(session)
  const tipos = tiposIngresoPermitidos(capacidades(session.modulosHabilitados))

  const desde = esFechaValida(searchParams.desde) ? searchParams.desde : ''
  const hastaCruda = esFechaValida(searchParams.hasta) ? searchParams.hasta : ''
  const hasta = desde && hastaCruda && hastaCruda < desde ? desde : hastaCruda
  const idProveedor =
    verProveedores && searchParams.proveedor && UUID.test(searchParams.proveedor)
      ? searchParams.proveedor
      : ''
  const tipo = tipos.find((t) => t === searchParams.tipo) ?? ''
  const estado =
    searchParams.estado === 'confirmado' || searchParams.estado === 'borrador'
      ? searchParams.estado
      : ''
  const remito = searchParams.remito?.trim().slice(0, 60) ?? ''
  const hayFiltros = Boolean(desde || hasta || idProveedor || tipo || estado || remito)

  const filtros = {
    desde: desde ? inicioDelDia(desde) : undefined,
    hastaExclusivo: hasta ? inicioDelDiaSiguiente(hasta) : undefined,
    idProveedor: idProveedor || undefined,
    tipoIngreso: tipo || undefined,
    remito: remito || undefined,
  }
  const [{ rows: rowsRaw, total }, borradores, proveedores] = await Promise.all([
    listIngresosConResumen({
      ...filtros,
      page,
      pageSize: INGRESOS_PAGE_SIZE,
      confirmado: estado ? estado === 'confirmado' : undefined,
    }),
    // Con "Confirmado" elegido no hay borradores que contar.
    estado === 'confirmado' ? Promise.resolve(0) : contarIngresosBorrador(filtros),
    // Incluye los dados de baja: su historial de ingresos se sigue consultando.
    verProveedores ? listProveedores() : Promise.resolve([]),
  ])

  // Página que ya no existe: se vuelve a la primera sin perder los filtros.
  if (page > 1 && rowsRaw.length === 0) {
    const qs = new URLSearchParams(
      Object.entries({ desde, hasta, proveedor: idProveedor, tipo, estado, remito }).filter(
        ([, valor]) => valor,
      ),
    ).toString()
    redirect(qs ? `/inventario/ingresos?${qs}` : '/inventario/ingresos')
  }

  const rows = proyectarIngresosConResumen(rowsRaw, puedeVerCostos)

  return (
    <>
      <Topbar
        title="Ingresos de mercadería"
        session={session}
        backHref="/inventario"
        filters={
          <div className="flex flex-wrap items-end gap-3">
            <FiltroPeriodo
              ariaLabel="Filtrar ingresos"
              idPrefix="ingresos"
              desde={desde}
              hasta={hasta}
              paramPagina="page"
              extras={[
                ...(verProveedores
                  ? [
                      {
                        param: 'proveedor',
                        label: 'Proveedor',
                        value: idProveedor,
                        ancho: 'w-52',
                        options: [
                          { value: '', label: 'Todos' },
                          ...proveedores.map((p) => ({ value: p.id_proveedor, label: p.nombre })),
                        ],
                      },
                    ]
                  : []),
                ...(tipos.length > 1
                  ? [
                      {
                        param: 'tipo',
                        label: 'Tipo',
                        value: tipo,
                        ancho: 'w-36',
                        options: [
                          { value: '', label: 'Todos' },
                          ...tipos.map((t) => ({ value: t, label: TIPO_LABEL[t] })),
                        ],
                      },
                    ]
                  : []),
                {
                  param: 'estado',
                  label: 'Estado',
                  value: estado,
                  ancho: 'w-36',
                  options: [
                    { value: '', label: 'Todos' },
                    { value: 'confirmado', label: 'Confirmado' },
                    { value: 'borrador', label: 'Borrador' },
                  ],
                },
              ]}
            />
            <div className="w-full sm:w-64">
              <BusquedaUrl
                param="remito"
                valor={remito}
                placeholder="Buscar por N° de remito"
                paramPagina="page"
              />
            </div>
          </div>
        }
        kpis={[
          { label: 'Ingresos en el filtro', value: total.toLocaleString('es-AR') },
          { label: 'Confirmados', value: (total - borradores).toLocaleString('es-AR') },
          {
            label: 'Borradores',
            value: borradores.toLocaleString('es-AR'),
            tone: borradores > 0 ? 'warn' : 'default',
          },
        ]}
        actions={
          puedeCrear ? (
            <BandAction
              href="/inventario/ingresos/nuevo"
              tone="primary"
              title="Nuevo ingreso"
              description="Cargar mercadería de proveedor y actualizar stock."
            />
          ) : undefined
        }
      />
      <main className="flex-1 p-4 sm:p-6">
        <IngresosTable
          rows={rows}
          page={page}
          pageSize={INGRESOS_PAGE_SIZE}
          total={total}
          puedeVerCostos={puedeVerCostos}
          puedeCrear={puedeCrear}
          puedeEliminar={puedeEliminar}
          hayFiltros={hayFiltros}
        />
      </main>
    </>
  )
}
