import { Topbar } from '@/components/shell/Topbar'
import { verifySession } from '@/lib/dal/session'
import { listClientesPaginado } from '@/lib/dal/clientes/cliente'
import { ORDEN_CLIENTES_LABEL, type OrdenClientes } from '@/lib/types/clientes'
import { parsearEstadoActivo } from '@/lib/utils/estadoActivo'
import { ClientesTable } from './_components/ClientesTable'
import { NuevoClienteModalButton } from './_components/NuevoClienteModalButton'

const PAGE_SIZE = 25

/** Sólo se acepta un orden del catálogo: el resto cae al default. */
function parseOrden(raw: string | undefined): OrdenClientes {
  return raw && raw in ORDEN_CLIENTES_LABEL ? (raw as OrdenClientes) : 'apellido_asc'
}

export default async function ClientesPage(props: {
  searchParams: Promise<{ q?: string; orden?: string; estado?: string; page?: string }>
}) {
  const session = await verifySession()
  const searchParams = await props.searchParams
  const orden = parseOrden(searchParams.orden)
  const estado = parsearEstadoActivo(searchParams.estado)
  const page = Math.max(1, Number(searchParams.page ?? '1') || 1)

  let { rows, total } = await listClientesPaginado({
    page,
    pageSize: PAGE_SIZE,
    estado,
    search: searchParams.q,
    orden,
  })

  // Si se dio de baja el último cliente de la última página, reconsultamos
  // la última página real para no mostrar una tabla vacía ni un error.
  const ultimaPagina = Math.max(1, Math.ceil(total / PAGE_SIZE))
  let paginaEfectiva = page
  if (page > ultimaPagina) {
    paginaEfectiva = ultimaPagina
    if (total > 0) {
      const reconsulta = await listClientesPaginado({
        page: paginaEfectiva,
        pageSize: PAGE_SIZE,
        estado,
        search: searchParams.q,
        orden,
      })
      rows = reconsulta.rows
      total = reconsulta.total
    }
  }

  return (
    <>
      <Topbar
        title="Clientes"
        session={session}
        actions={<NuevoClienteModalButton />}
      />
      <main className="flex-1 p-4 sm:p-6">
        <ClientesTable
          rows={rows}
          initialSearch={searchParams.q ?? ''}
          orden={orden}
          estado={estado}
          page={paginaEfectiva}
          pageSize={PAGE_SIZE}
          total={total}
        />
      </main>
    </>
  )
}
