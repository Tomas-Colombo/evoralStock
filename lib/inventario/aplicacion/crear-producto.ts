import 'server-only'

import { spCrearProductoCompleto } from '@/lib/dal/inventario/producto'
import { getProveedor } from '@/lib/dal/inventario/proveedor'
import {
  CARGA_EXCEDE_MAXIMO,
  excedeMaximoOperacion,
  unidadesInvalidas,
} from '@/lib/inventario/dominio/limites'
import { tipoIngresoDeProveedor } from '@/lib/inventario/dominio/tipo-ingreso'
import type { TipoIngreso } from '@/lib/types/inventario'
import { resolverConversionCarga } from './conversion-carga'

/**
 * Alta atómica de producto con costo inicial opcional (en ARS o USD) y stock
 * inicial opcional (por ingreso de compra o consignación según el proveedor si
 * trae proveedor, o stock directo si no).
 */
export async function crearProducto(input: {
  idCategoria: string
  nombre: string
  sku?: string | null
  stockMinimo?: number
  descripcion?: string | null
  pesoGramos?: number | null
  costoInicial?: number | null
  moneda?: string | null
  condicionPago?: string | null
  plazoDias?: number | null
  idProveedor?: string | null
  consignacionHabilitada?: boolean
  stock?: Array<{ talle: string | null; cantidad: number }>
  ip?: string | null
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
  const stock = (input.stock ?? []).filter((s) => s.cantidad !== 0)
  let totalUnidades = 0
  for (const s of stock) {
    const err = unidadesInvalidas(s.cantidad, `talle ${s.talle ?? 'sin talle'}`)
    if (err) return { ok: false, reason: err }
    totalUnidades += s.cantidad
  }
  if (excedeMaximoOperacion(totalUnidades)) {
    return { ok: false, reason: CARGA_EXCEDE_MAXIMO }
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

  let tipoIngreso: TipoIngreso = 'compra'
  if (stock.length > 0 && input.idProveedor) {
    let proveedor: Awaited<ReturnType<typeof getProveedor>>
    try {
      proveedor = await getProveedor(input.idProveedor)
    } catch (e) {
      return { ok: false, reason: (e as Error).message }
    }
    if (!proveedor) {
      return { ok: false, reason: 'proveedor-not-found' }
    }
    tipoIngreso = tipoIngresoDeProveedor(proveedor.tipo, Boolean(input.consignacionHabilitada))
  }

  const entraPorIngreso = stock.length > 0 && Boolean(input.idProveedor)
  const costoInicialParam =
    input.costoInicial != null && input.costoInicial > 0
      ? esUsd
        ? costoArs
        : input.costoInicial
      : input.costoInicial ?? null

  try {
    const { idProducto, itemsCreados } = await spCrearProductoCompleto({
      idCategoria: input.idCategoria,
      nombre: input.nombre.trim(),
      sku: input.sku?.trim() || null,
      stockMinimo: input.stockMinimo ?? 0,
      descripcion: input.descripcion?.trim() || null,
      pesoGramos: input.pesoGramos ?? null,
      costoInicial: costoInicialParam,
      moneda: input.moneda ?? null,
      condicionPago: input.condicionPago ?? null,
      plazoDias: input.plazoDias ?? null,
      costoOriginalUsd,
      cotizacionAplicada,
      cotizacionFechaValor,
      idProveedor: input.idProveedor ?? null,
      tipoIngreso,
      stock,
      ip: input.ip ?? null,
    })

    return {
      ok: true,
      data: {
        id: idProducto,
        itemsCreados,
        cotizacionDesactualizada,
        entroPorIngreso: entraPorIngreso,
      },
    }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}
