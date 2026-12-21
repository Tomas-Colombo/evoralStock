import {
  excedeOperacion,
  MAX_UNIDADES_OPERACION,
  montoInvalido,
  unidadesInvalidas,
} from './limites'

/** Línea de remito tal como la manda la UI (cantidad + desglose por talle). */
export type LineaRemitoInput = {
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
export type LineaRemitoSp = {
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
export function normalizarLineasRemito(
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
