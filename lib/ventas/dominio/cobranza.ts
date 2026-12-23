import { calcularCostoCobro, resolverArancel } from '@/lib/cobros/calcular-costo'
import type { PlanCuotasRow, RecargoCuotasRow } from '@/lib/types/precios'
import type {
  ArancelCobroRow,
  CuentaDestinoRow,
  DesgloseCosto,
  MedioPago,
} from '@/lib/types/ventas'

/** Un pago mientras se edita. `recibido` es texto porque puede quedar vacío. */
export interface PagoBorrador {
  key: string
  medio: MedioPago
  idCuenta: string
  monto: number
  /**
   * Sólo en `tarjeta_credito`. El vendedor lo elige acá, sobre la cuenta que
   * ya seleccionó, y de acá salen las dos cosas que dependen del plan: el
   * arancel que paga el comercio (00057) y el recargo que paga el cliente
   * (00063). Antes se elegía en un selector aparte, arriba, y nada impedía
   * que ese plan y este medio de pago se contradijeran.
   */
  cuotas: number | null
  /**
   * `true` en cuanto el vendedor edita el monto a mano. Mientras sea `false`
   * y haya un solo pago, el monto sigue al total automáticamente — que es el
   * 95% de las ventas. Sin este flag no se puede distinguir "todavía no lo
   * tocó" de "lo bajó a propósito para dejar saldo", y esa diferencia ES la
   * que decide si hay deuda.
   */
  tocado: boolean
  recibido: string
  referencia: string
}

/**
 * Los medios que necesitan un procesador para existir. Cobrar con tarjeta
 * exige un contrato con alguien que la procese; el efectivo y la
 * transferencia sólo necesitan dónde meter la plata.
 */
export const TARJETAS: MedioPago[] = ['tarjeta_debito', 'tarjeta_credito']

/** Tolerancia de centavo para comparar contra el total. */
export const EPSILON_COBRANZA = 0.005

// Contador en vez de randomUUID: la key termina en el `id` del input de
// vuelto, así que tiene que dar lo mismo en el render del server y en la
// hidratación o React tira mismatch.
let secuencia = 0

/** Las cuentas que declararon ESE medio en su tarifario y siguen vigentes. */
function cuentasQueDeclaran(aranceles: ArancelCobroRow[], medio: MedioPago): Set<string> {
  const ids = new Set<string>()
  for (const a of aranceles) {
    if (a.vigente_hasta === null && a.medio === medio) ids.add(a.id_cuenta_destino)
  }
  return ids
}

/**
 * Los medios que el local puede cobrar de verdad.
 *
 * El efectivo va siempre. La transferencia pide una cuenta que no sea la
 * caja. Las TARJETAS piden además que alguna cuenta activa las haya
 * declarado en su tarifario, porque sin procesador no hay forma de cobrarlas.
 *
 * Con la lista fija de antes se podía elegir "tarjeta de crédito" en un local
 * sin posnet, o mandar una transferencia al cajón del mostrador. El error
 * recién aparecía al confirmar, después de haber armado toda la venta.
 */
export function mediosDisponibles(
  cuentas: CuentaDestinoRow[],
  aranceles: ArancelCobroRow[],
): MedioPago[] {
  const activas = new Set(cuentas.map((c) => c.id_cuenta_destino))
  const medios: MedioPago[] = ['efectivo']
  // Una transferencia no entra a un cajón: necesita un banco o una billetera.
  // No hace falta tarifario — recibir una transferencia no se contrata.
  if (cuentas.some((c) => c.tipo !== 'efectivo')) medios.push('transferencia')
  for (const m of TARJETAS) {
    const declarantes = cuentasQueDeclaran(aranceles, m)
    if ([...declarantes].some((id) => activas.has(id))) medios.push(m)
  }
  return medios
}

/**
 * Cuentas que tienen sentido para un medio: el efectivo entra a una caja, y
 * todo lo demás a un banco o billetera. Si no hay ninguna del tipo que
 * corresponde, se ofrecen todas antes que dejar al vendedor sin opción.
 *
 * Con tarjeta el filtro es más fino: entre los bancos y billeteras, sólo las
 * que declararon ese medio. Si tenés el crédito por Mercado Pago y el débito
 * por Santander, elegir crédito no puede seguir ofreciendo el Santander.
 */
export function cuentasPara(
  cuentas: CuentaDestinoRow[],
  medio: MedioPago,
  aranceles: ArancelCobroRow[] = [],
): CuentaDestinoRow[] {
  const buscoEfectivo = medio === 'efectivo'
  const filtradas = cuentas.filter((c) => (c.tipo === 'efectivo') === buscoEfectivo)
  const base = filtradas.length > 0 ? filtradas : cuentas
  if (!TARJETAS.includes(medio)) return base

  const declarantes = cuentasQueDeclaran(aranceles, medio)
  const conTarifario = base.filter((c) => declarantes.has(c.id_cuenta_destino))
  // Sin ninguna declarante el medio ni siquiera se ofrece (`mediosDisponibles`),
  // así que este fallback sólo cubre el caso de un pago viejo en pantalla.
  return conTarifario.length > 0 ? conTarifario : base
}

export function nuevoPago(
  cuentas: CuentaDestinoRow[],
  monto: number,
  medio: MedioPago = 'efectivo',
  aranceles: ArancelCobroRow[] = [],
): PagoBorrador {
  return {
    key: `pago-${secuencia++}`,
    medio,
    idCuenta: cuentasPara(cuentas, medio, aranceles)[0]?.id_cuenta_destino ?? '',
    monto,
    cuotas: null,
    tocado: false,
    recibido: '',
    referencia: '',
  }
}

