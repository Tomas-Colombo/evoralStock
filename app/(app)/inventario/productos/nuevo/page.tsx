import { redirect } from 'next/navigation'
import { Topbar } from '@/components/shell/Topbar'
import { verifySession } from '@/lib/dal/session'
import { hasModuleAccess, puedeVerProveedores } from '@/lib/dal/guard'
import { listCategoriasActivas } from '@/lib/dal/inventario/categoria'
import { listProductosSinCosto } from '@/lib/dal/inventario/producto'
import { listProveedoresActivos } from '@/lib/dal/inventario/proveedor'
import { leerCotizacionVigente } from '@/lib/dal/precios/cotizacion'
import { NuevoProductoForm } from './_components/NuevoProductoForm'
import { Card } from '@/components/ui/Card'
import { capacidades } from '@/lib/modulos/capacidades'

export default async function NuevoProductoPage() {
  const session = await verifySession()
  const puedeCargarCostos = hasModuleAccess(session, 'inventario', 'cargar_costos')
  const verProveedores = puedeVerProveedores(session)
  const consignacionHabilitada = capacidades(session.modulosHabilitados).consignacionProveedor
  const [categorias, productos, proveedores, cotizacion] = await Promise.all([
    listCategoriasActivas(),
    listProductosSinCosto(),
    verProveedores ? listProveedoresActivos() : Promise.resolve([]),
    leerCotizacionVigente().catch(() => null),
  ])
  if (categorias.length === 0) {
    // Sin categorías no se puede crear producto; mandamos a categorías.
    redirect('/inventario/categorias?e=needs-categoria')
  }
  return (
    <>
      <Topbar title="Nuevo producto" session={session} backHref="/inventario" />
      <main className="flex-1 p-4 sm:p-6">
        <Card padding="none" className="max-w-2xl p-6">
          <NuevoProductoForm
            categorias={categorias}
            productos={productos}
            proveedores={proveedores}
            cotizacion={cotizacion}
            puedeCargarCostos={puedeCargarCostos}
            consignacionHabilitada={consignacionHabilitada}
          />
        </Card>
      </main>
    </>
  )
}
