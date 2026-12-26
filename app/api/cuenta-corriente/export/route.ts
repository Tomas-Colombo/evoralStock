import { NextResponse, type NextRequest } from 'next/server'
import {
  ESTADO_CARGO_LABEL,
  estadoCargoProveedor,
} from '@/lib/cuenta-corriente/dominio/estado-cargo'
import {
  listCargosImputadosProveedor,
  listIngresosSinValorizarProveedor,
} from '@/lib/dal/cuenta-corriente/cargo'
import { listPagosProveedor } from '@/lib/dal/cuenta-corriente/pago'
import { listProveedoresCuentaCorrientePaginado } from '@/lib/dal/cuenta-corriente/resumen'
import { AuthorizationError } from '@/lib/dal/errors'
import { requireModuleRole } from '@/lib/dal/guard'
import { getProveedor } from '@/lib/dal/inventario/proveedor'
import { verifySession } from '@/lib/dal/session'
import { construirLibroExcel } from '@/lib/export/excel'
import {
  MEDIO_PAGO_PROVEEDOR_LABEL,
  type FiltroCuentaCorriente,
  type ProveedorCuentaCorrienteAgrupado,
} from '@/lib/types/cuenta-corriente'

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function parseFiltro(raw: string | null): FiltroCuentaCorriente {
  if (raw === 'con_deuda' || raw === 'vencidos') return raw
  return 'todos'
}

