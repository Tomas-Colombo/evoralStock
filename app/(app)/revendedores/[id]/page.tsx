import { notFound } from 'next/navigation'
import { Topbar } from '@/components/shell/Topbar'
import { verifySession } from '@/lib/dal/session'
import { obtenerRevendedora } from '@/lib/dal/revendedoras/revendedora'
import { getComisionRevendedora } from '@/lib/dal/revendedoras/comisiones'
import { hasPermission } from '@/lib/dal/guard'
import { EditarRevendedoraForm } from './_components/EditarRevendedoraForm'
import { ComisionPropiaCard } from './_components/ComisionPropiaCard'
import { RevendedoraTabs } from './_components/RevendedoraTabs'
import { Card } from '@/components/ui/Card'

export default async function RevendedoraPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await verifySession()
  const { id } = await params
  const revendedora = await obtenerRevendedora(session, id)
  
  if (!revendedora) notFound()

  const canEdit = hasPermission(session, 'revendedoras', 'editar')
  const { resolucion, reglaPropia, reglaGeneral } = await getComisionRevendedora(revendedora.id_revendedora)

  return (
    <>
      <Topbar
        title={`${revendedora.nombre} ${revendedora.apellido}`}
        session={session}
        backHref="/revendedores"
      />
      <main className="flex-1 p-4 sm:p-6 space-y-6">
        <RevendedoraTabs idRevendedora={revendedora.id_revendedora} activeTab="resumen" />
        {/* A todo el ancho, un formulario de una sola columna estira los
            inputs de punta a punta: en pantallas grandes van lado a lado. */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
          <Card padding="none" className="p-6">
            <EditarRevendedoraForm revendedora={revendedora} />
          </Card>
          <ComisionPropiaCard
            idRevendedora={revendedora.id_revendedora}
            resolucion={resolucion}
            reglaPropia={reglaPropia}
            reglaGeneral={reglaGeneral}
            canEdit={canEdit}
          />
        </div>
      </main>
    </>
  )
}
