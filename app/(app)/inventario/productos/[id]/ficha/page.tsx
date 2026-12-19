import { notFound } from 'next/navigation'
import { Topbar } from '@/components/shell/Topbar'
import { hasModuleAccess } from '@/lib/dal/guard'
import { verifySession } from '@/lib/dal/session'
import { getCategoria, listCategoriasActivas } from '@/lib/dal/inventario/categoria'
import { getContextoCorreccionProducto } from '@/lib/dal/inventario/correccion-costo'
import { getProducto } from '@/lib/dal/inventario/producto'
import { listItemsByProducto } from '@/lib/dal/inventario/item'
import { obtenerStockPorTenencia } from '@/lib/dal/revendedoras/consignacion'
import { FichaProductoView } from './_components/FichaProductoView'

/**
 * Ficha de solo-lectura del producto (estado + talles + stock por talle).
 * Es una vista distinta de /inventario/productos/[id] (que es el editor)
 * y de /inventario/ficha/[qr] (que es la ficha por ítem escaneado).
 */
export default async function FichaProductoPage(props: {
  params: Promise<{ id: string }>
}) {
  const session = await verifySession()
  const { id } = await props.params
  const puedeVerCostos = hasModuleAccess(session, 'inventario', 'ver_costos')
  const puedeCargarCostos = hasModuleAccess(session, 'inventario', 'cargar_costos')
  const puedeCrear = hasModuleAccess(session, 'inventario', 'crear')
  const puedeCorregirCosto = puedeCrear && puedeCargarCostos && puedeVerCostos
  const puedeVerRevendedoras = hasModuleAccess(session, 'revendedoras', 'ver')
  const puedeCrearIngreso =
    hasModuleAccess(session, 'inventario', 'ver_ingresos') && puedeCrear

  const producto = await getProducto(id)
  if (!producto) notFound()

  const [categoria, categorias, items, ctxCosto, tenencia] = await Promise.all([
    getCategoria(producto.id_categoria),
    listCategoriasActivas(),
    listItemsByProducto(id),
    puedeVerCostos ? getContextoCorreccionProducto(id) : Promise.resolve(null),
    puedeVerRevendedoras ? obtenerStockPorTenencia(id) : Promise.resolve([]),
  ])

  // stock_disponible / stock_total: los derivamos de los items para no
  // depender del RPC de listado (que trae toda la tabla).
  const stockDisponible = items.filter((it) => it.estado_item === 'disponible').length
  const stockTotal = items.filter(
    (it) => it.estado_item !== 'baja' && it.estado_item !== 'devuelto',
  ).length

  return (
    <>
      <Topbar
        title={`Producto: ${producto.nombre}`}
        session={session}
        backHref="/inventario"
      />
      <main className="flex-1 p-4 sm:p-6">
        <div className="mx-auto max-w-4xl">
          <FichaProductoView
            producto={producto}
            categoria={categoria}
            categorias={categorias}
            items={items}
            stockDisponible={stockDisponible}
            stockTotal={stockTotal}
            puedeCrearIngreso={puedeCrearIngreso}
            costoVigente={ctxCosto?.vigente ?? null}
            puedeCorregirCosto={puedeCorregirCosto}
            tenencias={tenencia[0]?.por_revendedora ?? []}
          />
        </div>
      </main>
    </>
  )
}
