import { redirect } from 'next/navigation'
import { BandAction } from '@/components/shell/BandAction'
import { Topbar } from '@/components/shell/Topbar'
import { hasModuleAccess, puedeVerHistorialVentas } from '@/lib/dal/guard'
import { verifySession } from '@/lib/dal/session'
import { listReglasPrecio } from '@/lib/dal/precios/regla'
import { getPreciosResumen } from '@/lib/dal/precios/resolucion'
import { listGananciaPorProductoPaginado } from '@/lib/dal/reportes/reportes'
import { listCategoriasActivas } from '@/lib/dal/inventario/categoria'
import { listProductosParaBuscador } from '@/lib/dal/inventario/producto'
import { resolverCodigo } from '@/lib/dal/inventario/codigo'
import { idProductoDeCodigoResuelto } from '@/lib/inventario/dominio/codigo'
import { parsearFiltroPrecio } from '@/lib/precios/dominio/filtro-precio'
import { GananciaProyectadaClient } from './_components/GananciaProyectadaClient'
import { TarjetasConfigPrecios } from './_components/TarjetasConfigPrecios'

const GANANCIA_PAGE_SIZE = 20
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

async function buscarGanancia({
  busqueda,
  ...filtros
}: Parameters<typeof listGananciaPorProductoPaginado>[0]) {
  const porTexto = await listGananciaPorProductoPaginado({ busqueda, ...filtros })
  if (!busqueda || porTexto.rows.length > 0) return porTexto

  const codigo = await resolverCodigo(busqueda, { nombre: false })
  if (!codigo) return porTexto
  return listGananciaPorProductoPaginado({
    ...filtros,
    idProducto: idProductoDeCodigoResuelto(codigo),
  })
}

export default async function PreciosHome(props: {
  searchParams: Promise<{ gq?: string; gcat?: string; gprecio?: string; gpage?: string }>
}) {
  const session = await verifySession()
  const puedeVerMargenes = hasModuleAccess(session, 'precios', 'ver_margenes')
  const sp = await props.searchParams
  const page = Math.max(1, Number.parseInt(sp.gpage ?? '1', 10) || 1)

  const busqueda = sp.gq?.trim().slice(0, 100) ?? ''
  const filtroPrecio = parsearFiltroPrecio(sp.gprecio)
  const idCategoria = sp.gcat && UUID.test(sp.gcat) ? sp.gcat : ''

  const [reglas, resumen, ganancia, categorias, catalogo] = await Promise.all([
    listReglasPrecio(),
    getPreciosResumen(),
    puedeVerMargenes
      ? buscarGanancia({ busqueda, idCategoria, filtroPrecio, page, pageSize: GANANCIA_PAGE_SIZE })
      : Promise.resolve({ rows: [], total: 0 }),
    listCategoriasActivas(),
    puedeVerMargenes ? listProductosParaBuscador() : Promise.resolve([]),
  ])

  const { desactualizados, sinPrecio, conRegla } = resumen

  const params = new URLSearchParams()
  if (busqueda) params.set('gq', busqueda)
  if (idCategoria) params.set('gcat', idCategoria)
  if (filtroPrecio) params.set('gprecio', filtroPrecio)

  if (puedeVerMargenes && page > 1 && ganancia.rows.length === 0) {
    redirect(`/precios?${params.toString()}`)
  }
  if (page > 1) params.set('gpage', String(page))
  const volverHref = `/precios${params.size > 0 ? `?${params.toString()}` : ''}#ganancia`

  return (
    <>
      <Topbar
        title="Precios y Cuentas"
        subtitle="Cascada de precios: producto › categoría › proveedor › global"
        session={session}
        actions={
          <>
            <BandAction
              href="/precios/control"
              tone="primary"
              title="Control de precios"
              description="Ver productos desactualizados y aplicar recálculo (individual o masivo)."
            />
            {puedeVerHistorialVentas(session) && (
              <BandAction href="/precios/descuentos" title="Descuentos otorgados" />
            )}
          </>
        }
        kpis={[
          { label: 'Reglas activas', value: reglas.length.toString() },
          { label: 'Precios pendientes', value: desactualizados.toString(), tone: desactualizados > 0 ? 'warn' : 'default' },
          { label: 'Sin precio', value: sinPrecio.toString(), tone: sinPrecio > 0 ? 'warn' : 'default' },
          { label: 'Con margen aplicado', value: conRegla.toString() },
        ]}
      />
      <main className="flex-1 p-4 sm:p-6 space-y-6">
        <TarjetasConfigPrecios />

        {puedeVerMargenes && (
          <section id="ganancia" className="scroll-mt-24 space-y-3">
            <h2 className="font-display text-lg">Ganancia proyectada por producto</h2>
            <GananciaProyectadaClient
              rows={ganancia.rows}
              catalogo={catalogo}
              categorias={categorias}
              initialSearch={busqueda}
              initialCategoria={idCategoria}
              initialPrecio={filtroPrecio}
              page={page}
              pageSize={GANANCIA_PAGE_SIZE}
              total={ganancia.total}
              volverHref={volverHref}
            />
          </section>
        )}
      </main>
    </>
  )
}
