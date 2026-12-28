import { Topbar } from '@/components/shell/Topbar'
import { verifySession } from '@/lib/dal/session'
import { capacidades } from '@/lib/modulos/capacidades'
import { bloquesVisibles } from '@/lib/reportes/aplicacion/bloques'
import { hasModuleAccess } from '@/lib/dal/guard'
import {
  getContextoPeriodo,
  getFlujo,
  getPosicion,
  getResultados,
  getSerieMensual,
  getGastosPresupuesto,
  getRankingProductos,
} from '@/lib/dal/reportes/finanzas'
import {
  getResumenCuentaCorriente,
} from '@/lib/dal/cuenta-corriente/resumen'
import {
  getPerfilRevendedoras,
  getCumplimientoObjetivos,
  getResumenCanal,
} from '@/lib/dal/reportes/revendedoras'
import { FiltroPeriodo } from '@/components/shell/FiltroPeriodo'
import { formatearFecha, periodoAnterior } from '@/lib/fechas'
import { searchParamsReportesSchema } from '@/lib/validation/reportes'

import { resumenKpis } from '@/components/reportes/BloqueResumen'
import { BloqueGanancia } from '@/components/reportes/BloqueGanancia'
import { BloqueMovimientoPlata } from '@/components/reportes/BloqueMovimientoPlata'
import { GraficoTendencia } from '@/components/reportes/GraficoTendencia'
import { BloqueCobrar } from '@/components/reportes/BloqueCobrar'
import { BloqueError } from '@/components/reportes/BloqueError'
import { FilaBloques } from '@/components/reportes/FilaBloques'
import { BloqueMercaderia } from '@/components/reportes/BloqueMercaderia'
import { BloqueProveedores } from '@/components/reportes/BloqueProveedores'
import { BloqueGastos } from '@/components/reportes/BloqueGastos'
import { BloqueRanking } from '@/components/reportes/BloqueRanking'
import { BloqueRevendedoras } from '@/components/reportes/BloqueRevendedoras'

async function tryFetch<T>(promise: Promise<T>): Promise<{ ok: true; data: T } | { ok: false }> {
  try {
    const data = await promise
    return { ok: true, data }
  } catch {
    return { ok: false }
  }
}

