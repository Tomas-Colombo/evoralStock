import { Topbar } from '@/components/shell/Topbar'
import { verifySession } from '@/lib/dal/session'
import { esFechaValida, inicioDelDia, inicioDelDiaSiguiente } from '@/lib/fechas'
import {
  listAuditoria,
  listEntidadesAuditoria,
} from '@/lib/dal/administracion/administracion'
import { AuditoriaView } from './_components/AuditoriaView'

const PAGE_SIZE = 20

export default async function AuditoriaPage(props: {
  searchParams: Promise<{ entidad?: string; desde?: string; hasta?: string; page?: string }>
}) {
  const session = await verifySession()
  const sp = await props.searchParams
  const desde = esFechaValida(sp.desde) ? sp.desde : ''
  const hasta = esFechaValida(sp.hasta) ? sp.hasta : ''
  const page = Math.max(1, Number(sp.page ?? '1') || 1)
  const [auditoriaPage, entidades] = await Promise.all([
    listAuditoria({
      entidad: sp.entidad,
      desde: desde ? inicioDelDia(desde) : undefined,
      hastaExclusivo: hasta ? inicioDelDiaSiguiente(hasta) : undefined,
      page,
      pageSize: PAGE_SIZE,
    }),
    listEntidadesAuditoria(),
  ])

  return (
    <>
      <Topbar title="Auditoría" session={session} backHref="/administracion" />
      <main className="flex-1 p-4 sm:p-6">
        <AuditoriaView
          rows={auditoriaPage.rows}
          entidades={entidades}
          filtros={{
            entidad: sp.entidad ?? '',
            desde,
            hasta,
          }}
          page={page}
          pageSize={PAGE_SIZE}
          total={auditoriaPage.total}
        />
      </main>
    </>
  )
}
