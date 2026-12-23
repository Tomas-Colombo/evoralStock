import 'server-only'

import {
  createIngresoBorrador,
  remitoDuplicado,
  spCancelarIngreso,
  spConfirmarIngreso,
  spImportarRemito,
} from '@/lib/dal/inventario/ingreso'
import {
  getIngresoCabecera,
  getMaxParteRemito,
} from '@/lib/dal/inventario/ingreso-partes'
import {
  type LineaRemitoInput,
  normalizarLineasRemito,
} from '@/lib/inventario/dominio/lineas-remito'
import type { TipoIngreso } from '@/lib/types/inventario'
import { resolverConversionCarga } from './conversion-carga'

/**
 * Alta de ingreso en un solo flujo: normaliza líneas, convierte moneda si es USD,
 * verifica remito duplicado (o resuelve cabecera y parte siguiente si viene
 * `agregarAIngreso`), crea borrador, importa y confirma.
 * Si el import o la confirmación fallan, cancela la cabecera recién creada.
 */
export async function crearIngresoCompleto(input: {
  tenantId: string
  userId: string
  idProveedor: string | null
  tipoIngreso: TipoIngreso
  numeroRemito?: string | null
  agregarAIngreso?: string | null
  tiposPermitidos?: readonly TipoIngreso[]
  observaciones?: string | null
  moneda?: string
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

  let idProveedor = input.idProveedor || null
  let tipoIngreso = input.tipoIngreso
  let numeroRemito = input.numeroRemito?.trim() || null
  let numeroParte = 1

  if (input.agregarAIngreso) {
    let origen: Awaited<ReturnType<typeof getIngresoCabecera>>
    try {
      origen = await getIngresoCabecera(input.agregarAIngreso)
    } catch (e) {
      return { ok: false, reason: (e as Error).message }
    }
    if (!origen) return { ok: false, reason: 'ingreso-not-found' }
    if (!origen.confirmado) return { ok: false, reason: 'ingreso-no-confirmado' }
    if (origen.cancelado_at != null) return { ok: false, reason: 'ingreso-ya-cancelado' }
    if (!origen.numero_remito) return { ok: false, reason: 'ingreso-sin-remito' }
    if (input.tiposPermitidos && !input.tiposPermitidos.includes(origen.tipo_ingreso)) {
      return { ok: false, reason: 'tipo-ingreso-invalido' }
    }

    // Proveedor, remito y tipo se leen del ingreso de origen en el servidor.
    idProveedor = origen.id_proveedor
    tipoIngreso = origen.tipo_ingreso
    numeroRemito = origen.numero_remito

    try {
      const maxParte = await getMaxParteRemito({ idProveedor, numeroRemito })
      numeroParte = maxParte + 1
    } catch (e) {
      return { ok: false, reason: (e as Error).message }
    }
  }

  if (tipoIngreso === 'consignacion' && !idProveedor) {
    return { ok: false, reason: 'proveedor-requerido' }
  }

  if (!input.agregarAIngreso && numeroRemito) {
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
      tipoIngreso,
      numeroRemito,
      numeroParte,
      observaciones: input.observaciones?.trim() || null,
      idUsuarioAlta: input.userId,
    })
  } catch (e) {
    // Backstop del índice único: si dos cargas compiten, una recibe la
    // violación de unicidad. La traducimos a un mensaje de negocio.
    const msg = (e as Error).message
    if (msg.includes('module-disabled')) return { ok: false, reason: 'module-disabled' }
    if (/ingreso_mercaderia_remito_uniq|duplicate key/i.test(msg)) {
      if (input.agregarAIngreso) {
        return { ok: false, reason: 'parte-remito-conflicto' }
      }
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
