import { createServerClient } from '../supabase'
import { calcularSnapshotPrecio } from '../precios/resolucion'
import { resolverCodigo } from '../inventario/codigo'
import { listItemsDisponibles } from '../inventario/item'
import { getProductoConCategoria } from '../inventario/producto'
import {
  armarRespuestaElegirTalle,
  decidirLookupPorTalle,
  motivoProductoNoOperable,
  type ResultadoArmarElegirTalle,
} from '../../inventario/dominio/codigo'
import { evaluarCantidadDisponible } from '../../inventario/dominio/cantidades'
import type { ItemProductoRow, ProductoRowConCategoria } from '../../types/inventario'
import type { LineaCarrito } from '../../types/ventas'

export type ItemConsignacionLookup = {
  id_item: string
  id_producto: string
  nombre_producto: string
  codigo_barra: string | null
  sku: string
  talle: string | null
  precio_actual: number
}

export type LookupItemResult =
  | {
      ok: true
      data: ItemConsignacionLookup
      items?: ItemConsignacionLookup[]
      aviso?: 'stock-parcial-disponible'
    }
  | ResultadoArmarElegirTalle
  | {
      ok: false
      reason: string
      estado?: string
    }

export async function lookupItemParaConsignacionRevendedora(
  qr: string | undefined,
  idRevendedora: string,
  excluir: string[] = [],
  opts?: { idProducto?: string; talle?: string | null; sinTalle?: boolean; cantidad?: number },
): Promise<LookupItemResult> {
  const supabase = await createServerClient()

  if (!qr && !opts?.idProducto) {
    return { ok: false, reason: 'qr-vacio' }
  }

  if (idRevendedora) {
    const { data: rev, error: revError } = await supabase
      .from('revendedora')
      .select('activo')
      .eq('id_revendedora', idRevendedora)
      .maybeSingle()

    if (revError) throw revError
    if (!rev) return { ok: false, reason: 'revendedora-not-found' }
    if (!rev.activo) return { ok: false, reason: 'revendedora-inactiva' }
  }

  // QR exacto, SKU (con talle opcional) o nombre de producto.
  const resuelto = qr ? await resolverCodigo(qr, { nombre: true }) : null
  if (!resuelto && !opts?.idProducto) return { ok: false, reason: 'item-not-found' }

  const excluidos = new Set(excluir)
  let candidatos: ItemProductoRow[]
  let productoResuelto: ProductoRowConCategoria | null = null

  if (resuelto?.tipo === 'item') {
    productoResuelto = await getProductoConCategoria(resuelto.item.id_producto)
    const motivoNoOp = motivoProductoNoOperable(productoResuelto)
    if (motivoNoOp) return { ok: false, reason: motivoNoOp }
    if (resuelto.item.estado_item !== 'disponible') {
      return { ok: false, reason: 'item-no-disponible', estado: resuelto.item.estado_item }
    }
    candidatos = [resuelto.item]
  } else {
    productoResuelto =
      resuelto?.tipo === 'producto'
        ? resuelto.producto
        : opts?.idProducto
          ? await getProductoConCategoria(opts.idProducto)
          : null

    if (!productoResuelto) return { ok: false, reason: 'item-not-found' }

    const motivoNoOp = motivoProductoNoOperable(productoResuelto)
    if (motivoNoOp) return { ok: false, reason: motivoNoOp }

    const talleExplicito =
      (resuelto?.tipo === 'producto' ? resuelto.talle : null) ?? opts?.talle ?? null
    const tallesCategoria = productoResuelto.categoria?.talles ?? []
    const decision = decidirLookupPorTalle({
      tallesCategoria,
      talleExplicito,
      sinTalleExplicito: opts?.sinTalle ?? false,
    })

    if (decision.modo === 'desambiguar') {
      const { data: todasRows, error: dispErr } = await supabase
        .from('item_producto')
        .select('id_item, talle')
        .eq('id_producto', productoResuelto.id_producto)
        .eq('estado_item', 'disponible')
      if (dispErr) throw dispErr

      const todasDisponibles = (todasRows ?? []) as Array<{ id_item: string; talle: string | null }>
      if (todasDisponibles.length === 0) {
        return armarRespuestaElegirTalle({
          idProducto: productoResuelto.id_producto,
          productoNombre: productoResuelto.nombre,
          tallesCategoria,
          libres: [],
          totalDisponible: 0,
        })
      }

      const noExcluidas = todasDisponibles.filter((c) => !excluidos.has(c.id_item))
      const bloqueos =
        noExcluidas.length > 0
          ? await motivosDeBloqueo(noExcluidas.map((c) => c.id_item))
          : new Map<string, string>()
      const libres = noExcluidas.filter((c) => !bloqueos.has(c.id_item))

      return armarRespuestaElegirTalle({
        idProducto: productoResuelto.id_producto,
        productoNombre: productoResuelto.nombre,
        tallesCategoria,
        libres,
        totalDisponible: todasDisponibles.length,
      })
    }

    const todos = await listItemsDisponibles(productoResuelto.id_producto, decision.filtroTalle)
    if (todos.length === 0) return { ok: false, reason: 'sku-sin-stock' }

    candidatos = todos.filter((c) => !excluidos.has(c.id_item))
    if (candidatos.length === 0) {
      return { ok: false, reason: 'sku-sin-stock-libre' }
    }
  }

  // Por SKU o nombre se toma la primera unidad libre. Antes se tomaba la
  // primera disponible y, si estaba reservada, se rechazaba el código aunque
  // hubiera otras unidades libres del mismo producto.
  const bloqueos = await motivosDeBloqueo(candidatos.map((c) => c.id_item))
  const libres = candidatos.filter((c) => !bloqueos.has(c.id_item))
  if (libres.length === 0) {
    return { ok: false, reason: bloqueos.get(candidatos[0].id_item) ?? 'item-not-found' }
  }

  const producto = productoResuelto ?? (await getProductoParaLookup(supabase, libres[0].id_producto))

  if (opts?.cantidad && opts.cantidad > 1) {
    const evaluacion = evaluarCantidadDisponible(opts.cantidad, libres.length)
    const elegidos = libres.slice(0, evaluacion.entregadas)
    const items: ItemConsignacionLookup[] = elegidos.map((it) => ({
      id_item: it.id_item,
      id_producto: it.id_producto,
      nombre_producto: producto?.nombre || 'Producto',
      codigo_barra: it.qr_code,
      sku: producto?.sku || '',
      talle: it.talle || null,
      precio_actual: Number(producto?.precio_venta || 0),
    }))

    return {
      ok: true,
      data: items[0],
      items,
      ...(evaluacion.aviso ? { aviso: evaluacion.aviso } : {}),
    }
  }

  const item = libres[0]
  return {
    ok: true,
    data: {
      id_item: item.id_item,
      id_producto: item.id_producto,
      nombre_producto: producto?.nombre || 'Producto',
      codigo_barra: item.qr_code,
      sku: producto?.sku || '',
      talle: item.talle || null,
      precio_actual: Number(producto?.precio_venta || 0),
    },
  }
}

