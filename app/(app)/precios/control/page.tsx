import { Topbar } from '@/components/shell/Topbar'
import { verifySession } from '@/lib/dal/session'
import { hasModuleAccess, hasPermission } from '@/lib/dal/guard'
import { proyectarControlDePrecios } from '@/lib/precios/dominio/proyeccion'
import { listControlDePrecios } from '@/lib/dal/precios/resolucion'
import { countProductosCostoUsdVigentes } from '@/lib/dal/precios/cotizacion'
import { getReglaPrecio, listReglasPrecio } from '@/lib/dal/precios/regla'
import { reglaIdSchema } from '@/lib/validation/precios'
import { safeBackHref } from '@/lib/utils/safeBackHref'
import { ControlDePreciosView } from './_components/ControlDePreciosView'

interface PageProps {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}

export default async function ControlDePreciosPage(props: PageProps) {
  const [session, searchParams] = await Promise.all([
    verifySession(),
    props.searchParams,
  ])

  const canRevaluar = hasPermission(session, 'precios', 'editar_cotizacion')
  const puedeVerCostos = hasModuleAccess(session, 'inventario', 'ver_costos')
  const puedeVerMargenes = hasModuleAccess(session, 'precios', 'ver_margenes')
  const puedeEditarPrecios = hasPermission(session, 'precios', 'editar')
  const puedeAplicar = puedeEditarPrecios && puedeVerCostos && puedeVerMargenes

  const from = typeof searchParams.from === 'string' ? searchParams.from : undefined
  const rawRegla = typeof searchParams.regla === 'string' ? searchParams.regla : undefined
  const parsedRegla = rawRegla ? reglaIdSchema.safeParse({ idRegla: rawRegla }) : null
  const idReglaValido = parsedRegla?.success ? parsedRegla.data.idRegla : null
  // Sin costos o márgenes la proyección viene en null y el filtro no tendría qué comparar.
  const filtroInicial =
    searchParams.filtro === 'regla-no-aplicada' && puedeVerCostos && puedeVerMargenes
      ? ('regla-no-aplicada' as const)
      : undefined

  const [rows, cantidadUsd, reglaObj, reglasVigentes] = await Promise.all([
    listControlDePrecios(),
    canRevaluar && puedeVerCostos
      ? countProductosCostoUsdVigentes(undefined, { puedeVerCostos })
      : Promise.resolve(null),
    idReglaValido && puedeVerMargenes
      ? getReglaPrecio(idReglaValido)
      : Promise.resolve(null),
    // Nombres para el selector de "Regla no aplicada": la fila trae el de la regla
    // aplicada, no el de la que falta aplicar. Con ?regla= ya hay una sola.
    !idReglaValido && puedeVerCostos && puedeVerMargenes
      ? listReglasPrecio({ incluirBaja: false })
      : Promise.resolve([]),
  ])
  const nombresRegla = Object.fromEntries(reglasVigentes.map((r) => [r.id_regla, r.nombre]))

  const proyectadas = proyectarControlDePrecios(rows, { puedeVerCostos, puedeVerMargenes })

  let initial = proyectadas
  let regla: { id: string; nombre: string } | undefined
  let aviso: string | undefined

  if (idReglaValido) {
    if (!puedeVerMargenes) {
      initial = []
      aviso = 'No tenés permiso para ver reglas de margen.'
    } else if (!reglaObj) {
      initial = []
      aviso = 'Esa regla ya no existe.'
    } else {
      initial = proyectadas.filter((r) => r.id_regla_margen_resuelta === idReglaValido)
      regla = { id: reglaObj.id_regla, nombre: reglaObj.nombre }
    }
  }

  return (
    <>
      <Topbar title="Control de precios" session={session} backHref={safeBackHref(from, '/precios')} />
      <main className="flex-1 p-4 sm:p-6">
        <ControlDePreciosView
          key={`${idReglaValido ?? 'todos'}:${filtroInicial ?? ''}`}
          initial={initial}
          canRevaluar={canRevaluar}
          cantidadUsd={cantidadUsd}
          puedeVerCostos={puedeVerCostos}
          puedeVerMargenes={puedeVerMargenes}
          puedeAplicar={puedeAplicar}
          regla={regla}
          aviso={aviso}
          filtroInicial={filtroInicial}
          nombresRegla={nombresRegla}
        />
      </main>
    </>
  )
}
