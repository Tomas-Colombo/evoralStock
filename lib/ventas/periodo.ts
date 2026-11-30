import { esFechaValida, inicioDelDia, inicioDelDiaSiguiente, mesActual } from '@/lib/fechas'
import { hoyISO } from '@/lib/utils/hoy'

export interface PeriodoVentasResuelto {
  desde: string
  hasta: string
  desdeIso: string
  hastaExclusivoIso: string
  restringidoAHoy: boolean
}

/**
 * Resuelve el período efectivo para `/ventas` y `/api/ventas/export`.
 * Sin `ventas.ver_historial`, ignora `desde`/`hasta` de la URL y fuerza
 * el día de hoy en la zona horaria del comercio (`hoyISO()`).
 */
export function resolverPeriodoVentas(opts: {
  puedeVerHistorial: boolean
  desde?: string
  hasta?: string
  hoy?: string
}): PeriodoVentasResuelto {
  const hoy = opts.hoy ?? hoyISO()
  if (!opts.puedeVerHistorial) {
    return {
      desde: hoy,
      hasta: hoy,
      desdeIso: inicioDelDia(hoy),
      hastaExclusivoIso: inicioDelDiaSiguiente(hoy),
      restringidoAHoy: true,
    }
  }

  const porDefecto = mesActual()
  const desde = esFechaValida(opts.desde) ? opts.desde : porDefecto.desde
  const hastaCrudo = esFechaValida(opts.hasta) ? opts.hasta : porDefecto.hasta
  const hasta = hastaCrudo < desde ? desde : hastaCrudo
  return {
    desde,
    hasta,
    desdeIso: inicioDelDia(desde),
    hastaExclusivoIso: inicioDelDiaSiguiente(hasta),
    restringidoAHoy: false,
  }
}