async function getProductoParaLookup(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  idProducto: string,
): Promise<{ nombre: string; sku: string | null; precio_venta: number | null } | null> {
  const { data, error } = await supabase
    .from('producto')
    .select('nombre, sku, precio_venta')
    .eq('id_producto', idProducto)
    .maybeSingle()
  if (error) throw error
  return data
}

/**
 * Por qué no se puede consignar cada ítem: reserva activa, consignación de
 * proveedor pendiente o consignación de revendedora abierta. Tres consultas
 * para todos los candidatos juntos, no tres por candidato.
 */
async function motivosDeBloqueo(ids: string[]): Promise<Map<string, string>> {
  const supabase = await createServerClient()
  const [reservas, consigProv, consigRev] = await Promise.all([
    supabase.from('detalle_reserva').select('id_item').in('id_item', ids).eq('estado', 'activa'),
    supabase
      .from('consignacion_detalle')
      .select('id_item')
      .in('id_item', ids)
      .eq('estado', 'pendiente'),
    supabase
      .from('consignacion_revendedora_detalle')
      .select('id_item')
      .in('id_item', ids)
      .in('estado_detalle', ['pendiente', 'en_poder']),
  ])
  for (const r of [reservas, consigProv, consigRev]) if (r.error) throw r.error

  const filas = (r: { data: unknown }) => (r.data ?? []) as { id_item: string }[]
  // Se cargan de menor a mayor prioridad para que gane el mismo motivo que
  // devolvían los chequeos secuenciales de antes: la reserva primero.
  const motivos = new Map<string, string>()
  for (const f of filas(consigRev)) motivos.set(f.id_item, 'item-ya-en-consignacion-revendedora')
  for (const f of filas(consigProv)) motivos.set(f.id_item, 'item-ya-en-consignacion-pendiente')
  for (const f of filas(reservas)) motivos.set(f.id_item, 'item-en-reserva')
  return motivos
}

