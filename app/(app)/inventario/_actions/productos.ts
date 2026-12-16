'use server'

import { revalidatePath } from 'next/cache'
import { AuthorizationError } from '@/lib/dal/errors'
import { hasModuleAccess, requireModuleRole } from '@/lib/dal/guard'
import { verifySession, type Session } from '@/lib/dal/session'
import {
  createProductoSchema,
  updateProductoSchema,
  extraerReasonZod,
} from '@/lib/validation/inventario'
import {
  spCrearStockDirecto,
  spCreateProducto,
  spSetCostoProducto,
  updateProducto,
} from '@/lib/dal/inventario/producto'
import {
  type CotizacionVigente,
  leerCotizacionVigente,
} from '@/lib/dal/precios/cotizacion'
import { spAsignarTallesAProducto } from '@/lib/dal/inventario/item'
import { spCrearIngresoConStock } from '@/lib/dal/inventario/ingreso'
import {
  excedeOperacion,
  MAX_UNIDADES_OPERACION,
  unidadesInvalidas,
} from '@/lib/inventario/dominio/limites'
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

export async function createProductoAction(input: {
  idCategoria: string
  nombre: string
  sku?: string | null
  stockMinimo?: number
  descripcion?: string | null
  pesoGramos?: number | null
  costoInicial?: number | null
  moneda?: string
  // Proveedor opcional: si viene, el stock inicial se carga como un ingreso
  // dinámico de tipo "compra" vinculado a ese proveedor (igual que un ingreso
  // de mercadería). Si va vacío, el stock se crea con alta directa.
  idProveedor?: string | null
  // Stock inicial opcional: crea items físicos por talle. Si va vacío, el
  // producto se crea sin unidades (comportamiento anterior).
  stock?: Array<{ talle: string | null; cantidad: number }>
}): Promise<ActionResult<{ id: string; itemsCreados: number; cotizacionDesactualizada?: boolean }>> {
  const g = await guarded('crear')
  if ('error' in g) return { ok: false, reason: g.error }

  const parsed = createProductoSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  if (parsed.data.costoInicial != null && !hasModuleAccess(g.session, 'inventario', 'cargar_costos')) {
    return { ok: false, reason: 'sin-permiso-cargar-costos' }
  }

  // Se valida ANTES de crear nada: si el stock viene mal, no queremos dejar
  // el producto creado y fallar recién al generar las unidades.
  const stock = (parsed.data.stock ?? []).filter((s) => s.cantidad !== 0)
  let totalUnidades = 0
  for (const s of stock) {
    const err = unidadesInvalidas(s.cantidad, `talle ${s.talle ?? 'sin talle'}`)
    if (err) return { ok: false, reason: err }
    totalUnidades += s.cantidad
  }
  if (totalUnidades > MAX_UNIDADES_OPERACION) {
    return { ok: false, reason: excedeOperacion(totalUnidades) }
  }

  const conversion = await resolverConversionCarga(
    parsed.data.moneda,
    parsed.data.costoInicial != null && parsed.data.costoInicial > 0 ? [{ costoUnitario: parsed.data.costoInicial }] : [],
  )
  if (!conversion.ok) return conversion

  const { esUsd, cotizacionValor, cotizacionFechaValor, cotizacionDesactualizada } = conversion
  const costoArs = conversion.lineas[0]?.costoUnitario ?? parsed.data.costoInicial ?? null
  const costoOriginalUsd = conversion.lineas[0]?.costoOriginalUsd ?? null
  const cotizacionAplicada = cotizacionValor

  try {
    const id = await spCreateProducto({
      idCategoria: parsed.data.idCategoria,
      nombre: parsed.data.nombre.trim(),
      sku: parsed.data.sku?.trim() || null,
      stockMinimo: parsed.data.stockMinimo ?? 0,
      descripcion: parsed.data.descripcion?.trim() || null,
      pesoGramos: parsed.data.pesoGramos ?? null,
    })
    const entraPorIngreso = stock.length > 0 && Boolean(parsed.data.idProveedor)
    if (!entraPorIngreso && parsed.data.costoInicial != null && parsed.data.costoInicial > 0) {
      await spSetCostoProducto({
        idProducto: id,
        costo: esUsd ? costoArs! : parsed.data.costoInicial,
        moneda: parsed.data.moneda ?? 'ARS',
        motivo: 'costo inicial',
        costoOriginalUsd,
        cotizacionAplicada,
        cotizacionFechaValor,
      })
    }
    let itemsCreados = 0
    if (stock.length > 0) {
      const costoParaStock = parsed.data.costoInicial != null && parsed.data.costoInicial > 0
        ? (esUsd ? costoArs : parsed.data.costoInicial)
        : null

      if (parsed.data.idProveedor) {
        // Ingreso "compra" dinámico: crea borrador, inserta todos los talles y
        // confirma en una sola transacción. Mismo circuito que /inventario/ingresos.
        itemsCreados = await spCrearIngresoConStock({
          idProveedor: parsed.data.idProveedor,
          idProducto: id,
          tipoIngreso: 'compra',
          observaciones: 'Ingreso automático al alta del producto',
          items: stock,
          costoUnitario: costoParaStock,
          costoOriginalUsd,
          cotizacionAplicada,
          cotizacionFechaValor,
        })
        revalidatePath('/inventario/ingresos')
      } else {
        itemsCreados = await spCrearStockDirecto({
          idProducto: id,
          costo: costoParaStock,
          items: stock,
        })
      }
    }
    revalidatePath('/inventario')
    return { ok: true, data: { id, itemsCreados, cotizacionDesactualizada } }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function updateProductoAction(
  id: string,
  patch: {
    nombre?: string
    sku?: string | null
    descripcion?: string | null
    stock_minimo?: number
    id_categoria?: string
    activo?: boolean
    peso_gramos?: number | null
  },
): Promise<ActionResult> {
  const g = await guarded('editar')
  if ('error' in g) return { ok: false, reason: g.error }

  const parsed = updateProductoSchema.safeParse(patch)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  try {
    await updateProducto(id, parsed.data)
    revalidatePath('/inventario')
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

/**
 * Asigna talles retroactivamente a ítems que se ingresaron sin talle y
 * siguen `disponible`. El RPC valida el cupo (no puede exceder los
 * disponibles-sin-talle), asigna FIFO y registra ajuste + auditoría.
 */
export async function asignarTallesProductoAction(input: {
  idProducto: string
  distribucion: Array<{ talle: string; cantidad: number }>
}): Promise<ActionResult<{ actualizados: number }>> {
  const g = await guarded('editar')
  if ('error' in g) return { ok: false, reason: g.error }
  try {
    const { actualizados } = await spAsignarTallesAProducto(input)
    revalidatePath('/inventario')
    revalidatePath(`/inventario/productos/${input.idProducto}/ficha`)
    return { ok: true, data: { actualizados } }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

/**
 * Lectura pura de la cotización vigente para visualización de formularios en inventario.
 * Autoriza con inventario.ver, no consulta al BCRA ni escribe en base de datos.
 */
export async function leerCotizacionVigenteAction(): Promise<
  ActionResult<CotizacionVigente | null>
> {
  const g = await guarded('ver')
  if ('error' in g) return { ok: false, reason: g.error }
  try {
    const cot = await leerCotizacionVigente()
    return { ok: true, data: cot }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}
