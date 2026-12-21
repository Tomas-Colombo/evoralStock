import { notFound } from 'next/navigation'
import Link from 'next/link'
import { Topbar } from '@/components/shell/Topbar'
import { hasPermission, requireModuleRole } from '@/lib/dal/guard'
import { verifySession } from '@/lib/dal/session'
import { obtenerRevendedora } from '@/lib/dal/revendedoras/revendedora'
import { primeraVentaPendienteLiquidacion } from '@/lib/dal/revendedoras/liquidacion'
import { listarItemsEnPoderRevendedora } from '@/lib/dal/revendedoras/panel'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { DevolucionRevendedoraForm } from './_components/DevolucionRevendedoraForm'

export const metadata = {
  title: 'Devolución | Revendedores | Utopía',
}

export default async function DevolucionRevendedoraPage(props: { params: Promise<{ id: string }> }) {
  const session = await verifySession()
  await requireModuleRole(session, 'revendedoras', 'editar')

  const { id } = await props.params
  const [revendedora, res] = await Promise.all([
    obtenerRevendedora(session, id),
    listarItemsEnPoderRevendedora(id),
  ])
  if (!revendedora) notFound()

  const nombre = `${revendedora.nombre} ${revendedora.apellido}`
  const items = res.ok ? res.data : []

  // Sin piezas es también donde queda la pantalla después de devolver todo:
  // es el momento de cerrar cuentas, si vendió algo que todavía no se liquidó.
  const quedaPorLiquidar =
    items.length === 0 &&
    revendedora.activo &&
    hasPermission(session, 'revendedoras', 'liquidar') &&
    (await primeraVentaPendienteLiquidacion(id)) !== null

  return (
    <>
      <Topbar title={`Devolución · ${nombre}`} session={session} backHref="/revendedores" />
      <main className="flex-1 p-4 sm:p-6">
        {items.length === 0 ? (
          <Card padding="none" className="border-dashed p-10 text-center">
            <p className="font-display text-lg mb-2">Sin piezas para devolver</p>
            <p className="text-sm text-muted mb-4">
              {nombre} no tiene mercadería en su poder.
              {quedaPorLiquidar && ' Tiene ventas sin liquidar.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {quedaPorLiquidar && (
                <Link href={`/revendedores/${id}/liquidaciones/nueva`}>
                  <Button>Liquidar</Button>
                </Link>
              )}
              <Link href="/revendedores">
                <Button variant={quedaPorLiquidar ? 'secondary' : 'primary'}>
                  Volver a revendedores
                </Button>
              </Link>
            </div>
          </Card>
        ) : (
          <Card padding="none" className="p-6">
            <DevolucionRevendedoraForm idRevendedora={id} nombreRevendedora={nombre} items={items} />
          </Card>
        )}
      </main>
    </>
  )
}
