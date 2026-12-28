/**
 * Utilidades de fecha compartidas entre server y client components.
 *
 * Regla de oro acá: NUNCA usar `toISOString()` para obtener un día calendario.
 * `toISOString()` convierte a UTC, así que a las 21:30 en Argentina (UTC-3)
 * devuelve el día SIGUIENTE. Para un local que vende de tarde eso significa
 * registrar y filtrar ventas con la fecha equivocada. `aFechaLocal` usa los
 * getters locales, que es lo correcto para un día calendario.
 */
import { hoyISO, ZONA_HORARIA } from '@/lib/utils/hoy'

/** Desfase del huso del comercio (`lib/utils/hoy.ts`). Argentina no usa horario de verano. */
const DESFASE_COMERCIO = '-03:00'

/**
 * Hoy según el comercio. En el servidor `new Date()` es UTC: la noche del 31,
 * los listados abrían ya en el mes o el año siguiente.
 */
function hoyDelComercio(): Date {
  const [anio, mes, dia] = hoyISO().split('-').map(Number)
  return new Date(anio, mes - 1, dia)
}

/** `Date` → `YYYY-MM-DD` en la zona horaria del usuario (sin corrimiento UTC). */
export function aFechaLocal(fecha: Date): string {
  const anio = fecha.getFullYear()
  const mes = String(fecha.getMonth() + 1).padStart(2, '0')
  const dia = String(fecha.getDate()).padStart(2, '0')
  return `${anio}-${mes}-${dia}`
}

export interface RangoFechas {
  /** Día inicial inclusivo, `YYYY-MM-DD`. */
  desde: string
  /** Día final inclusivo, `YYYY-MM-DD`. */
  hasta: string
}

/** Primer y último día del mes en curso. */
export function mesActual(hoy = hoyDelComercio()): RangoFechas {
  return {
    desde: aFechaLocal(new Date(hoy.getFullYear(), hoy.getMonth(), 1)),
    // Día 0 del mes siguiente = último día de este mes.
    hasta: aFechaLocal(new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0)),
  }
}

/** Primer y último día del mes anterior. */
export function mesAnterior(hoy = hoyDelComercio()): RangoFechas {
  return {
    desde: aFechaLocal(new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1)),
    hasta: aFechaLocal(new Date(hoy.getFullYear(), hoy.getMonth(), 0)),
  }
}

/** El día de hoy, como rango de un solo día. */
export function hoyRango(hoy = hoyDelComercio()): RangoFechas {
  const dia = aFechaLocal(hoy)
  return { desde: dia, hasta: dia }
}

/** Año calendario en curso. */
export function anioActual(hoy = hoyDelComercio()): RangoFechas {
  return {
    desde: aFechaLocal(new Date(hoy.getFullYear(), 0, 1)),
    hasta: aFechaLocal(new Date(hoy.getFullYear(), 11, 31)),
  }
}

