import { Topbar } from '@/components/shell/Topbar'
import { verifySession } from '@/lib/dal/session'
import { hasModuleAccess, hasPermission, puedeVerProveedores } from '@/lib/dal/guard'
import { listReglasPrecio } from '@/lib/dal/precios/regla'
import { listPlanesCuotas } from '@/lib/dal/precios/cuotas'
import { listCategoriasActivas } from '@/lib/dal/inventario/categoria'
import { listProductosParaBuscador } from '@/lib/dal/inventario/producto'
import { listProveedoresActivos } from '@/lib/dal/inventario/proveedor'
import { ReglasView } from './_components/ReglasView'
import { NuevaReglaModalButton } from './_components/NuevaReglaModalButton'

export default async function ReglasPage() {
  const session = await verifySession()
  const puedeVerMargenes = hasModuleAccess(session, 'precios', 'ver_margenes')
  const puedeVerCostos = hasModuleAccess(session, 'inventario', 'ver_costos')
  const verProveedores = puedeVerProveedores(session)
  const puedeEditarPrecios = hasPermission(session, 'precios', 'editar')
  const puedeEliminarPrecios = hasPermission(session, 'precios', 'eliminar')
  const puedeAplicar = puedeEditarPrecios && puedeVerCostos && puedeVerMargenes
  const puedeDeshacer = puedeEliminarPrecios
  const [rows, planesCuotas, categorias, proveedores, productos] = await Promise.all([
    listReglasPrecio({ incluirBaja: false }),
    listPlanesCuotas(),
    listCategoriasActivas(),
    verProveedores ? listProveedoresActivos() : Promise.resolve([]),
    listProductosParaBuscador(),
  ])

  return (
    <>
      <Topbar
        title="Reglas de precios"
        session={session}
        backHref="/precios"
        actions={
          <NuevaReglaModalButton
            categorias={categorias.map((c) => ({ id: c.id_categoria, nombre: c.nombre }))}
            proveedores={proveedores.map((p) => ({ id: p.id_proveedor, nombre: p.nombre }))}
            productos={productos.map((p) => ({
              id: p.id_producto,
              nombre: p.nombre,
              sku: p.sku,
            }))}
            puedeVerMargenes={puedeVerMargenes}
            puedeAplicar={puedeAplicar}
            puedeDeshacer={puedeDeshacer}
            puedeVerCostos={puedeVerCostos}
            puedeVerProveedores={verProveedores}
          />
        }
      />
      <main className="flex-1 p-4 sm:p-6">
        <ReglasView
          initial={rows}
          planesCuotas={planesCuotas}
          puedeVerMargenes={puedeVerMargenes}
        />
      </main>
    </>
  )
}
