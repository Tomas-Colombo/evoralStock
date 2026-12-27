import { redirect } from 'next/navigation'
import { Topbar } from '@/components/shell/Topbar'
import { hasModuleAccess } from '@/lib/dal/guard'
import { verifySession } from '@/lib/dal/session'
import { listProveedoresPaginado } from '@/lib/dal/inventario/proveedor'
import { capacidades, tiposProveedorPermitidos } from '@/lib/modulos/capacidades'
import { parsearEstadoActivo } from '@/lib/utils/estadoActivo'
import { waMeLink } from '@/lib/utils/waMeLink'
import { ProveedoresTableClient } from './_components/ProveedoresTableClient'
import { NuevoProveedorModalButton } from './_components/NuevoProveedorModalButton'

const PAGE_SIZE = 25

export default async function ProveedoresPage(props: {
  searchParams: Promise<{ q?: string; tipo?: string; estado?: string; page?: string }>
}) {
  const session = await verifySession()
  const tipos = tiposProveedorPermitidos(capacidades(session.modulosHabilitados))
  const sp = await props.searchParams
  const busqueda = sp.q?.trim().slice(0, 100) ?? ''
  const tipo = tipos.find((t) => t === sp.tipo)
  const estado = parsearEstadoActivo(sp.estado)
  const page = Math.max(1, Number.parseInt(sp.page ?? '1', 10) || 1)

  const { rows, total } = await listProveedoresPaginado({
    page,
    pageSize: PAGE_SIZE,
    estado,
    tipo,
    search: busqueda,
  })

  // Página que ya no existe: se vuelve a la primera sin perder los filtros.
  if (page > 1 && rows.length === 0) {
    const qs = new URLSearchParams()
    if (busqueda) qs.set('q', busqueda)
    if (tipo) qs.set('tipo', tipo)
    if (estado !== 'activos') qs.set('estado', estado)
    const query = qs.toString()
    redirect(`/proveedores${query ? `?${query}` : ''}`)
  }

  return (
    <>
      <Topbar
        title="Proveedores"
        session={session}
        actions={
          <NuevoProveedorModalButton
            tiposPermitidos={tipos}
            puedeConfigurarCondicion={hasModuleAccess(session, 'cuenta_corriente', 'editar')}
          />
        }
      />
      <main className="flex-1 p-4 sm:p-6">
        <ProveedoresTableClient
          rows={rows.map((r) => ({ ...r, wa: waMeLink(r.telefono) }))}
          tiposPermitidos={tipos}
          busqueda={busqueda}
          tipo={tipo ?? ''}
          estado={estado}
          page={page}
          pageSize={PAGE_SIZE}
          total={total}
        />
      </main>
    </>
  )
}
