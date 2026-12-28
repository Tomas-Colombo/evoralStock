'use server'

import { revalidatePath } from 'next/cache'
import { AuthorizationError } from '@/lib/dal/errors'
import { extractErrorSlug } from '@/lib/dal/slug-error'
import { hasModuleAccess, requireModuleRole } from '@/lib/dal/guard'
import { verifySession, type Session } from '@/lib/dal/session'
import { capacidades, tiposIngresoPermitidos } from '@/lib/modulos/capacidades'
import {
  crearIngresoCompletoSchema,
  buscarIngresoPorRemitoSchema,
  confirmarIngresoSchema,
  importarRemitoSchema,
  completarCostoIngresoSchema,
} from '@/lib/validation/inventario'
import { extraerReasonZod } from '@/lib/validation/razon'
import { getClientIp } from '@/lib/utils/ip'
import {
  spCancelarIngreso,
  spConfirmarIngreso,
  spImportarRemito,
  removeIngresoDetalle,
} from '@/lib/dal/inventario/ingreso'
import {
  buscarIngresoPorRemito,
  type IngresoPorRemitoMatch,
} from '@/lib/dal/inventario/ingreso-partes'
import {
  MAX_PDF_BYTES,
} from '@/lib/inventario/dominio/limites'
import {
  type LineaRemitoInput,
  normalizarLineasRemito,
} from '@/lib/inventario/dominio/lineas-remito'
import { resolverConversionCarga } from '@/lib/inventario/aplicacion/conversion-carga'
import {
  completarCostoIngreso,
  type DetalleCostoCompletado,
} from '@/lib/inventario/aplicacion/completar-costo-ingreso'
import { crearIngresoCompleto } from '@/lib/inventario/aplicacion/crear-ingreso-completo'
import { extraerRemitoDesdePdf } from '@/lib/inventario/remito-pdf.server'
import { pareceUnPdf, type ParsedRemito } from '@/lib/inventario/dominio/remito-pdf'
import type { CondicionPago } from '@/lib/types/cuenta-corriente'
import type { TipoIngreso } from '@/lib/types/inventario'
import type { Moneda } from '@/lib/types/moneda'
import type { ActionResult } from './helpers'

async function guarded(
  accion: string,
): Promise<{ tenantId: string; userId: string; session: Session } | { error: string }> {
  try {
    const session = await verifySession()
    await requireModuleRole(session, 'inventario', accion)
    return { tenantId: session.tenantId, userId: session.user.id, session }
  } catch (error) {
    if (error instanceof AuthorizationError) return { error: error.reason }
    throw error
  }
}

// `addIngresoDetalleAction` se eliminó: no la llamaba nadie. El alta manual de
// una línea en IngresoDetalleView usa `importarRemitoAction`, que es la que
// resuelve el vínculo producto-nuevo/existente. Para crear un ingreso completo
// al alta del producto se usa `spCrearIngresoConStock`.

