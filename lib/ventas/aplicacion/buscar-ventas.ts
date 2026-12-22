import 'server-only'

import { resolverCodigo } from '@/lib/dal/inventario/codigo'
import {
  buscarVentaPorNumero,
  buscarVentasPorProductoOItem,
  buscarVentasPuntual,
  type VentaListada,
} from '@/lib/dal/ventas/venta'
import type { CanalVenta } from '@/lib/types/ventas'
import {
  BUSQUEDA_VENTA_MAX_RESULTADOS,
  buscarVentasPorProductoSchema,
  buscarVentasPuntualSchema,
} from '@/lib/validation/ventas'
import {
  codigoResueltoAFiltroVenta,
  combinarResultadosBusqueda,
  parsearNumeroVentaBusqueda,
} from '@/lib/ventas/dominio/busqueda'

async function buscarPorCodigo(
  codigo: string,
  canal?: CanalVenta,
): Promise<VentaListada[]> {
  const traducido = codigoResueltoAFiltroVenta(
    await resolverCodigo(codigo, { sku: true, nombre: true }),
  )
  if (!traducido.ok) return []
  const parsed = buscarVentasPorProductoSchema.safeParse(
    traducido.filtro.tipo === 'item'
      ? { idItem: traducido.filtro.idItem, canal }
      : { idProducto: traducido.filtro.idProducto, talle: traducido.filtro.talle, canal },
  )
  return parsed.success ? buscarVentasPorProductoOItem(parsed.data) : []
}

/**
 * Ejecuta la búsqueda puntual del listado de ventas:
 * - Si viene texto (`q`), corre en paralelo la búsqueda por N°/cliente y la
 *   resolución por código (QR/SKU/nombre), combinando sin duplicados.
 * - Si viene `producto` (y opcionalmente `talle`), filtra por producto/talle.
 */
export async function buscarVentas(input: {
  q?: string
  producto?: string
  talle?: string
  canal?: CanalVenta
}): Promise<{ ventas: VentaListada[]; reason: string | null }> {
  const busquedaRaw = input.q?.trim() ?? ''
  const productoRaw = input.producto?.trim() ?? ''
  const talleRaw = input.talle?.trim() ?? ''

  if (busquedaRaw) {
    const numeroBuscado = parsearNumeroVentaBusqueda(busquedaRaw)
    const texto = buscarVentasPuntualSchema.safeParse({ q: busquedaRaw, canal: input.canal })
    const [porNumero, porTexto, porCodigo] = await Promise.all([
      numeroBuscado !== null
        ? buscarVentaPorNumero({ numero: numeroBuscado, canal: input.canal })
        : Promise.resolve([] as VentaListada[]),
      texto.success ? buscarVentasPuntual(texto.data) : Promise.resolve([] as VentaListada[]),
      buscarPorCodigo(busquedaRaw, input.canal),
    ])
    if (numeroBuscado === null && !texto.success && porCodigo.length === 0) {
      return {
        ventas: [],
        reason: texto.error.issues[0]?.message ?? 'busqueda-invalida',
      }
    }
    return {
      ventas: combinarResultadosBusqueda(
        [porTexto, porCodigo],
        BUSQUEDA_VENTA_MAX_RESULTADOS,
        porNumero,
      ),
      reason: null,
    }
  }

  const parsed = buscarVentasPorProductoSchema.safeParse({
    idProducto: productoRaw,
    talle: talleRaw || undefined,
    canal: input.canal,
  })
  if (!parsed.success) {
    return { ventas: [], reason: 'payload-invalido' }
  }
  return { ventas: await buscarVentasPorProductoOItem(parsed.data), reason: null }
}
