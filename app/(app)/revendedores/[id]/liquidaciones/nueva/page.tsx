import { notFound } from 'next/navigation'
import { Topbar } from '@/components/shell/Topbar'
import { requireModuleRole } from '@/lib/dal/guard'
import { verifySession } from '@/lib/dal/session'
import { obtenerRevendedora } from '@/lib/dal/revendedoras/revendedora'
import {
  previewLiquidacion,
  primeraVentaPendienteLiquidacion,
} from '@/lib/dal/revendedoras/liquidacion'
import { esFechaValida } from '@/lib/fechas'
import { hoyISO } from '@/lib/utils/hoy'
import { postergadosSchema } from '@/lib/validation/revendedoras'
import { NuevaLiquidacionView } from './_components/NuevaLiquidacionView'

export default async function NuevaLiquidacionPage(props: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ desde?: string; hasta?: string; postergar?: string }>
}) {
  const session = await verifySession()
  await requireModuleRole(session, 'revendedoras', 'liquidar')

  const { id } = await props.params
  const sp = await props.searchParams

  const revendedora = await obtenerRevendedora(session, id)
  if (!revendedora) notFound()

  // Por defecto se liquida TODO lo pendiente, sin importar de qué
  // consignación salió: desde la venta más vieja sin liquidar hasta hoy. Con
  // el mes en curso, lo vendido antes quedaba afuera sin que se notara. Lo
  // que no se quiera liquidar ahora se posterga o se descarta línea por línea.
  const hasta = esFechaValida(sp.hasta) ? sp.hasta! : hoyISO()
  let desde = hasta
  if (esFechaValida(sp.desde)) {
    desde = sp.desde!
  } else {
    const primera = await primeraVentaPendienteLiquidacion(id)
    if (primera) desde = hoyISO(new Date(primera))
  }

  // Un id inválido o una lista manipulada no rompe la pantalla: se ignora.
  const postergadosRes = postergadosSchema.safeParse(
    sp.postergar ? sp.postergar.split(',').filter(Boolean) : [],
  )
  const postergados = postergadosRes.success ? postergadosRes.data : []

  const prevRes = await previewLiquidacion({
    id_revendedora: id,
    desde,
    hasta,
    postergados,
  })

  const preview = prevRes.ok
    ? prevRes.data
    : {
        cantidad_lineas: 0,
        monto_vendido: 0,
        porcentaje_resuelto: 0,
        monto_comision: 0,
        monto_a_cobrar: 0,
        lineas: [],
      }

  return (
    <>
      <Topbar
        title={`Nueva liquidación · ${revendedora.nombre} ${revendedora.apellido}`}
        session={session}
        backHref={`/revendedores/${id}/liquidaciones`}
      />
      <main className="flex-1 p-4 sm:p-6">
        <NuevaLiquidacionView
          revendedora={revendedora}
          desde={desde}
          hasta={hasta}
          preview={preview}
        />
      </main>
    </>
  )
}
