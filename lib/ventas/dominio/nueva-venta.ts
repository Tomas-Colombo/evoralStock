import {
  formaPagoDeCuotas,
  type DesgloseVenta,
  type FormaPago,
  type MedioPagoRecargo,
} from '@/lib/types/precios'
import type { LineaCarrito } from '@/lib/types/ventas'
import { redondearCentavos } from '@/lib/utils/redondeo'
import { sumaPagos, type PagoBorrador } from './cobranza'

/** Grupo del carrito: N unidades del mismo producto+talle en una sola fila. */
export interface GrupoCarrito {
  key: string
  id_producto: string
  talle: string | null
  producto_nombre: string
  sku: string | null
  categoria_nombre: string | null
  precio_lista: number | null
  precio_final: number | null
  desactualizado: boolean
  advertencia: string | null
  /** Desglose del prototipo del grupo (todas las unidades comparten precio). */
  desglose: DesgloseVenta
  qrs: string[]
  cantidad: number
  subtotal: number
}

/**
 * Agrupa por producto+talle preservando el orden de entrada al carrito. Se
 * usa una unidad como "prototipo" (nombre, precio, sku); el precio final se
 * asume igual en todas las unidades del grupo — es lo que devuelve el
 * recálculo del server, no una simplificación de la UI.
 */
export function agruparLineasCarrito(lineas: LineaCarrito[]): GrupoCarrito[] {
  const map = new Map<string, GrupoCarrito>()
  for (const l of lineas) {
    const key = `${l.id_producto}|${l.talle ?? '__nula__'}`
    const g = map.get(key)
    if (g) {
      g.qrs.push(l.qr_code)
      g.cantidad++
      g.subtotal += l.precio_final ?? 0
    } else {
      map.set(key, {
        key,
        id_producto: l.id_producto,
        talle: l.talle,
        producto_nombre: l.producto_nombre,
        sku: l.sku,
        categoria_nombre: l.categoria_nombre,
        precio_lista: l.precio_lista,
        precio_final: l.precio_final,
        desactualizado: l.desactualizado,
        advertencia: l.advertencia,
        desglose: l.desglose,
        qrs: [l.qr_code],
        cantidad: 1,
        subtotal: l.precio_final ?? 0,
      })
    }
  }
  return [...map.values()]
}

export interface ResumenDescuento {
  nombre: string
  alcance: string
  total: number
}

export interface ResumenPreciosCarrito {
  resumenDescuentos: ResumenDescuento[]
  totalDescuentos: number
  subtotalLista: number
  totalRecargo: number
}

/**
 * Descuentos aplicados en TODO el carrito, agregados por regla (nombre +
 * impacto total = monto por unidad × cantidad del grupo), más el subtotal a
 * precio de lista (antes de descuentos y recargo) y recargo total por forma
 * de pago.
 */
export function resumirPreciosCarrito(grupos: GrupoCarrito[]): ResumenPreciosCarrito {
  const m = new Map<string, ResumenDescuento>()
  for (const g of grupos) {
    for (const d of g.desglose.descuentos) {
      const add = d.monto * g.cantidad
      const e = m.get(d.id_regla)
      if (e) e.total += add
      else m.set(d.id_regla, { nombre: d.nombre, alcance: d.alcance, total: add })
    }
  }
  const resumenDescuentos = [...m.values()]
  const totalDescuentos = resumenDescuentos.reduce((a, r) => a + r.total, 0)
  const subtotalLista = grupos.reduce((a, g) => a + (g.precio_lista ?? 0) * g.cantidad, 0)
  const totalRecargo = grupos.reduce(
    (a, g) => a + (g.desglose.recargo_forma_pago?.monto ?? 0) * g.cantidad,
    0,
  )
  return { resumenDescuentos, totalDescuentos, subtotalLista, totalRecargo }
}

export interface FinanciacionVenta {
  anticipo: number
  aFinanciar: number
  hayDeuda: boolean
  pagoEnCuotas: PagoBorrador | null
  cuotasDeuda: number
  finPropia: boolean
  finCuenta: string | null
  finMedio: MedioPagoRecargo | null
  finCuotas: number | null
  formaPago: FormaPago
}

/**
 * Deriva la deuda y quién financia a partir de la cobranza normalizada:
 *   - un pago con tarjeta de crédito en N cuotas → financia esa cuenta;
 *   - si no, y el cliente se va debiendo en N     → financia el local.
 *
 * La deuda es consecuencia, no decisión: no hay checkbox de "financiar". Lo que
 * el cliente no paga hoy, lo debe. Declararlo ANTES de cargar los pagos
 * permitía prender el toggle y cobrar todo igual, o cobrar de menos con el
 * toggle apagado y perder el rastro de la deuda.
 *
 * Nada de esto es estado: si lo fuera habría que sincronizarlo con la
 * cobranza, y desincronizado cobra un recargo que no corresponde.
 *
 * Con DOS pagos con tarjeta en cuotas distintas precifica el primero: el
 * recargo es uno por venta (`venta.forma_pago`), mientras que el arancel sí
 * se cobra por pago y cada uno paga el suyo.
 */
export function calcularFinanciacion(input: {
  total: number
  hayLineas: boolean
  pagosNormalizados: PagoBorrador[]
  cuotasLocal: number
}): FinanciacionVenta {
  const { total, hayLineas, pagosNormalizados, cuotasLocal } = input
  const anticipo = sumaPagos(pagosNormalizados)
  const aFinanciar = redondearCentavos(total - anticipo)
  const hayDeuda = hayLineas && aFinanciar > 0.005

  const pagoEnCuotas =
    pagosNormalizados.find(
      (p) => p.medio === 'tarjeta_credito' && (p.cuotas ?? 1) > 1,
    ) ?? null
  // Sin deuda no hay plan del local aunque haya quedado marcado: el recargo
  // del local sólo existe si el local efectivamente presta la plata.
  const cuotasDeuda = hayDeuda ? cuotasLocal : 1
  const finPropia = pagoEnCuotas === null && cuotasDeuda > 1
  const finCuenta = pagoEnCuotas?.idCuenta ?? null
  const finMedio: MedioPagoRecargo | null = pagoEnCuotas ? 'tarjeta_credito' : null
  const finCuotas = pagoEnCuotas?.cuotas ?? (finPropia ? cuotasDeuda : null)
  // La forma de pago sigue siendo la que precifica en la DB. Se DERIVA de las
  // cuotas en vez de elegirse aparte.
  const formaPago: FormaPago = finCuotas ? formaPagoDeCuotas(finCuotas) : 'efectivo'

  return {
    anticipo,
    aFinanciar,
    hayDeuda,
    pagoEnCuotas,
    cuotasDeuda,
    finPropia,
    finCuenta,
    finMedio,
    finCuotas,
    formaPago,
  }
}

/**
 * Motivos de rechazo del lookup que se destraban enganchando la venta a la
 * reserva que está bloqueando las unidades.
 */
export function esReasonDeReserva(reason: string): boolean {
  return (
    reason === 'item-en-reserva' ||
    reason === 'item-ya-reservado' ||
    reason === 'sku-sin-stock-libre'
  )
}
