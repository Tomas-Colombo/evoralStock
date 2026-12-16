'use server'

import { revalidatePath } from 'next/cache'
import { AuthorizationError } from '@/lib/dal/errors'
import { hasModuleAccess, requireModuleRole } from '@/lib/dal/guard'
import { verifySession, type Session } from '@/lib/dal/session'
import { capacidades, tiposIngresoPermitidos } from '@/lib/modulos/capacidades'
import {
  crearIngresoCompletoSchema,
  confirmarIngresoSchema,
  importarRemitoSchema,
  completarCostoIngresoSchema,
  extraerReasonZod,
} from '@/lib/validation/inventario'
import { getClientIp } from '@/lib/utils/ip'
import {
  createIngresoBorrador,
  removeIngresoDetalle,
  remitoDuplicado,
  spCancelarIngreso,
  spConfirmarIngreso,
  spImportarRemito,
  spCompletarCostoIngreso,
} from '@/lib/dal/inventario/ingreso'
import {
  excedeOperacion,
  MAX_PDF_BYTES,
  MAX_UNIDADES_OPERACION,
  montoInvalido,
  unidadesInvalidas,
} from '@/lib/inventario/dominio/limites'
import { extraerRemitoDesdePdf } from '@/lib/inventario/remito-pdf.server'
import { pareceUnPdf, type ParsedRemito } from '@/lib/inventario/dominio/remito-pdf'
import type { TipoIngreso } from '@/lib/types/inventario'
import { type ActionResult, resolverConversionCarga } from './helpers'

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
    const count = await spConfirmarIngreso(parsed.data.idIngreso)
    revalidatePath('/inventario/ingresos')
    revalidatePath('/inventario')
    return { ok: true, data: { itemsGenerados: count } }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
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

/** Línea de remito tal como la manda la UI (cantidad + desglose por talle). */
type LineaRemitoInput = {
  esNuevo: boolean
  idProducto: string | null
  // Categoría del producto nuevo (requerida si esNuevo). Es por línea:
  // cada producto puede ir a una categoría distinta.
  idCategoria: string | null
  nombre: string
  cantidad: number
  costoUnitario?: number | null
  // Desglose por talle opcional; si va, crea una línea de detalle por talle.
  talles?: Array<{ talle: string | null; cantidad: number }>
}

/** Línea normalizada para sp_importar_remito (partes = una línea por talle). */
type LineaRemitoSp = {
  esNuevo: boolean
  idProducto: string | null
  idCategoria: string | null
  nombre: string
  costoUnitario: number | null
  partes: Array<{ talle: string | null; cantidad: number }>
}

/**
 * Valida y normaliza las líneas a la forma que espera sp_importar_remito.
 * La cantidad de la línea manda: el desglose por talle distribuye esas
 * unidades y lo no asignado queda "sin talle". Devuelve un mensaje claro
 * (en TS, antes de tocar la DB) o las líneas listas para el SP.
 */
function normalizarLineasRemito(
  lineas: LineaRemitoInput[],
): { ok: true; lineas: LineaRemitoSp[] } | { ok: false; reason: string } {
  if (lineas.length === 0) return { ok: false, reason: 'sin-lineas' }

  const out: LineaRemitoSp[] = []
  let totalUnidades = 0
  for (const l of lineas) {
    const nombre = l.nombre.trim()
    if (!nombre) return { ok: false, reason: 'linea-sin-nombre' }
    const errCantidad = unidadesInvalidas(l.cantidad, nombre)
    if (errCantidad) return { ok: false, reason: errCantidad }
    if (l.costoUnitario != null) {
      const errCosto = montoInvalido(l.costoUnitario, nombre)
      if (errCosto) return { ok: false, reason: errCosto }
    }
    if (l.esNuevo && !l.idCategoria) return { ok: false, reason: `falta-categoria-producto: ${nombre}` }
    if (!l.esNuevo && !l.idProducto) return { ok: false, reason: `falta-producto-linea: ${nombre}` }

    // Las partes en cero son filas vacías del formulario y se descartan;
    // cualquier otro valor raro (negativo, fraccionario, gigante) corta.
    const breakdown = (l.talles ?? []).filter((t) => t.cantidad !== 0)
    for (const t of breakdown) {
      const errTalle = unidadesInvalidas(t.cantidad, `${nombre} · talle ${t.talle ?? 'sin talle'}`)
      if (errTalle) return { ok: false, reason: errTalle }
    }
    const asignado = breakdown.reduce((a, t) => a + t.cantidad, 0)
    if (asignado > l.cantidad) {
      return { ok: false, reason: `talles-superan-cantidad: ${nombre}` }
    }

    totalUnidades += l.cantidad
    if (totalUnidades > MAX_UNIDADES_OPERACION) {
      return { ok: false, reason: excedeOperacion(totalUnidades) }
    }
    const resto = l.cantidad - asignado
    const partes =
      breakdown.length > 0
        ? [...breakdown, ...(resto > 0 ? [{ talle: null as string | null, cantidad: resto }] : [])]
        : [{ talle: null as string | null, cantidad: l.cantidad }]

    out.push({
      esNuevo: l.esNuevo,
      idProducto: l.esNuevo ? null : l.idProducto,
      idCategoria: l.esNuevo ? l.idCategoria : null,
      nombre,
      costoUnitario: l.costoUnitario ?? null,
      partes,
    })
  }
  return { ok: true, lineas: out }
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
  observaciones?: string | null
  moneda?: string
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

  const norm = normalizarLineasRemito(parsed.data.lineas as LineaRemitoInput[])
  if (!norm.ok) return norm

  const numeroRemito = parsed.data.numeroRemito?.trim() || null
  const idProveedor = parsed.data.idProveedor || null

  const conversion = await resolverConversionCarga(parsed.data.moneda as 'ARS' | 'USD' | undefined, norm.lineas)
  if (!conversion.ok) return conversion
  const { cotizacionValor, cotizacionFechaValor, cotizacionDesactualizada, lineas: lineasParaDal } = conversion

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
      tenantId: g.tenantId,
      idProveedor,
      tipoIngreso: parsed.data.tipoIngreso,
      numeroRemito,
      observaciones: parsed.data.observaciones?.trim() || null,
      idUsuarioAlta: g.userId,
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
      moneda: parsed.data.moneda,
      cotizacionAplicada: cotizacionValor,
      cotizacionFechaValor,
      lineas: lineasParaDal,
    })
    const itemsGenerados = await spConfirmarIngreso(idIngreso)
    revalidatePath('/inventario/ingresos')
    revalidatePath('/inventario')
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

/**
 * Completa costos de líneas pendientes (costo_unitario null) en ingresos confirmados.
 * 3 gates: requireModuleRole('inventario', 'cargar_costos') -> Zod -> DAL.
 */
export async function completarCostoIngresoAction(input: {
  idIngreso: string
  lineas: Array<{ idDetalle: string; costoUnitario: number }>
}): Promise<ActionResult<{ itemsActualizados: number }>> {
  const g = await guarded('cargar_costos')
  if ('error' in g) return { ok: false, reason: g.error }

  const parsed = completarCostoIngresoSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  try {
    const ip = await getClientIp()
    const itemsActualizados = await spCompletarCostoIngreso({
      idIngreso: parsed.data.idIngreso,
      lineas: parsed.data.lineas,
      ip,
    })
    revalidatePath(`/inventario/ingresos/${parsed.data.idIngreso}`)
    revalidatePath('/inventario/ingresos')
    revalidatePath('/inventario')
    return { ok: true, data: { itemsActualizados } }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}
