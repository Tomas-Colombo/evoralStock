import { redirect } from 'next/navigation'
import { Topbar } from '@/components/shell/Topbar'
import { listCategoriasActivas } from '@/lib/dal/inventario/categoria'
import { resolverCodigo } from '@/lib/dal/inventario/codigo'
import { listProductosParaBuscador } from '@/lib/dal/inventario/producto'
import { hasModuleAccess, hasPermission } from '@/lib/dal/guard'
import { countProductosCostoUsdVigentes } from '@/lib/dal/precios/cotizacion'
import { getReglaPrecio, listReglasPrecio } from '@/lib/dal/precios/regla'
import { listControlPreciosPaginado } from '@/lib/dal/precios/resolucion'
import { verifySession } from '@/lib/dal/session'
import { idProductoDeCodigoResuelto } from '@/lib/inventario/dominio/codigo'
import { resolverFiltroControl } from '@/lib/precios/dominio/motivo-precio'
import { safeBackHref } from '@/lib/utils/safeBackHref'
import { reglaIdSchema } from '@/lib/validation/precios'
import { ControlDePreciosView } from './_components/ControlDePreciosView'

const PAGE_SIZE = 50
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

interface PageProps {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}

export default async function ControlDePreciosPage(props: PageProps) {
  const [session, searchParams] = await Promise.all([
    verifySession(),
    props.searchParams,
  ])

  const canRevaluar = hasPermission(session, 'precios', 'editar_cotizacion')
  const puedeVerCostos = hasModuleAccess(session, 'inventario', 'ver_costos')
  const puedeVerMargenes = hasModuleAccess(session, 'precios', 'ver_margenes')
  const puedeEditarPrecios = hasPermission(session, 'precios', 'editar')
  const puedeAplicar = puedeEditarPrecios && puedeVerCostos && puedeVerMargenes

  const from = typeof searchParams.from === 'string' ? searchParams.from : undefined
  const q = typeof searchParams.q === 'string' ? searchParams.q.trim().slice(0, 100) : ''
  const rawCategoria = typeof searchParams.categoria === 'string' ? searchParams.categoria : ''
  const idCategoria = UUID.test(rawCategoria) ? rawCategoria : ''

  const rawRegla = typeof searchParams.regla === 'string' ? searchParams.regla : undefined
  const parsedRegla = rawRegla ? reglaIdSchema.safeParse({ idRegla: rawRegla }) : null
  const idReglaValido = parsedRegla?.success ? parsedRegla.data.idRegla : null

  const rawFiltro = typeof searchParams.filtro === 'string' ? searchParams.filtro : undefined
  const filtro = resolverFiltroControl(rawFiltro, {
    puedeVerCostos,
    puedeVerMargenes,
    tieneRegla: Boolean(idReglaValido),
  })

  const rawPagina = typeof searchParams.pagina === 'string' ? searchParams.pagina : '1'
  const pagina = Math.max(1, Number.parseInt(rawPagina, 10) || 1)

  const [cantidadUsd, reglaObj, reglasVigentes, categorias, catalogo] = await Promise.all([
    canRevaluar && puedeVerCostos
      ? countProductosCostoUsdVigentes(undefined, { puedeVerCostos })
      : Promise.resolve(null),
    idReglaValido && puedeVerMargenes
      ? getReglaPrecio(idReglaValido)
      : Promise.resolve(null),
    puedeVerMargenes ? listReglasPrecio({ tipoRegla: 'margen', incluirBaja: false }) : Promise.resolve([]),
    listCategoriasActivas(),
    listProductosParaBuscador(),
  ])

  let regla: { id: string; nombre: string } | undefined
  let aviso: string | undefined

  if (idReglaValido) {
    if (!puedeVerMargenes) {
      aviso = 'No tenés permiso para ver reglas de margen.'
    } else if (!reglaObj) {
      aviso = 'Esa regla ya no existe.'
    } else {
      regla = { id: reglaObj.id_regla, nombre: reglaObj.nombre }
    }
  }

  const params = new URLSearchParams()
  if (q) params.set('q', q)
  if (rawFiltro) params.set('filtro', filtro)
  if (idCategoria) params.set('categoria', idCategoria)
  if (idReglaValido) params.set('regla', idReglaValido)
  if (from) params.set('from', from)

  let rows: Awaited<ReturnType<typeof listControlPreciosPaginado>>['rows'] = []
  let total = 0
  let idProductoResuelto: string | null = null

  if (!aviso) {
    const res = await listControlPreciosPaginado({
      q,
      idCategoria: idCategoria || null,
      idRegla: idReglaValido,
      filtro,
      pagina,
      tamano: PAGE_SIZE,
    })
    rows = res.rows
    total = res.total

    if (q && rows.length === 0) {
      const codigo = await resolverCodigo(q, { nombre: false })
      if (codigo) {
        idProductoResuelto = idProductoDeCodigoResuelto(codigo)
        const porCodigo = await listControlPreciosPaginado({
          idProducto: idProductoResuelto,
          idCategoria: idCategoria || null,
          idRegla: idReglaValido,
          filtro,
          pagina,
          tamano: PAGE_SIZE,
        })
        rows = porCodigo.rows
        total = porCodigo.total
      }
    }

    if (pagina > 1 && rows.length === 0) {
      const qs = params.toString()
      redirect(qs ? `/precios/control?${qs}` : '/precios/control')
    }
  }

  if (pagina > 1) params.set('pagina', String(pagina))
  const volverHref = params.size > 0 ? `/precios/control?${params.toString()}` : '/precios/control'

  return (
    <>
      <Topbar title="Control de precios" session={session} backHref={safeBackHref(from, '/precios')} />
      <main className="flex-1 p-4 sm:p-6">
        <ControlDePreciosView
          rows={rows}
          total={total}
          pagina={pagina}
          pageSize={PAGE_SIZE}
          catalogo={catalogo}
          categorias={categorias}
          reglasVigentes={reglasVigentes}
          q={q}
          idProductoResuelto={idProductoResuelto}
          filtro={filtro}
          idCategoria={idCategoria}
          idRegla={idReglaValido ?? ''}
          canRevaluar={canRevaluar}
          cantidadUsd={cantidadUsd}
          puedeVerCostos={puedeVerCostos}
          puedeVerMargenes={puedeVerMargenes}
          puedeAplicar={puedeAplicar}
          regla={regla}
          aviso={aviso}
          volverHref={volverHref}
        />
      </main>
    </>
  )
}
