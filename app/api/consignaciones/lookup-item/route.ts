import { NextResponse, type NextRequest } from 'next/server'
import { AuthorizationError } from '@/lib/dal/errors'
import { hasModuleAccess, requireModuleRole } from '@/lib/dal/guard'
import { proyectarLookupConsignacionItem } from '@/lib/inventario/dominio/proyeccion-costos'
import { verifySession } from '@/lib/dal/session'
import { resolverCodigo } from '@/lib/dal/inventario/codigo'
import { getProveedorDeIngreso } from '@/lib/dal/inventario/ingreso'
import { getProductoConCategoria } from '@/lib/dal/inventario/producto'
import { itemEnConsignacionPendiente } from '@/lib/dal/consignaciones/consignacion'
import { getReservasActivasDeItems } from '@/lib/dal/reservas/reserva'

/**
 * GET /api/consignaciones/lookup-item?qr=<code>&id_proveedor=<uuid>
 *
 * Endpoint específico para el carrito de nueva consignación:
 *   - Chequea que el item exista y esté disponible.
 *   - Chequea que sea tipo_ingreso='consignacion' (§L26).
 *   - Chequea que venga del proveedor pasado.
 *   - Chequea que NO tenga ya un consignacion_detalle 'pendiente'.
 *   - Chequea que NO esté en reserva activa.
 *
 * Read-only. La transacción real es sp_agregar_item_consignacion.
 */
export async function GET(req: NextRequest) {
  let session
  try {
    session = await verifySession()
    if (session.idRevendedora) {
      throw new AuthorizationError('no-permission')
    }
    await requireModuleRole(session, 'consignaciones', 'ver')
  } catch (e) {
    if (e instanceof AuthorizationError) {
      return NextResponse.json({ ok: false, reason: e.reason }, { status: 401 })
    }
    throw e
  }

  const code = (req.nextUrl.searchParams.get('code') || req.nextUrl.searchParams.get('qr'))?.trim()
  const idProveedor = req.nextUrl.searchParams.get('id_proveedor')?.trim()

  if (!code) return NextResponse.json({ ok: false, reason: 'qr-vacio' }, { status: 400 })
  if (!idProveedor)
    return NextResponse.json({ ok: false, reason: 'proveedor-vacio' }, { status: 400 })

  const resuelto = await resolverCodigo(code)
  const item = resuelto?.tipo === 'item' ? resuelto.item : null
  if (!item) return NextResponse.json({ ok: false, reason: 'item-not-found' })
  if (item.estado_item !== 'disponible') {
    return NextResponse.json({
      ok: false,
      reason: 'item-no-disponible',
      estado: item.estado_item,
    })
  }
  if (item.tipo_ingreso !== 'consignacion') {
    return NextResponse.json({
      ok: false,
      reason: 'item-no-es-consignacion',
      tipo_ingreso: item.tipo_ingreso,
    })
  }

  try {
    // Verificar proveedor del item vía último ingreso.
    const idProveedorIngreso = item.id_ingreso
      ? await getProveedorDeIngreso(item.id_ingreso)
      : null

    if (!idProveedorIngreso || idProveedorIngreso !== idProveedor) {
      return NextResponse.json({ ok: false, reason: 'item-otro-proveedor' })
    }

    // Chequeo consignación pendiente
    if (await itemEnConsignacionPendiente(item.id_item)) {
      return NextResponse.json({
        ok: false,
        reason: 'item-ya-en-consignacion-pendiente',
      })
    }

    // Chequeo reserva activa
    const reservas = await getReservasActivasDeItems([item.id_item])
    if (reservas.has(item.id_item)) {
      return NextResponse.json({ ok: false, reason: 'item-en-reserva' })
    }

    // Producto para mostrar
    const producto = await getProductoConCategoria(item.id_producto)

    const puedeVerCostos = session ? hasModuleAccess(session, 'inventario', 'ver_costos') : false
    return NextResponse.json({
      ok: true,
      item: proyectarLookupConsignacionItem(
        {
          id_item: item.id_item,
          qr_code: item.qr_code,
          producto_nombre: producto?.nombre ?? '(sin nombre)',
          sku: producto?.sku ?? null,
          categoria_nombre: producto?.categoria?.nombre ?? null,
          costo_ingreso: item.costo_ingreso != null ? Number(item.costo_ingreso) : null,
          fecha_ingreso: item.fecha_ingreso,
        },
        puedeVerCostos,
      ),
    })
  } catch {
    return NextResponse.json({ ok: false, reason: 'error-consulta' }, { status: 500 })
  }
}
