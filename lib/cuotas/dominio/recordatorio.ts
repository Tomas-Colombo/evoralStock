import { nombreCliente } from '@/lib/types/clientes'

export interface DeudorRecordatorio {
  cliente: {
    nombre: string
    apellido: string | null
  } | null
  vencido: number
  vencidas: number
  proximo_vencimiento: string | null
  adeudado: number
}

/**
 * Mensaje que se precarga en WhatsApp. Cambia según el estado de la deuda:
 * a quien está atrasado se le recuerda lo vencido; a quien está al día, el
 * próximo vencimiento.
 */
export function mensajeRecordatorio(d: DeudorRecordatorio): string {
  const saludo = `Hola ${nombreCliente(d.cliente)}, ¿cómo estás?`
  if (d.vencido > 0) {
    const cuotas = `${d.vencidas} cuota${d.vencidas === 1 ? '' : 's'} vencida${d.vencidas === 1 ? '' : 's'}`
    return `${saludo} Te escribimos para recordarte que tenés ${cuotas} por ${money(d.vencido)}. ¿Cuándo podés acercarte a regularizarlo?`
  }
  if (d.proximo_vencimiento) {
    return `${saludo} Te recordamos que tu próxima cuota vence el ${fecha(d.proximo_vencimiento)}. Saldo pendiente: ${money(d.adeudado)}.`
  }
  return `${saludo} Te escribimos por tus cuotas pendientes.`
}

/**
 * Atraso legible. Los días sueltos importan la primera semana; después lo que
 * se lee es la magnitud, y "hace 97 días" obliga a dividir mentalmente.
 */
export function textoAtraso(dias: number): string {
  if (dias < 7) return `hace ${dias} día${dias === 1 ? '' : 's'}`
  if (dias < 60) {
    const semanas = Math.floor(dias / 7)
    return `hace ${semanas} semana${semanas === 1 ? '' : 's'}`
  }
  const meses = Math.floor(dias / 30)
  return `hace ${meses} meses`
}

/** Días desde `hoy` hasta `iso`. Negativo = ya venció. */
export function diasHasta(hoy: string, iso: string): number {
  const a = Date.parse(`${hoy}T00:00:00Z`)
  const b = Date.parse(`${iso}T00:00:00Z`)
  return Math.round((b - a) / 86_400_000)
}

function fecha(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('es-AR')
}

function money(n: number): string {
  return `$ ${n.toLocaleString('es-AR', { maximumFractionDigits: 0 })}`
}
