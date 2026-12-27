import { ZONA_HORARIA } from '@/lib/utils/hoy'
import { formatearNumeroVenta } from './formato-numero'
import { nombreCliente } from '@/lib/types/clientes'
import { MEDIO_PAGO_LABEL } from '@/lib/types/cobros'
import type { CuotaFinanciadaRow } from '@/lib/types/cuotas'
import {
  TIPO_COMPROBANTE_LABEL,
  type VentaConDetalle,
} from '@/lib/types/ventas'

export interface LineaTicket {
  nombre: string
  talle: string | null
  cantidad: number
  unitario: number
  subtotal: number
  /** La venta no se reescribe al devolver o cambiar: el ticket lo aclara. */
  estado: 'Devuelto' | 'Cambiado' | null
}

export interface DatosTicket {
  numero: string
  fecha: string
  hora: string
  cliente: string
  comprobantes: Array<{ tipo: string; numero: string }>
  lineas: LineaTicket[]
  articulos: number
  total: number
  pagos: Array<{ medio: string; monto: number; recibido: number | null; vuelto: number | null }>
  cuotas: Array<{ numero: number; vence: string; monto: number }>
}

type VentaTicket = Pick<
  VentaConDetalle,
  'numero' | 'fecha' | 'total' | 'cliente' | 'contacto_nombre' | 'comprobantes' | 'lineas' | 'pagos'
>

/**
 * Lo que va impreso. Se arma acá, campo por campo, porque el papel se lo lleva
 * el cliente: la venta también trae costos, comisiones, el neto que deja la
 * tarjeta y notas internas, y nada de eso puede salir.
 */
export function armarTicket(venta: VentaTicket, cuotas: CuotaFinanciadaRow[]): DatosTicket {
  const fecha = new Date(venta.fecha)
  const lineas = new Map<string, LineaTicket>()
  for (const l of venta.lineas) {
    const unitario = Number(l.precio_venta)
    const talle = l.item?.talle ?? null
    const estado = l.devolucion ? 'Devuelto' : l.cambio ? 'Cambiado' : null
    const clave = JSON.stringify([l.id_producto, talle, unitario, estado])
    const previa = lineas.get(clave)
    if (previa) {
      previa.cantidad += 1
      previa.subtotal += unitario
    } else {
      lineas.set(clave, {
        nombre: l.producto?.nombre ?? 'Producto',
        talle,
        cantidad: 1,
        unitario,
        subtotal: unitario,
        estado,
      })
    }
  }

  return {
    numero: formatearNumeroVenta(venta.numero),
    fecha: fecha.toLocaleDateString('es-AR', {
      timeZone: ZONA_HORARIA, day: '2-digit', month: '2-digit', year: 'numeric',
    }),
    hora: fecha.toLocaleTimeString('es-AR', {
      timeZone: ZONA_HORARIA, hour: '2-digit', minute: '2-digit', hour12: false,
    }),
    cliente: venta.cliente
      ? nombreCliente(venta.cliente)
      : venta.contacto_nombre || 'Consumidor final',
    comprobantes: venta.comprobantes.map((c) => ({
      tipo: TIPO_COMPROBANTE_LABEL[c.tipo],
      numero: c.numero,
    })),
    lineas: [...lineas.values()],
    articulos: venta.lineas.length,
    total: Number(venta.total),
    pagos: venta.pagos.map((p) => {
      const conVuelto = p.vuelto != null && Number(p.vuelto) > 0
      return {
        medio: `${MEDIO_PAGO_LABEL[p.medio]}${p.cuotas != null && p.cuotas > 1 ? ` · ${p.cuotas} cuotas` : ''}`,
        monto: Number(p.monto),
        recibido: conVuelto ? Number(p.monto_recibido) : null,
        vuelto: conVuelto ? Number(p.vuelto) : null,
      }
    }),
    cuotas: cuotas
      .filter((c) => c.estado !== 'anulada')
      .map((c) => ({
        numero: c.numero,
        vence: c.fecha_vencimiento.slice(0, 10).split('-').reverse().join('/'),
        monto: Number(c.monto),
      })),
  }
}

/** Sin centavos si es redondo; con dos si los tiene, para que la suma cierre. */
export function montoTicket(n: number): string {
  const decimales = Number.isInteger(n) ? 0 : 2
  return `$ ${n.toLocaleString('es-AR', { minimumFractionDigits: decimales, maximumFractionDigits: decimales })}`
}
