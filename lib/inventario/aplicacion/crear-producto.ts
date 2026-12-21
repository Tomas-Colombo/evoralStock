import 'server-only'

import {
  spCrearStockDirecto,
  spCreateProducto,
  spSetCostoProducto,
} from '@/lib/dal/inventario/producto'
import { spCrearIngresoConStock } from '@/lib/dal/inventario/ingreso'
import {
  excedeOperacion,
  MAX_UNIDADES_OPERACION,
  unidadesInvalidas,
} from '@/lib/inventario/dominio/limites'
import { resolverConversionCarga } from './conversion-carga'

/**
 * Alta de producto con costo inicial opcional (en ARS o USD) y stock inicial
 * opcional (por ingreso de compra si trae proveedor, o stock directo si no).
 */
export async function crearProducto(input: {
  idCategoria: string
  nombre: string
  sku?: string | null
  stockMinimo?: number
  descripcion?: string | null
  pesoGramos?: number | null
  costoInicial?: number | null
  moneda?: string
  idProveedor?: string | null
  stock?: Array<{ talle: string | null; cantidad: number }>
}): Promise<
  | {
      ok: true
      data: {
        id: string
        itemsCreados: number
        cotizacionDesactualizada?: boolean
        entroPorIngreso: boolean
      }
    }
  | { ok: false; reason: string }
> {
  // Se valida ANTES de crear nada: si el stock viene mal, no queremos dejar
  // el producto creado y fallar recién al generar las unidades.
  const stock = (input.stock ?? []).filter((s) => s.cantidad !== 0)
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
    input.moneda,
    input.costoInicial != null && input.costoInicial > 0 ? [{ costoUnitario: input.costoInicial }] : [],
  )
  if (!conversion.ok) return conversion

  const { esUsd, cotizacionValor, cotizacionFechaValor, cotizacionDesactualizada } = conversion
  const costoArs = conversion.lineas[0]?.costoUnitario ?? input.costoInicial ?? null
  const costoOriginalUsd = conversion.lineas[0]?.costoOriginalUsd ?? null
  const cotizacionAplicada = cotizacionValor

  try {
    const id = await spCreateProducto({
      idCategoria: input.idCategoria,
      nombre: input.nombre.trim(),
      sku: input.sku?.trim() || null,
      stockMinimo: input.stockMinimo ?? 0,
      descripcion: input.descripcion?.trim() || null,
      pesoGramos: input.pesoGramos ?? null,
    })
    const entraPorIngreso = stock.length > 0 && Boolean(input.idProveedor)
    if (!entraPorIngreso && input.costoInicial != null && input.costoInicial > 0) {
      await spSetCostoProducto({
        idProducto: id,
        costo: esUsd ? costoArs! : input.costoInicial,
        moneda: input.moneda ?? 'ARS',
        motivo: 'costo inicial',
        costoOriginalUsd,
        cotizacionAplicada,
        cotizacionFechaValor,
      })
    }
    let itemsCreados = 0
    if (stock.length > 0) {
      const costoParaStock =
        input.costoInicial != null && input.costoInicial > 0
          ? esUsd
            ? costoArs
            : input.costoInicial
          : null

      if (input.idProveedor) {
        // Ingreso "compra" dinámico: crea borrador, inserta todos los talles y
        // confirma en una sola transacción. Mismo circuito que /inventario/ingresos.
        itemsCreados = await spCrearIngresoConStock({
          idProveedor: input.idProveedor,
          idProducto: id,
          tipoIngreso: 'compra',
          observaciones: 'Ingreso automático al alta del producto',
          items: stock,
          costoUnitario: costoParaStock,
          costoOriginalUsd,
          cotizacionAplicada,
          cotizacionFechaValor,
        })
      } else {
        itemsCreados = await spCrearStockDirecto({
          idProducto: id,
          costo: costoParaStock,
          items: stock,
        })
      }
    }
    return {
      ok: true,
      data: {
        id,
        itemsCreados,
        cotizacionDesactualizada,
        entroPorIngreso: entraPorIngreso,
      },
    }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}
