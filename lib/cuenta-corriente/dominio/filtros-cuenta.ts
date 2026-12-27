import { esFechaValida } from '@/lib/fechas'
import { MEDIOS_PAGO_PROVEEDOR } from '@/lib/types/cuenta-corriente'
import { MONEDAS, type Moneda } from '@/lib/types/moneda'

export const ESTADOS_FACTURA = [
  { value: 'todas', label: 'Todas' },
  { value: 'pendientes', label: 'Pendientes' },
  { value: 'vencidas', label: 'Vencidas' },
  { value: 'pagadas', label: 'Pagadas' },
  { value: 'falta_costo', label: 'Falta cargar el costo' },
] as const

export type EstadoFacturaFiltro = (typeof ESTADOS_FACTURA)[number]['value']

export const ESTADOS_PAGO = [
  { value: 'todos', label: 'Todos' },
  { value: 'vigentes', label: 'Vigentes' },
  { value: 'anulados', label: 'Anulados' },
] as const

export type EstadoPagoFiltro = (typeof ESTADOS_PAGO)[number]['value']

/** Filtros de la cuenta de un proveedor, ya validados. `''` es "sin filtro". */
export interface FiltrosCuentaProveedor {
  desde: string
  hasta: string
  moneda: Moneda | ''
  remito: string
  estadoFactura: EstadoFacturaFiltro
  medio: string
  estadoPago: EstadoPagoFiltro
  paginaFacturas: number
  paginaPagos: number
}

export type ParamsCuentaProveedor = Partial<
  Record<keyof FiltrosCuentaProveedor, string>
>

function parsePagina(raw?: string): number {
  const n = Number.parseInt(raw ?? '1', 10)
  return Number.isFinite(n) && n >= 1 ? n : 1
}

/** La URL la escribe cualquiera: lo que no se reconoce se ignora. */
export function parsearFiltrosCuenta(sp: ParamsCuentaProveedor): FiltrosCuentaProveedor {
  const desde = esFechaValida(sp.desde) ? sp.desde : ''
  const hasta = esFechaValida(sp.hasta) ? sp.hasta : ''
  return {
    desde,
    hasta: desde && hasta && hasta < desde ? desde : hasta,
    moneda: MONEDAS.find((m) => m === sp.moneda) ?? '',
    remito: sp.remito?.trim().slice(0, 60) ?? '',
    estadoFactura:
      ESTADOS_FACTURA.find((e) => e.value === sp.estadoFactura)?.value ?? 'todas',
    medio: MEDIOS_PAGO_PROVEEDOR.find((m) => m.value === sp.medio)?.value ?? '',
    estadoPago: ESTADOS_PAGO.find((e) => e.value === sp.estadoPago)?.value ?? 'todos',
    paginaFacturas: parsePagina(sp.paginaFacturas),
    paginaPagos: parsePagina(sp.paginaPagos),
  }
}

/** Query string de los filtros, sin los que están en su valor por defecto. */
export function queryFiltrosCuenta(f: FiltrosCuentaProveedor): URLSearchParams {
  const qs = new URLSearchParams()
  if (f.desde) qs.set('desde', f.desde)
  if (f.hasta) qs.set('hasta', f.hasta)
  if (f.moneda) qs.set('moneda', f.moneda)
  if (f.remito) qs.set('remito', f.remito)
  if (f.estadoFactura !== 'todas') qs.set('estadoFactura', f.estadoFactura)
  if (f.medio) qs.set('medio', f.medio)
  if (f.estadoPago !== 'todos') qs.set('estadoPago', f.estadoPago)
  if (f.paginaFacturas > 1) qs.set('paginaFacturas', String(f.paginaFacturas))
  if (f.paginaPagos > 1) qs.set('paginaPagos', String(f.paginaPagos))
  return qs
}