export default async function ReportesPage(props: {
  searchParams: Promise<{ desde?: string; hasta?: string; limite?: string; orden?: string }>
}) {
  const session = await verifySession()
  const sp = await props.searchParams

  const contexto = await getContextoPeriodo()
  if (!contexto) throw new Error('No se pudo obtener el contexto del período')

  // Las fechas son obligatorias en el schema: sin ellas fallaba TODO el parse
  // y un `?orden=unidades` solo (sin período en la URL) se ignoraba. Se
  // completan con el mes en curso antes de validar.
  const parsed = searchParamsReportesSchema.safeParse({
    ...sp,
    desde: sp.desde ?? contexto.mes_desde,
    hasta: sp.hasta ?? contexto.mes_hasta,
  })

  const desde = parsed.success ? parsed.data.desde : contexto.mes_desde
  const hasta = parsed.success ? parsed.data.hasta : contexto.mes_hasta
  const prev = periodoAnterior(desde, hasta)
  const orden = parsed.success ? parsed.data.orden : 'ganancia'
  const limite = parsed.success ? parsed.data.limite : 5

  const puedeVerVentas = hasModuleAccess(session, 'ventas', 'ver')
  const puedeVerInventario = hasModuleAccess(session, 'inventario', 'ver')
  const puedeVerRevendedoras = hasModuleAccess(session, 'revendedoras', 'ver')
  // La tabla de Precios pide ver márgenes; sin eso, el mismo filtro está en Inventario.
  const hrefSinPrecio =
    hasModuleAccess(session, 'precios', 'ver') && hasModuleAccess(session, 'precios', 'ver_margenes')
      ? '/precios?gprecio=sin_precio#ganancia'
      : '/inventario?stock=sin_precio'
  const cap = capacidades(session.modulosHabilitados)
  const bloques = bloquesVisibles(session)
  const tieneGastos = bloques.includes('gastos')
  const puedeVerProveedores = bloques.includes('proveedores')
  const tieneConsignacionProv = cap.consignacionProveedor && hasModuleAccess(session, 'rendiciones', 'ver')
  const tieneCuentaCorrienteProv = cap.cuentaCorriente && hasModuleAccess(session, 'cuenta_corriente', 'ver')
  const idRevendedora = parsed.success ? parsed.data.id_revendedora : undefined

  // Las funciones rf_finanzas_* reciben fechas y tratan `hasta` como inclusivo:
  // se pasan tal cual. Sumarle un día (como en las consultas por timestamp)
  // metía el 1° del mes siguiente en el período y corría la serie mensual.
  const [
    resultadosReq, resultadosPrevReq,
    flujoReq, flujoPrevReq,
    posicionReq, serieReq,
    rankingReq, gastosReq,
    resumenCanalReq, perfilRevendedorasReq, objetivosReq,
    resumenCtaCteReq,
  ] = await Promise.all([
    tryFetch(getResultados(desde, hasta)),
    tryFetch(getResultados(prev.desde, prev.hasta)),
    tryFetch(getFlujo(desde, hasta)),
    tryFetch(getFlujo(prev.desde, prev.hasta)),
    tryFetch(getPosicion()),
    tryFetch(getSerieMensual(hasta, 12)),
    tryFetch(getRankingProductos(desde, hasta, limite, orden)),
    tieneGastos ? tryFetch(getGastosPresupuesto(hasta)) : Promise.resolve({ ok: false as const }),
    puedeVerRevendedoras ? tryFetch(getResumenCanal(desde, hasta)) : Promise.resolve({ ok: false as const }),
    puedeVerRevendedoras ? tryFetch(getPerfilRevendedoras(desde, hasta, idRevendedora)) : Promise.resolve({ ok: false as const }),
    puedeVerRevendedoras ? tryFetch(getCumplimientoObjetivos(desde, hasta, idRevendedora)) : Promise.resolve({ ok: false as const }),
    tieneCuentaCorrienteProv ? tryFetch(getResumenCuentaCorriente()) : Promise.resolve({ ok: false as const }),
  ])

  return (
    <>
      <Topbar
        title="Tablero financiero"
        subtitle={
          puedeVerVentas
            ? `Las flechas comparan con el período anterior de igual duración: ${formatearFecha(prev.desde)} al ${formatearFecha(prev.hasta)}.${
                desde <= contexto.hoy && contexto.hoy < hasta
                  ? ' El período elegido todavía no terminó, así que puede dar menos.'
                  : ''
              }`
            : undefined
        }
        session={session}
        filters={
          <FiltroPeriodo
            ariaLabel="Filtrar tablero por período"
            idPrefix="rp"
            desde={desde}
            hasta={hasta}
          />
        }
        kpis={
          puedeVerVentas && resultadosReq.ok && flujoReq.ok
            ? resumenKpis({
                resultados: resultadosReq.data!,
                resultadosPrev: resultadosPrevReq.ok ? resultadosPrevReq.data : null,
                flujo: flujoReq.data!,
                flujoPrev: flujoPrevReq.ok ? flujoPrevReq.data : null,
                posicion: posicionReq.ok ? posicionReq.data : null,
                tieneGastos,
              })
            : undefined
        }
      />
      <main className="flex-1 p-4 sm:p-6 space-y-6">
        {puedeVerVentas && !(resultadosReq.ok && flujoReq.ok) && <BloqueError />}

        <FilaBloques ancho="mitad">
          {resultadosReq.ok ? (
            <BloqueGanancia
              resultados={resultadosReq.data!}
              desde={desde}
              hasta={hasta}
              tieneGastos={tieneGastos}
            />
          ) : (
            <BloqueError />
          )}

          {flujoReq.ok ? (
            <BloqueMovimientoPlata
              flujo={flujoReq.data!}
              tieneGastos={tieneGastos}
              tieneConsignacion={cap.consignacionProveedor}
              tieneCuentaCorriente={cap.cuentaCorriente}
            />
          ) : (
            <BloqueError />
          )}
        </FilaBloques>

        {serieReq.ok ? (
          <GraficoTendencia serie={serieReq.data!} tieneGastos={tieneGastos} />
        ) : (
          <BloqueError />
        )}

        <FilaBloques ancho="tercio">
          {posicionReq.ok ? (
            <BloqueCobrar porCobrar={posicionReq.data?.por_cobrar ?? null} puedeVerVentas={puedeVerVentas} />
          ) : (
            <BloqueError />
          )}

          {puedeVerInventario && (
            posicionReq.ok ? (
              <BloqueMercaderia
                posicion={posicionReq.data!}
                tieneConsignacion={cap.consignacionProveedor}
                hrefSinPrecio={hrefSinPrecio}
              />
            ) : (
              <BloqueError />
            )
          )}

          {puedeVerProveedores && (
            <BloqueProveedores
              posicion={posicionReq.ok ? posicionReq.data! : null}
              errorConsignacion={!posicionReq.ok}
              tieneConsignacion={tieneConsignacionProv}
              tieneCuentaCorriente={tieneCuentaCorrienteProv}
              resumenCuentaCorriente={resumenCtaCteReq.ok ? resumenCtaCteReq.data : null}
              errorCuentaCorriente={tieneCuentaCorrienteProv && !resumenCtaCteReq.ok}
            />
          )}
        </FilaBloques>

        <FilaBloques ancho="mitad">
          {tieneGastos && (
            gastosReq.ok ? (
              <BloqueGastos presupuestos={gastosReq.data!} mesHasta={hasta} />
            ) : (
              <BloqueError />
            )
          )}
          
          {puedeVerInventario && (
            rankingReq.ok ? (
              <BloqueRanking ranking={rankingReq.data!} ordenActual={orden} />
            ) : (
              <BloqueError />
            )
          )}
        </FilaBloques>

        {puedeVerRevendedoras && (
          resumenCanalReq.ok && perfilRevendedorasReq.ok && objetivosReq.ok ? (
            <BloqueRevendedoras
              resumenCanal={resumenCanalReq.data}
              perfiles={perfilRevendedorasReq.data}
              objetivos={objetivosReq.data}
              desde={desde}
              hasta={hasta}
            />
          ) : (
            <BloqueError />
          )
        )}
      </main>
    </>
  )
}


