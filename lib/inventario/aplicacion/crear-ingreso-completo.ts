import 'server-only'

import { spCrearIngresoCompleto } from '@/lib/dal/inventario/ingreso'
import {
  type LineaRemitoInput,
  normalizarLineasRemito,
} from '@/lib/inventario/dominio/lineas-remito'
import type { TipoIngreso } from '@/lib/types/inventario'
import { resolverConversionCarga } from './conversion-carga'

/**
 * Alta atómica de ingreso completo: normaliza líneas, convierte moneda si es USD
 * y ejecuta `sp_crear_ingreso_completo` en una única transacción.
 */
export async function crearIngresoCompleto(input: {
  idProveedor: string | null
  tipoIngreso: TipoIngreso
  numeroRemito?: string | null
  agregarAIngreso?: string | null
  observaciones?: string | null
  moneda?: string | null
  condicionPago?: string | null
  plazoDias?: number | null
  ip?: string | null
  actualizarPrecio?: boolean
  huellaPrecios?: string | null
  lineas: LineaRemitoInput[]
}): Promise<
  | { ok: true; data: { id: string; itemsGenerados: number; cotizacionDesactualizada?: boolean } }
  | { ok: false; reason: string }
> {
  const norm = normalizarLineasRemito(input.lineas)
  if (!norm.ok) return norm

  const conversion = await resolverConversionCarga(
    input.moneda,
    norm.lineas,
  )
  if (!conversion.ok) return conversion

  const {
    cotizacionValor,
    cotizacionFechaValor,
    cotizacionDesactualizada,
    lineas: lineasParaDal,
  } = conversion

  try {
    const { idIngreso, itemsGenerados } = await spCrearIngresoCompleto({
      idProveedor: input.idProveedor || null,
      tipoIngreso: input.tipoIngreso,
      numeroRemito: input.numeroRemito?.trim() || null,
      agregarAIngreso: input.agregarAIngreso ?? null,
      observaciones: input.observaciones?.trim() || null,
      moneda: input.moneda ?? null,
      condicionPago: input.condicionPago ?? null,
      plazoDias: input.plazoDias ?? null,
      cotizacionAplicada: cotizacionValor,
      cotizacionFechaValor,
      ip: input.ip ?? null,
      actualizarPrecio: input.actualizarPrecio,
      huellaPrecios: input.huellaPrecios,
      lineas: lineasParaDal,
    })
    return {
      ok: true,
      data: { id: idIngreso, itemsGenerados, cotizacionDesactualizada },
    }
  } catch (e) {
    const msg = (e as Error).message
    if (msg.includes('precios-cambiaron')) return { ok: false, reason: 'precios-cambiaron' }
    return { ok: false, reason: msg }
  }
}