export async function lookupItemParaVentaRevendedora(
  code: string | undefined,
  idRevendedora: string,
  idProducto?: string,
  excluir: string[] = [],
  opts?: { talle?: string | null; sinTalle?: boolean },
): Promise<
  | {
      ok: true
      data: {
        item: {
          id_item: string
          id_producto: string
          nombre_producto: string
          qr_code: string
          sku: string | null
          talle: string | null
          precio_actual: number
        }
        linea: LineaCarrito
      }
    }
  | ResultadoArmarElegirTalle
  | { ok: false; reason: string }
> {
  const supabase = await createServerClient()

  if (!code && !idProducto) {
    return { ok: false, reason: 'qr-vacio' }
  }

  if (!idRevendedora) {
    return { ok: false, reason: 'revendedora-requerida' }
  }

  const { data: rev, error: revError } = await supabase
    .from('revendedora')
    .select('activo')
    .eq('id_revendedora', idRevendedora)
    .maybeSingle()

  if (revError) throw revError
  if (!rev) return { ok: false, reason: 'revendedora-not-found' }
  if (!rev.activo) return { ok: false, reason: 'revendedora-inactiva' }

  let itemId: string | null = null
  let productoResuelto: ProductoRowConCategoria | null = null
  let talleDeCodigo: string | null = null

  if (code) {
    const resuelto = await resolverCodigo(code, { nombre: true })
    if (resuelto?.tipo === 'item') {
      itemId = resuelto.item.id_item
    } else if (resuelto?.tipo === 'producto') {
      productoResuelto = resuelto.producto
      talleDeCodigo = resuelto.talle
    }
  }

  if (!itemId && (productoResuelto || idProducto)) {
    const producto =
      productoResuelto ?? (idProducto ? await getProductoConCategoria(idProducto) : null)
    if (!producto) {
      return { ok: false, reason: 'item-not-found' }
    }

    const motivoNoOp = motivoProductoNoOperable(producto)
    if (motivoNoOp) return { ok: false, reason: motivoNoOp }

    const tallesCategoria = producto.categoria?.talles ?? []
    const decision = decidirLookupPorTalle({
      tallesCategoria,
      talleExplicito: talleDeCodigo ?? opts?.talle ?? null,
      sinTalleExplicito: opts?.sinTalle ?? false,
    })

    const { data: itemsCandidatos, error: candErr } = await supabase
      .from('consignacion_revendedora_detalle')
      .select(`
        id_item,
        consignacion_revendedora!inner (
          id_revendedora,
          confirmada,
          estado
        ),
        item:item_producto!inner (
          id_item,
          id_producto,
          estado_item,
          talle
        )
      `)
      .eq('consignacion_revendedora.id_revendedora', idRevendedora)
      .eq('consignacion_revendedora.confirmada', true)
      .eq('consignacion_revendedora.estado', 'abierta')
      .eq('estado_detalle', 'en_poder')
      .eq('item.id_producto', producto.id_producto)
      .eq('item.estado_item', 'en_revendedora')
    if (candErr) throw candErr

    const todosEnPoder = (itemsCandidatos ?? []) as unknown as Array<{
      id_item: string
      item?: { talle?: string | null } | null
    }>
    const excluidos = new Set(excluir)

    if (decision.modo === 'desambiguar') {
      const libresEnPoder = todosEnPoder
        .filter((c) => !excluidos.has(c.id_item))
        .map((c) => ({ talle: c.item?.talle ?? null }))

      return armarRespuestaElegirTalle({
        idProducto: producto.id_producto,
        productoNombre: producto.nombre,
        tallesCategoria,
        libres: libresEnPoder,
        totalDisponible: todosEnPoder.length,
      })
    }

    const delTalle = todosEnPoder.filter((c) => {
      const t = c.item?.talle ?? null
      if (decision.filtroTalle === undefined) return true
      if (decision.filtroTalle === null) return t === null
      return t !== null && t.toUpperCase() === decision.filtroTalle.toUpperCase()
    })
    if (delTalle.length === 0) {
      return { ok: false, reason: 'sku-sin-stock' }
    }

    // `excluir` son las unidades que ya están en el carrito. Sin saltearlas,
    // la segunda unidad del mismo producto devolvía otra vez la primera y el
    // carrito la rebotaba como duplicada.
    const libresDelTalle = delTalle.filter((c) => !excluidos.has(c.id_item))
    if (libresDelTalle.length === 0) {
      return { ok: false, reason: 'sku-sin-stock-libre' }
    }
    itemId = libresDelTalle[0]!.id_item
  }

  if (!itemId) {
    return { ok: false, reason: 'item-not-found' }
  }

  const { data: itemCompleto, error: errComp } = await supabase
    .from('item_producto')
    .select(`
      id_item,
      id_producto,
      qr_code,
      talle,
      estado_item,
      producto (
        id_producto,
        nombre,
        sku,
        precio_venta,
        activo,
        categoria (
          id_categoria,
          nombre
        )
      )
    `)
    .eq('id_item', itemId)
    .maybeSingle()

  if (errComp) throw errComp
  if (!itemCompleto) return { ok: false, reason: 'item-not-found' }

  const prodCheck = itemCompleto.producto as unknown as { activo?: boolean | null } | null
  const motivoNoOpQr = motivoProductoNoOperable(prodCheck)
  if (motivoNoOpQr) return { ok: false, reason: motivoNoOpQr }

  if (itemCompleto.estado_item !== 'en_revendedora') {
    return { ok: false, reason: 'item-no-en-revendedora' }
  }

  const { data: detalleConsig } = await supabase
    .from('consignacion_revendedora_detalle')
    .select(`
      id_consignacion_revendedora_detalle,
      consignacion_revendedora!inner (
        id_revendedora,
        confirmada,
        estado
      )
    `)
    .eq('id_item', itemId)
    .eq('estado_detalle', 'en_poder')
    .eq('consignacion_revendedora.id_revendedora', idRevendedora)
    .eq('consignacion_revendedora.confirmada', true)
    .eq('consignacion_revendedora.estado', 'abierta')
    .maybeSingle()

  if (!detalleConsig) {
    return { ok: false, reason: 'item-no-en-revendedora' }
  }

  type ProductoRel = {
    id_producto: string
    nombre: string
    sku: string | null
    precio_venta: number | null
    categoria: { id_categoria: string; nombre: string } | null
  } | null

  const prod = itemCompleto.producto as unknown as ProductoRel
  const snap = await calcularSnapshotPrecio({
    idProducto: itemCompleto.id_producto,
    formaPago: 'efectivo',
  })

  if (!snap.ok) {
    return { ok: false, reason: snap.reason }
  }

  const linea: LineaCarrito = {
    id_item: itemCompleto.id_item,
    id_producto: itemCompleto.id_producto,
    qr_code: itemCompleto.qr_code,
    talle: itemCompleto.talle ?? null,
    producto_nombre: prod?.nombre ?? '(producto sin nombre)',
    sku: prod?.sku ?? null,
    categoria_nombre: prod?.categoria?.nombre ?? null,
    precio_lista: snap.precio_lista,
    precio_final: snap.precio_final,
    desactualizado: snap.desactualizado,
    desglose: snap.desglose,
    advertencia: null,
  }

  return {
    ok: true,
    data: {
      item: {
        id_item: itemCompleto.id_item,
        id_producto: itemCompleto.id_producto,
        nombre_producto: prod?.nombre ?? '(producto sin nombre)',
        qr_code: itemCompleto.qr_code,
        sku: prod?.sku ?? null,
        talle: itemCompleto.talle ?? null,
        precio_actual: snap.precio_final,
      },
      linea,
    },
  }
}
