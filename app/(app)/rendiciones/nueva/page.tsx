import { Topbar } from '@/components/shell/Topbar'
import { hasModuleAccess } from '@/lib/dal/guard'
import { verifySession } from '@/lib/dal/session'
import { listProveedoresActivos } from '@/lib/dal/inventario/proveedor'
import { previewRendicion } from '@/lib/dal/rendiciones/rendicion'
import { NuevaRendicionView } from './NuevaRendicionView'

export default async function NuevaRendicionPage(props: {
  searchParams: Promise<{ prov?: string }>
}) {
  const session = await verifySession()
  const puedeVerProveedores = hasModuleAccess(session, 'inventario', 'ver_proveedores')
  const searchParams = await props.searchParams
  const proveedores = puedeVerProveedores ? await listProveedoresActivos() : []
  const idProv = puedeVerProveedores ? (searchParams.prov ?? '') : ''
  const preview = idProv ? await previewRendicion(idProv) : []

  return (
    <>
      <Topbar title="Generar rendición" session={session} backHref="/rendiciones" />
      <main className="flex-1 p-4 sm:p-6">
        <NuevaRendicionView
          proveedores={proveedores.map((p) => ({
            id: p.id_proveedor,
            nombre: p.nombre,
            tipo: p.tipo,
          }))}
          idProvSeleccionado={idProv}
          lineas={preview}
          puedeVerProveedores={puedeVerProveedores}
        />
      </main>
    </>
  )
}
