import 'server-only'

import { extractErrorSlug } from '@/lib/dal/slug-error'
import { spCompletarCostoIngreso } from '@/lib/dal/inventario/ingreso'
import type { Moneda } from '@/lib/types/moneda'
import { resolverConversionCarga } from './conversion-carga'

export type DetalleCostoCompletado = {
  idDetalle: string
  costoUnitario: number
  costoOriginalUsd: number | null
}

/**
 * Completa los costos pendientes de un ingreso confirmado, convirtiendo desde
 * USD si corresponde con la cotización vigente del servidor.
 */
export async function completarCostoIngreso(input: {
  idIngreso: string
  moneda?: Moneda | null
  lineas: Array<{ idDetalle: string; costoUnitario: number }>
  ip?: string | null
  actualizarPrecio?: boolean
  huellaPrecios?: string | null
}): Promise<
  | {
      ok: true
      data: {
        itemsActualizados: number
        cotizacionDesactualizada?: boolean
        detalles?: DetalleCostoCompletado[]
      }
    }
  | { ok: false; reason: string }
> {
  const conversion = await resolverConversionCarga(input.moneda ?? null, input.lineas)
  if (!conversion.ok) return conversion

  try {
    const itemsActualizados = await spCompletarCostoIngreso({
      idIngreso: input.idIngreso,
      moneda: input.moneda ?? null,
      cotizacionAplicada: conversion.cotizacionValor,
      cotizacionFechaValor: conversion.cotizacionFechaValor,
      lineas: conversion.lineas,
      ip: input.ip ?? null,
      actualizarPrecio: input.actualizarPrecio,
      huellaPrecios: input.huellaPrecios,
    })
    return {
      ok: true,
      data: {
        itemsActualizados,
        ...(conversion.cotizacionDesactualizada ? { cotizacionDesactualizada: true } : {}),
        ...(conversion.esUsd
          ? {
              detalles: conversion.lineas.map((l) => ({
                idDetalle: l.idDetalle,
                costoUnitario: l.costoUnitario,
                costoOriginalUsd: l.costoOriginalUsd ?? null,
              })),
            }
          : {}),
      },
    }
  } catch (e) {
    return { ok: false, reason: extractErrorSlug(e) }
  }
}
