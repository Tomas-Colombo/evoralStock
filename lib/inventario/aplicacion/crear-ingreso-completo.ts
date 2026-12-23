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
  moneda?: string
  ip?: string | null
  lineas: LineaRemitoInput[]
}): Promise<
  | { ok: true; data: { id: string; itemsGenerados: number; cotizacionDesactualizada?: boolean } }
  | { ok: false; reason: string }
> {
  const norm = normalizarLineasRemito(input.lineas)
  if (!norm.ok) return norm

  const conversion = await resolverConversionCarga(
    input.moneda as 'ARS' | 'USD' | undefined,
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
      moneda: input.moneda,
      cotizacionAplicada: cotizacionValor,
      cotizacionFechaValor,
      ip: input.ip ?? null,
      lineas: lineasParaDal,
    })
    return {
      ok: true,
      data: { id: idIngreso, itemsGenerados, cotizacionDesactualizada },
    }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}