export async function GET(req: NextRequest) {
  let session: Awaited<ReturnType<typeof verifySession>>
  try {
    session = await verifySession()
    if (session.idRevendedora) {
      throw new AuthorizationError('no-permission')
    }
    await requireModuleRole(session, 'cuenta_corriente', 'ver')
  } catch (e) {
    if (e instanceof AuthorizationError) {
      const status =
        e.reason === 'no-permission' || e.reason === 'module-disabled'
          ? 403
          : 401
      return NextResponse.json({ ok: false, reason: e.reason }, { status })
    }
    throw e
  }

  const params = req.nextUrl.searchParams
  const idProveedor = params.get('idProveedor')?.trim() || null

  if (idProveedor) {
    if (!UUID_RE.test(idProveedor)) {
      return NextResponse.json(
        { ok: false, reason: 'proveedor-not-found' },
        { status: 404 },
      )
    }
    const proveedor = await getProveedor(idProveedor)
    if (!proveedor) {
      return NextResponse.json(
        { ok: false, reason: 'proveedor-not-found' },
        { status: 404 },
      )
    }

    const [cargos, sinValorizar, pagos] = await Promise.all([
      listCargosImputadosProveedor(idProveedor),
      listIngresosSinValorizarProveedor(idProveedor),
      listPagosProveedor(idProveedor),
    ])

    const filasCargos = [
      ...sinValorizar.map((ing) => ({
        comprobante: ing.numero_remito
          ? `Remito ${ing.numero_remito}${ing.numero_parte ? ` · Parte ${ing.numero_parte}` : ''}`
          : 'Ingreso sin remito',
        fecha: ing.fecha,
        vencimiento: ing.fecha_vencimiento ?? null,
        moneda: ing.moneda ?? '',
        total: null,
        pagado: null,
        resta: null,
        estado: ESTADO_CARGO_LABEL.falta_costo,
      })),
      ...cargos.map((c) => {
        const estado = estadoCargoProveedor(c)
        const comprobante =
          c.origen === 'saldo_inicial'
            ? 'Saldo inicial'
            : `Remito ${c.numero_remito ?? 'S/N'}${c.numero_parte ? ` · Parte ${c.numero_parte}` : ''}`
        return {
          comprobante,
          fecha: c.fecha,
          vencimiento: c.fecha_vencimiento ?? null,
          moneda: c.moneda,
          total: c.total,
          pagado: c.pagado,
          resta: c.resta,
          estado: ESTADO_CARGO_LABEL[estado],
        }
      }),
    ]

    const filasPagos = pagos.map((p) => ({
      fecha: p.fecha,
      moneda_deuda: p.moneda_deuda,
      moneda_entrega: p.moneda_entrega,
      monto_entrega: p.monto_entrega,
      cotizacion: p.cotizacion,
      monto_aplicado: p.monto_aplicado,
      monto_ars: p.monto_ars,
      medio_pago: MEDIO_PAGO_PROVEEDOR_LABEL[p.medio_pago] ?? p.medio_pago,
      referencia: p.referencia ?? '',
      estado: p.anulado ? 'Anulado' : 'Vigente',
      motivo_anulacion: p.motivo_anulacion ?? '',
    }))

    const libro = await construirLibroExcel({
      titulo: `Cuenta corriente — ${proveedor.nombre}`,
      hojas: [
        {
          nombre: 'Cargos',
          columnas: [
            { clave: 'comprobante', titulo: 'Comprobante', tipo: 'texto' },
            { clave: 'fecha', titulo: 'Fecha', tipo: 'fecha' },
            { clave: 'vencimiento', titulo: 'Vencimiento', tipo: 'fecha' },
            { clave: 'moneda', titulo: 'Moneda', tipo: 'texto' },
            { clave: 'total', titulo: 'Total', tipo: 'decimal' },
            { clave: 'pagado', titulo: 'Pagado', tipo: 'decimal' },
            { clave: 'resta', titulo: 'Resta', tipo: 'decimal' },
            { clave: 'estado', titulo: 'Estado', tipo: 'texto' },
          ],
          filas: filasCargos,
        },
        {
          nombre: 'Pagos',
          columnas: [
            { clave: 'fecha', titulo: 'Fecha', tipo: 'fecha' },
            { clave: 'moneda_deuda', titulo: 'Moneda deuda', tipo: 'texto' },
            { clave: 'moneda_entrega', titulo: 'Moneda entrega', tipo: 'texto' },
            { clave: 'monto_entrega', titulo: 'Monto entregado', tipo: 'decimal' },
            { clave: 'cotizacion', titulo: 'Cotización', tipo: 'decimal' },
            { clave: 'monto_aplicado', titulo: 'Aplicado', tipo: 'decimal' },
            { clave: 'monto_ars', titulo: 'Equivalente ARS', tipo: 'decimal' },
            { clave: 'medio_pago', titulo: 'Medio', tipo: 'texto' },
            { clave: 'referencia', titulo: 'Referencia', tipo: 'texto' },
            { clave: 'estado', titulo: 'Estado', tipo: 'texto' },
            { clave: 'motivo_anulacion', titulo: 'Motivo anulación', tipo: 'texto' },
          ],
          filas: filasPagos,
        },
      ],
    })

    return new NextResponse(libro, {
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="cuenta_corriente_${idProveedor}.xlsx"`,
        'Cache-Control': 'no-store',
      },
    })
  }

  const busqueda = params.get('q')?.trim() ?? ''
  const filtro = parseFiltro(params.get('filtro'))

  const todos: ProveedorCuentaCorrienteAgrupado[] = []
  const lote = 100
  let desplazamiento = 0
  while (true) {
    const { items, total } = await listProveedoresCuentaCorrientePaginado({
      busqueda,
      filtro,
      limite: lote,
      desplazamiento,
    })
    todos.push(...items)
    if (items.length < lote || todos.length >= total) break
    desplazamiento += lote
  }

  const filas = todos.flatMap((p) =>
    p.saldos.map((s) => ({
      proveedor: p.nombre,
      estado_proveedor: p.activo ? 'Activo' : 'De baja',
      moneda: s.moneda,
      saldo: s.saldo,
      vencido: s.vencido,
      sin_valorizar: s.sin_valorizar,
    })),
  )

  const libro = await construirLibroExcel({
    titulo: 'Cuenta corriente con proveedores',
    hojas: [
      {
        nombre: 'Proveedores',
        columnas: [
          { clave: 'proveedor', titulo: 'Proveedor', tipo: 'texto' },
          { clave: 'estado_proveedor', titulo: 'Estado', tipo: 'texto' },
          { clave: 'moneda', titulo: 'Moneda', tipo: 'texto' },
          { clave: 'saldo', titulo: 'Saldo', tipo: 'decimal' },
          { clave: 'vencido', titulo: 'Vencido', tipo: 'decimal' },
          { clave: 'sin_valorizar', titulo: 'Sin valorizar', tipo: 'numero' },
        ],
        filas,
      },
    ],
  })

  return new NextResponse(libro, {
    headers: {
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="cuenta_corriente_proveedores.xlsx"',
      'Cache-Control': 'no-store',
    },
  })
}