/** `YYYY-MM-DD` válido (y además una fecha real, no `2026-02-31`). */
export function esFechaValida(valor: string | undefined): valor is string {
  if (!valor || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false
  const [anio, mes, dia] = valor.split('-').map(Number)
  const d = new Date(anio, mes - 1, dia)
  return d.getFullYear() === anio && d.getMonth() === mes - 1 && d.getDate() === dia
}

/**
 * Convierte un día calendario en el instante de arranque de ESE día en el huso
 * del comercio. El offset va explícito: sin él la base lo lee en UTC y el día
 * cortaba a las 21:00, así que una venta de las 21:30 caía en el siguiente.
 */
export function inicioDelDia(fecha: string): string {
  return `${fecha}T00:00:00${DESFASE_COMERCIO}`
}

/**
 * Instante de arranque del día SIGUIENTE — el tope superior EXCLUSIVO de un
 * rango que incluye a `fecha` entera.
 *
 * `venta.fecha` es `timestamptz` (00021). Comparar con `<= '2026-08-31'` lo
 * resuelve como `<= 2026-08-31T00:00:00`, así que se perdería todo lo vendido
 * ese día. Por eso el tope es exclusivo y apunta al día siguiente.
 */
export function inicioDelDiaSiguiente(fecha: string): string {
  const [anio, mes, dia] = fecha.split('-').map(Number)
  const siguiente = new Date(anio, mes - 1, dia + 1)
  return inicioDelDia(aFechaLocal(siguiente))
}

/**
 * Calcula el período anterior del mismo tamaño exacto en días.
 * Ej: si el período es de 31 días, retrocede 31 días.
 */
export function periodoAnterior(desde: string, hasta: string): RangoFechas {
  const [aD, mD, dD] = desde.split('-').map(Number)
  const [aH, mH, dH] = hasta.split('-').map(Number)
  const dDesde = new Date(aD, mD - 1, dD)
  const dHasta = new Date(aH, mH - 1, dH)
  const difDias = Math.round((dHasta.getTime() - dDesde.getTime()) / (1000 * 3600 * 24)) + 1

  const pDesde = new Date(aD, mD - 1, dD - difDias)
  const pHasta = new Date(aH, mH - 1, dH - difDias)
  return { desde: aFechaLocal(pDesde), hasta: aFechaLocal(pHasta) }
}

const FORMATO_HORA_CAMPO = new Intl.DateTimeFormat('es-AR', {
  timeZone: ZONA_HORARIA,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** El `DatePicker` devuelve la hora sin huso y la base la leería en UTC. */
export function instanteDeFechaHora(valor: string): string {
  return `${valor.slice(0, 16)}:00${DESFASE_COMERCIO}`
}

export function fechaHoraEnDias(dias: number, ahora: Date = new Date()): string {
  const d = new Date(ahora.getTime() + dias * 24 * 60 * 60 * 1000)
  return `${hoyISO(d)}T${FORMATO_HORA_CAMPO.format(d)}`
}

export function enUnMes(hoy = hoyDelComercio()): string {
  return aFechaLocal(new Date(hoy.getFullYear(), hoy.getMonth() + 1, hoy.getDate()))
}

const VACIO = '—'

const FORMATO_DIA = new Intl.DateTimeFormat('es-AR', { timeZone: 'UTC' })
const FORMATO_MES = new Intl.DateTimeFormat('es-AR', { timeZone: 'UTC', month: 'long' })
const FORMATO_MES_ANIO = new Intl.DateTimeFormat('es-AR', {
  timeZone: 'UTC',
  month: 'long',
  year: 'numeric',
})
const FORMATO_INSTANTE = new Intl.DateTimeFormat('es-AR', { timeZone: ZONA_HORARIA })
const FORMATO_INSTANTE_HORA = new Intl.DateTimeFormat('es-AR', {
  timeZone: ZONA_HORARIA,
  day: 'numeric',
  month: 'numeric',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  // `es-AR` usa 12 horas por defecto, sin a. m./p. m.
  hourCycle: 'h23',
})

function diaEnUtc(dia: string): Date {
  const [anio, mes, d] = dia.split('-').map(Number)
  return new Date(Date.UTC(anio, mes - 1, d))
}

/** `YYYY-MM-DD` es un día de calendario y no lleva huso; con hora es un instante y sí. */
export function formatearFecha(fecha: string | null | undefined): string {
  if (!fecha) return VACIO
  if (esFechaValida(fecha)) return FORMATO_DIA.format(diaEnUtc(fecha))
  const instante = new Date(fecha)
  return Number.isNaN(instante.getTime()) ? fecha : FORMATO_INSTANTE.format(instante)
}

export function formatearFechaHora(fecha: string | null | undefined): string {
  if (!fecha || esFechaValida(fecha)) return formatearFecha(fecha)
  const instante = new Date(fecha)
  return Number.isNaN(instante.getTime()) ? fecha : FORMATO_INSTANTE_HORA.format(instante)
}

export function formatearMes(dia: string): string {
  return FORMATO_MES.format(diaEnUtc(`${dia.slice(0, 7)}-01`))
}

export function formatearMesAnio(mes: string): string {
  return FORMATO_MES_ANIO.format(diaEnUtc(`${mes.slice(0, 7)}-01`))
}