/**
 * Planes de cuotas que ESA cuenta tiene configurados para ESE medio.
 *
 * Se cruzan las dos tablas donde un plan deja rastro: el tarifario
 * (`arancel_cobro`, lo que cobra el procesador) y los recargos
 * (`recargo_cuotas`, lo que se le suma al cliente). Un plan que no aparece en
 * ninguna de las dos no está configurado para esa cuenta y no se ofrece — que
 * es justamente lo que evita marcar "6 cuotas Galicia" contra una cuenta que
 * no trabaja en 6.
 *
 * Si la cuenta no tiene NADA cargado se ofrecen todos los planes activos del
 * tenant. Una fila que falta en otra pantalla no puede dejar al vendedor sin
 * poder cerrar una venta en cuotas: se vende a precio de lista y con costo
 * cero, y el aviso de "sin arancel configurado" ya lo dice.
 */
export function planesDeCuenta(
  planes: PlanCuotasRow[],
  aranceles: ArancelCobroRow[],
  recargos: RecargoCuotasRow[],
  idCuenta: string,
  medio: MedioPago,
): number[] {
  const activos = planes.filter((p) => p.activo).map((p) => p.cuotas)
  const configurados = new Set<number>()
  for (const a of aranceles) {
    if (a.vigente_hasta !== null) continue
    if (a.id_cuenta_destino !== idCuenta || a.medio !== medio) continue
    if (a.cuotas != null && a.cuotas > 1) configurados.add(a.cuotas)
  }
  for (const r of recargos) {
    // El recargo del local no pasa por ninguna cuenta: no ofrece planes acá.
    if (r.vigente_hasta !== null || r.propia) continue
    // `null` en el recargo es comodín: alcanza a esta cuenta o a este medio.
    if (r.id_cuenta_destino !== null && r.id_cuenta_destino !== idCuenta) continue
    if (r.medio !== null && r.medio !== medio) continue
    configurados.add(r.cuotas)
  }
  const propios = activos.filter((c) => configurados.has(c))
  return (propios.length > 0 ? propios : activos).sort((a, b) => a - b)
}

/**
 * Normaliza en render (no en un efecto) para que no exista un frame con la
 * cobranza mintiendo. Tres reglas:
 *
 *   - Un solo pago SIN TOCAR sigue al total. En cuanto el vendedor edita el
 *     monto deja de seguirlo, y lo que falte pasa a ser deuda del cliente.
 *     Antes el monto se forzaba siempre, y para dejar saldo había que prender
 *     un checkbox aparte; ahora bajar el número ES la forma de fiar.
 *   - La cuenta sigue al medio: si el pago pasó a efectivo, su cuenta pasa a
 *     ser la caja sola, sin que nadie tenga que tocar el selector. Y si la
 *     cuenta cambió sola, el plan de cuotas vuelve a 1: los planes son de la
 *     cuenta, y arrastrar "6" a un procesador que no trabaja en 6 es
 *     exactamente el dato inconsistente que este panel vino a eliminar.
 *   - Las cuotas sólo existen en crédito. El SP rechaza un pago de crédito
 *     sin cuotas y uno de otro medio CON cuotas, así que normalizarlo acá es
 *     lo que evita un error después de tocar stock.
 */
export function normalizarPagos(
  pagos: PagoBorrador[],
  total: number,
  cuentas: CuentaDestinoRow[],
  aranceles: ArancelCobroRow[] = [],
): PagoBorrador[] {
  const conMonto =
    pagos.length === 1 && !pagos[0].tocado ? [{ ...pagos[0], monto: total }] : pagos
  return conMonto.map((p) => {
    const opciones = cuentasPara(cuentas, p.medio, aranceles)
    const cuentaOk = opciones.some((c) => c.id_cuenta_destino === p.idCuenta)
    const conCuenta = cuentaOk
      ? p
      : { ...p, idCuenta: opciones[0]?.id_cuenta_destino ?? '', cuotas: null }

    if (conCuenta.medio === 'tarjeta_credito') {
      // 1 pago es el default honesto: la mayoría de las ventas con tarjeta no
      // son en cuotas, y el SP exige el dato igual.
      return conCuenta.cuotas == null ? { ...conCuenta, cuotas: 1 } : conCuenta
    }
    return conCuenta.cuotas == null ? conCuenta : { ...conCuenta, cuotas: null }
  })
}

/**
 * Costo de cobro de un pago, resuelto contra el tarifario vigente. Espeja lo
 * que va a hacer `sp_registrar_venta`; sirve para mostrarlo ANTES de
 * confirmar. El SP recalcula y es el que manda.
 */
export function costoDePago(
  pago: PagoBorrador,
  cuentas: CuentaDestinoRow[],
  aranceles: ArancelCobroRow[],
  hoy?: string,
): DesgloseCosto {
  const cuenta = cuentas.find((c) => c.id_cuenta_destino === pago.idCuenta) ?? null
  return calcularCostoCobro({
    monto: pago.monto,
    arancel: resolverArancel(aranceles, pago.idCuenta, pago.medio, pago.cuotas, hoy),
    retenciones: cuenta,
  })
}

export function sumaPagos(pagos: PagoBorrador[]): number {
  return pagos.reduce((a, p) => a + (Number.isFinite(p.monto) ? p.monto : 0), 0)
}

export function cobranzaCuadra(pagos: PagoBorrador[], total: number): boolean {
  return Math.abs(sumaPagos(pagos) - total) < EPSILON_COBRANZA
}
