import { NextResponse, type NextRequest } from 'next/server'
import { AuthorizationError } from '@/lib/dal/errors'
import { puedeVerHistorialVentas, requireModuleRole } from '@/lib/dal/guard'
import { verifySession } from '@/lib/dal/session'
import { listVentasPeriodo } from '@/lib/dal/ventas/venta'
import { nombreCliente, type CanalVenta } from '@/lib/types/ventas'
import { resolverFiltroEstado } from '@/lib/ventas/dominio/estado'
import { formatearNumeroVenta } from '@/lib/ventas/dominio/formato-numero'
import { resolverPeriodoVentas } from '@/lib/ventas/dominio/periodo'
import { formaPagoLabel } from '@/lib/types/precios'
import { construirLibroExcel } from '@/lib/export/excel'

/**
 * GET /api/ventas/export?desde=YYYY-MM-DD&hasta=YYYY-MM-DD
 *
 * Excel (.xlsx) del período COMPLETO (no de la página visible del listado).
 * El rango es el mismo que el de `/ventas`: días calendario inclusivos, con el
 * mismo default (mes en curso) y la misma tolerancia a params inválidos.
 * `estado` también sigue al listado: sin param, exporta sin las anuladas.
 * Sin `ventas.ver_historial`, se fuerza al día de hoy.
 */
export async function GET(req: NextRequest) {
  let session: Awaited<ReturnType<typeof verifySession>>
  try {
    session = await verifySession()
    if (session.idRevendedora) {
      throw new AuthorizationError('no-permission')
    }
    await requireModuleRole(session, 'ventas', 'ver')
  } catch (e) {
    if (e instanceof AuthorizationError) {
      return NextResponse.json({ ok: false, reason: e.reason }, { status: 401 })
    }
    throw e
  }

  const params = req.nextUrl.searchParams
  const { desde, hasta, desdeIso, hastaExclusivoIso } = resolverPeriodoVentas({
    puedeVerHistorial: puedeVerHistorialVentas(session),
    desde: params.get('desde') ?? undefined,
    hasta: params.get('hasta') ?? undefined,
  })

  const canalParam = params.get('canal')?.trim()
  const canal =
    canalParam === 'local' || canalParam === 'revendedora'
      ? (canalParam as CanalVenta)
      : undefined

  const ventas = await listVentasPeriodo({
    desde: desdeIso,
    hastaExclusivo: hastaExclusivoIso,
    canal,
    estado: resolverFiltroEstado(params.get('estado')).estado,
  })

  const filas = ventas.map((v) => ({
    numero: formatearNumeroVenta(v.numero),
    fecha: new Date(v.fecha),
    cliente: nombreCliente(v.cliente),
    forma_pago: formaPagoLabel(v.forma_pago),
    lineas: v.lineas_count,
    total: Number(v.total),
    estado: v.estado_venta === 'anulada' ? 'Anulada' : 'Registrada',
  }))

  const libro = await construirLibroExcel({
    titulo: 'Ventas del período',
    subtitulo: `${desde} al ${hasta}`,
    hojas: [
      {
        nombre: 'Ventas',
        columnas: [
          { clave: 'numero', titulo: 'N°', tipo: 'texto' },
          { clave: 'fecha', titulo: 'Fecha', tipo: 'fecha' },
          { clave: 'cliente', titulo: 'Cliente', tipo: 'texto' },
          { clave: 'forma_pago', titulo: 'Forma de pago', tipo: 'texto' },
          { clave: 'lineas', titulo: 'Líneas', tipo: 'numero' },
          { clave: 'total', titulo: 'Total', tipo: 'moneda' },
          { clave: 'estado', titulo: 'Estado', tipo: 'texto' },
        ],
        filas,
      },
    ],
  })

  return new NextResponse(libro, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="ventas_${desde}_${hasta}.xlsx"`,
      // El archivo depende de la sesión (tenant) — que no quede en ningún cache.
      'Cache-Control': 'no-store',
    },
  })
}
