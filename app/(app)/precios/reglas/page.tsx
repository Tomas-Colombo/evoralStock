import { Topbar } from '@/components/shell/Topbar'
import { verifySession } from '@/lib/dal/session'
import { hasModuleAccess, hasPermission, puedeVerProveedores } from '@/lib/dal/guard'
import { listReglasPrecio } from '@/lib/dal/precios/regla'
import { listPlanesCuotas } from '@/lib/dal/precios/cuotas'
import { listCategoriasActivas } from '@/lib/dal/inventario/categoria'
import { listProductosParaBuscador } from '@/lib/dal/inventario/producto'
import { listProveedoresActivos } from '@/lib/dal/inventario/proveedor'
import { parsearFiltroAlcance, parsearFiltroTipo } from '@/lib/precios/dominio/filtro-reglas'
import { safeBackHref } from '@/lib/utils/safeBackHref'
import { reglaIdSchema } from '@/lib/validation/precios'
import { ReglasView } from './_components/ReglasView'
import { NuevaReglaModalButton } from './_components/NuevaReglaModalButton'

export default async function ReglasPage(props: {
  searchParams: Promise<{ tipo?: string; alcance?: string; regla?: string; from?: string | string[] }>
}) {
  const session = await verifySession()
  const sp = await props.searchParams
  const puedeVerMargenes = hasModuleAccess(session, 'precios', 'ver_margenes')
  const tipo = parsearFiltroTipo(sp.tipo, puedeVerMargenes)
  const alcance = parsearFiltroAlcance(sp.alcance)
  const reglaPedida = reglaIdSchema.safeParse({ idRegla: sp.regla })
  const from = typeof sp.from === 'string' ? sp.from : undefined
  const puedeVerCostos = hasModuleAccess(session, 'inventario', 'ver_costos')
  const verProveedores = puedeVerProveedores(session)
  const puedeEditarPrecios = hasPermission(session, 'precios', 'editar')
  const puedeEliminarPrecios = hasPermission(session, 'precios', 'eliminar')
  const puedeAplicar = puedeEditarPrecios && puedeVerCostos && puedeVerMargenes
  const puedeDeshacer = puedeEliminarPrecios
  const [rows, planesCuotas, categorias, proveedores, productos] = await Promise.all([
    listReglasPrecio({ incluirBaja: false, tipoRegla: tipo, alcance }),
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
        backHref={safeBackHref(from, '/precios')}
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
          rows={rows}
          tipo={tipo}
          alcance={alcance}
          idRegla={reglaPedida.success ? reglaPedida.data.idRegla : null}
          planesCuotas={planesCuotas}
          puedeVerMargenes={puedeVerMargenes}
        />
      </main>
    </>
  )
}