export async function removeIngresoDetalleAction(input: {
  idIngreso: string
  idDetalle: string
}): Promise<ActionResult> {
  const g = await guarded('editar')
  if ('error' in g) return { ok: false, reason: g.error }
  try {
    await removeIngresoDetalle(input.idDetalle, input.idIngreso)
    revalidatePath(`/inventario/ingresos/${input.idIngreso}`)
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

/**
 * Cancela/revierte un ingreso. Borrador → se elimina; confirmado → da de
 * baja los ítems (solo si ninguno se movió) y lo marca cancelado.
 */
export async function cancelarIngresoAction(input: {
  idIngreso: string
  motivo?: string | null
}): Promise<ActionResult<{ modo: 'borrador' | 'confirmado'; itemsBaja: number; productosEliminados: number }>> {
  const g = await guarded('eliminar')
  if ('error' in g) return { ok: false, reason: g.error }
  try {
    const r = await spCancelarIngreso({ idIngreso: input.idIngreso, motivo: input.motivo ?? null })
    revalidatePath('/inventario/ingresos')
    revalidatePath('/inventario')
    return {
      ok: true,
      data: { modo: r.modo, itemsBaja: r.items_baja, productosEliminados: r.productos_eliminados },
    }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

/**
 * Confirmar ingreso = generar items físicos con QR único.
 * Idempotente en DB (sp_confirmar_ingreso devuelve 0 si ya está confirmado).
 */
export async function confirmarIngresoAction(input: {
  idIngreso: string
  costo?: number | null
  actualizarPrecio?: boolean
  huellaPrecios?: string | null
}): Promise<ActionResult<{ itemsGenerados: number }>> {
  const g = await guarded('crear')
  if ('error' in g) return { ok: false, reason: g.error }

  const parsed = confirmarIngresoSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  if (parsed.data.costo != null && !hasModuleAccess(g.session, 'inventario', 'cargar_costos')) {
    return { ok: false, reason: 'sin-permiso-cargar-costos' }
  }

  try {
    const count = await spConfirmarIngreso(
      parsed.data.idIngreso,
      parsed.data.actualizarPrecio !== undefined || parsed.data.huellaPrecios !== undefined
        ? {
            actualizarPrecio: parsed.data.actualizarPrecio,
            huellaPrecios: parsed.data.huellaPrecios,
          }
        : undefined,
    )
    revalidatePath('/inventario/ingresos')
    revalidatePath('/inventario')
    return { ok: true, data: { itemsGenerados: count } }
  } catch (e) {
    return { ok: false, reason: extractErrorSlug(e) }
  }
}

// ─── Import de remito PDF ─────────────────────────────────────────────

/**
 * Parsea un remito PDF (en memoria; NO se guarda el archivo) y devuelve
 * las líneas detectadas para precargarlas en la planilla de import.
 */
export async function parseRemitoPdfAction(
  form: FormData,
): Promise<ActionResult<ParsedRemito>> {
  const g = await guarded('crear')
  if ('error' in g) return { ok: false, reason: g.error }
  try {
    const file = form.get('file')
    if (!(file instanceof File)) return { ok: false, reason: 'archivo-invalido' }
    if (file.size === 0) return { ok: false, reason: 'archivo-vacio' }
    // Antes de `arrayBuffer()`: el tamaño se conoce sin materializar los bytes.
    if (file.size > MAX_PDF_BYTES) {
      return {
        ok: false,
        reason: `pdf-muy-grande: ${(file.size / 1024 / 1024).toFixed(1)}/${MAX_PDF_BYTES / 1024 / 1024}`,
      }
    }
    if (file.type && file.type !== 'application/pdf') return { ok: false, reason: 'no-es-pdf' }

    const bytes = new Uint8Array(await file.arrayBuffer())
    // La firma es el chequeo que vale; el `file.type` de arriba es un atajo
    // barato que además se puede mandar vacío desde un cliente hecho a mano.
    if (!pareceUnPdf(bytes)) return { ok: false, reason: 'no-es-pdf' }

    const parsed = await extraerRemitoDesdePdf(bytes)
    return { ok: true, data: parsed }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

type DetalleCreado = {
  id_detalle: string
  id_producto: string
  nombre: string
  cantidad: number
  costo_unitario: number | null
  talle: string | null
}

/**
 * Import masivo desde la planilla de precarga. Por cada línea:
 *  - `esNuevo` → crea el producto (marcado es_nuevo=true) + costo inicial.
 *  - si no, usa el `idProducto` vinculado a un producto existente.
 * Luego agrega la línea de detalle al ingreso borrador.
 */
export async function importarRemitoAction(input: {
  idIngreso: string
  moneda?: string
  lineas: LineaRemitoInput[]
}): Promise<ActionResult<{ creados: number; vinculados: number; detalles: DetalleCreado[]; cotizacionDesactualizada?: boolean }>> {
  const g = await guarded('crear')
  if ('error' in g) return { ok: false, reason: g.error }

  const parsed = importarRemitoSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  const tieneCosto = parsed.data.lineas.some((l) => l.costoUnitario != null)
  if (tieneCosto && !hasModuleAccess(g.session, 'inventario', 'cargar_costos')) {
    return { ok: false, reason: 'sin-permiso-cargar-costos' }
  }

  const norm = normalizarLineasRemito(parsed.data.lineas)
  if (!norm.ok) return norm

  const conversion = await resolverConversionCarga(parsed.data.moneda as 'ARS' | 'USD' | undefined, norm.lineas)
  if (!conversion.ok) return conversion
  const { cotizacionValor, cotizacionFechaValor, cotizacionDesactualizada, lineas: lineasParaDal } = conversion

  try {
    const res = await spImportarRemito({
      idIngreso: parsed.data.idIngreso,
      moneda: parsed.data.moneda,
      cotizacionAplicada: cotizacionValor,
      cotizacionFechaValor,
      lineas: lineasParaDal,
    })
    revalidatePath(`/inventario/ingresos/${parsed.data.idIngreso}`)
    revalidatePath('/inventario')
    return {
      ok: true,
      data: {
        creados: res.creados,
        vinculados: res.vinculados,
        detalles: res.detalles,
        cotizacionDesactualizada,
      },
    }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

/**
 * Alta de ingreso en UNA sola pantalla: crea la cabecera, importa todas las
 * líneas y lo confirma (genera los ítems físicos con QR) en un solo flujo.
 * No deja borradores: si el import o la confirmación fallan, se elimina la
 * cabecera recién creada para no dejar basura.
 *
 * El número de remito es opcional pero único por proveedor (índice 00038):
 * lo chequeamos antes para dar un mensaje claro.
 */
export async function crearIngresoCompletoAction(input: {
  idProveedor: string | null
  tipoIngreso: TipoIngreso
  numeroRemito?: string | null
  agregarAIngreso?: string | null
  observaciones?: string | null
  moneda?: Moneda | null
  condicionPago?: CondicionPago | null
  plazoDias?: number | null
  actualizarPrecio?: boolean
  huellaPrecios?: string | null
  lineas: LineaRemitoInput[]
}): Promise<ActionResult<{ id: string; itemsGenerados: number; cotizacionDesactualizada?: boolean }>> {
  const g = await guarded('crear')
  if ('error' in g) return { ok: false, reason: g.error }

  const cap = capacidades(g.session.modulosHabilitados)
  const tipos = tiposIngresoPermitidos(cap)
  const schema = crearIngresoCompletoSchema(tipos)
  const parsed = schema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  const tieneCosto = (parsed.data.lineas as Array<{ costoUnitario?: number | null }>).some(
    (l) => l.costoUnitario != null,
  )
  if (tieneCosto && !hasModuleAccess(g.session, 'inventario', 'cargar_costos')) {
    return { ok: false, reason: 'sin-permiso-cargar-costos' }
  }

  if (parsed.data.condicionPago != null || parsed.data.plazoDias != null) {
    if (!cap.cuentaCorriente && parsed.data.condicionPago === 'cuenta_corriente') {
      return { ok: false, reason: 'module-disabled' }
    }
    if (!parsed.data.agregarAIngreso && !hasModuleAccess(g.session, 'cuenta_corriente', 'editar')) {
      return { ok: false, reason: 'no-permission' }
    }
  }

  const ip = await getClientIp()
  const res = await crearIngresoCompleto({
    idProveedor: parsed.data.idProveedor ?? null,
    tipoIngreso: parsed.data.tipoIngreso,
    numeroRemito: parsed.data.numeroRemito,
    agregarAIngreso: parsed.data.agregarAIngreso ?? null,
    observaciones: parsed.data.observaciones,
    moneda: parsed.data.moneda ?? null,
    condicionPago: parsed.data.condicionPago ?? null,
    plazoDias: parsed.data.plazoDias ?? null,
    ip,
    ...(parsed.data.actualizarPrecio !== undefined ? { actualizarPrecio: parsed.data.actualizarPrecio } : {}),
    ...(parsed.data.huellaPrecios !== undefined ? { huellaPrecios: parsed.data.huellaPrecios } : {}),
    lineas: parsed.data.lineas as LineaRemitoInput[],
  })
  if (!res.ok) return res

  revalidatePath('/inventario/ingresos')
  revalidatePath('/inventario')
  if (parsed.data.agregarAIngreso) {
    revalidatePath(`/inventario/ingresos/${parsed.data.agregarAIngreso}`)
  }
  return res
}

export async function buscarIngresoPorRemitoAction(input: {
  idProveedor: string | null
  numeroRemito: string
}): Promise<ActionResult<IngresoPorRemitoMatch | null>> {
  const g = await guarded('crear')
  if ('error' in g) return { ok: false, reason: g.error }

  const parsed = buscarIngresoPorRemitoSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  try {
    const match = await buscarIngresoPorRemito(parsed.data)
    if (match?.estado === 'confirmado') {
      const cap = capacidades(g.session.modulosHabilitados)
      const tipos = tiposIngresoPermitidos(cap)
      if (!tipos.includes(match.tipoIngreso)) {
        return { ok: false, reason: 'tipo-ingreso-invalido' }
      }
    }
    return { ok: true, data: match }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

/**
 * Completa costos de líneas pendientes (costo_unitario null) en ingresos confirmados.
 * 3 gates: requireModuleRole('inventario', 'cargar_costos') -> Zod -> DAL.
 */
export async function completarCostoIngresoAction(input: {
  idIngreso: string
  moneda?: Moneda | null
  actualizarPrecio?: boolean
  huellaPrecios?: string | null
  lineas: Array<{ idDetalle: string; costoUnitario: number }>
}): Promise<
  ActionResult<{
    itemsActualizados: number
    cotizacionDesactualizada?: boolean
    detalles?: DetalleCostoCompletado[]
  }>
> {
  const g = await guarded('cargar_costos')
  if ('error' in g) return { ok: false, reason: g.error }

  const parsed = completarCostoIngresoSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  const ip = await getClientIp()
  const res = await completarCostoIngreso({
    idIngreso: parsed.data.idIngreso,
    moneda: parsed.data.moneda ?? null,
    lineas: parsed.data.lineas,
    ip,
    ...(parsed.data.actualizarPrecio !== undefined ? { actualizarPrecio: parsed.data.actualizarPrecio } : {}),
    ...(parsed.data.huellaPrecios !== undefined ? { huellaPrecios: parsed.data.huellaPrecios } : {}),
  })
  if (!res.ok) return res

  revalidatePath(`/inventario/ingresos/${parsed.data.idIngreso}`)
  revalidatePath('/inventario/ingresos')
  revalidatePath('/inventario')
  return res
}
