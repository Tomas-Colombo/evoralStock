import 'server-only'

import {
  createIngresoBorrador,
  remitoDuplicado,
  spCancelarIngreso,
  spConfirmarIngreso,
  spImportarRemito,
} from '@/lib/dal/inventario/ingreso'
import {
  type LineaRemitoInput,
  normalizarLineasRemito,
} from '@/lib/inventario/dominio/lineas-remito'
import type { TipoIngreso } from '@/lib/types/inventario'
import { resolverConversionCarga } from './conversion-carga'

/**
 * Alta de ingreso en un solo flujo: normaliza líneas, convierte moneda si es USD,
 * verifica remito duplicado, crea borrador, importa y confirma.
 * Si el import o la confirmación fallan, cancela la cabecera recién creada.
 */
export async function crearIngresoCompleto(input: {
  tenantId: string
  userId: string
  idProveedor: string | null
  tipoIngreso: TipoIngreso
  numeroRemito?: string | null
  observaciones?: string | null
  moneda?: string
  lineas: LineaRemitoInput[]
}): Promise<
  | { ok: true; data: { id: string; itemsGenerados: number; cotizacionDesactualizada?: boolean } }
  | { ok: false; reason: string }
> {
  const norm = normalizarLineasRemito(input.lineas)
  if (!norm.ok) return norm

  const numeroRemito = input.numeroRemito?.trim() || null
  const idProveedor = input.idProveedor || null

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

  if (numeroRemito) {
    try {
      const dup = await remitoDuplicado({ idProveedor, numeroRemito })
      if (dup) {
        return {
          ok: false,
          reason: `remito-duplicado: ${numeroRemito}`,
        }
      }
    } catch (e) {
      return { ok: false, reason: (e as Error).message }
    }
  }

  let idIngreso: string
  try {
    idIngreso = await createIngresoBorrador({
      tenantId: input.tenantId,
      idProveedor,
      tipoIngreso: input.tipoIngreso,
      numeroRemito,
      observaciones: input.observaciones?.trim() || null,
      idUsuarioAlta: input.userId,
    })
  } catch (e) {
    // Backstop del índice único: si dos cargas compiten, una recibe la
    // violación de unicidad. La traducimos a un mensaje de negocio.
    const msg = (e as Error).message
    if (msg.includes('module-disabled')) return { ok: false, reason: 'module-disabled' }
    if (/ingreso_mercaderia_remito_uniq|duplicate key/i.test(msg)) {
      return {
        ok: false,
        reason: `remito-duplicado: ${numeroRemito}`,
      }
    }
    return { ok: false, reason: msg }
  }

  try {
    await spImportarRemito({
      idIngreso,
      moneda: input.moneda,
      cotizacionAplicada: cotizacionValor,
      cotizacionFechaValor,
      lineas: lineasParaDal,
    })
    const itemsGenerados = await spConfirmarIngreso(idIngreso)
    return { ok: true, data: { id: idIngreso, itemsGenerados, cotizacionDesactualizada } }
  } catch (e) {
    // Rollback pragmático: el ingreso quedó como borrador sin confirmar (o a
    // medias). Lo borramos para no dejar un ingreso huérfano.
    try {
      await spCancelarIngreso({ idIngreso, motivo: 'alta fallida' })
    } catch {
      // Si la limpieza falla, priorizamos reportar el error original.
    }
    const msg = (e as Error).message
    if (msg.includes('module-disabled')) return { ok: false, reason: 'module-disabled' }
    return { ok: false, reason: msg }
  }
}
