import { estadoCargoProveedor } from '@/lib/cuenta-corriente/dominio/estado-cargo'
import type {
  CargoImputadoProveedor,
  EstadoCargoProveedor,
  IngresoSinValorizarProveedor,
} from '@/lib/types/cuenta-corriente'
import type { Moneda } from '@/lib/types/moneda'

export type GrupoFacturaProveedor =
  | {
      tipo: 'saldo_inicial'
      clave: string
      fecha: string
      conResta: boolean
      cargo: CargoImputadoProveedor
    }
  | {
      tipo: 'sin_valorizar'
      clave: string
      fecha: string
      conResta: boolean
      ingreso: IngresoSinValorizarProveedor
    }
  | {
      tipo: 'factura'
      clave: string
      numeroRemito: string | null
      fecha: string
      fechaVencimiento: string | null
      moneda: Moneda
      conResta: boolean
      partes: CargoImputadoProveedor[]
      total: number
      pagado: number
      resta: number
      estado: EstadoCargoProveedor
    }

/**
 * Agrupa cargos por factura (mismo número de remito y moneda) e incluye
 * ingresos sin valorizar. Ordena primero los pendientes (con resta > 0 o sin
 * valorizar) de más viejo a más nuevo, y luego los pagados de más nuevo a más viejo.
 */
export function agruparCargos(
  cargos: CargoImputadoProveedor[],
  sinValorizar: IngresoSinValorizarProveedor[] = [],
): GrupoFacturaProveedor[] {
  const facturas = new Map<string, CargoImputadoProveedor[]>()
  const resultado: GrupoFacturaProveedor[] = []

  for (const c of cargos) {
    if (c.origen === 'saldo_inicial') {
      resultado.push({
        tipo: 'saldo_inicial',
        clave: `si::${c.id_cargo}`,
        fecha: c.fecha,
        conResta: c.resta > 0,
        cargo: c,
      })
      continue
    }
    const clave = c.numero_remito
      ? `remito::${c.numero_remito}::${c.moneda}`
      : `ingreso::${c.id_cargo}`
    const lista = facturas.get(clave)
    if (lista) lista.push(c)
    else facturas.set(clave, [c])
  }

  for (const [clave, partes] of facturas.entries()) {
    const primera = partes[0]
    const total = partes.reduce((a, p) => a + p.total, 0)
    const pagado = partes.reduce((a, p) => a + p.pagado, 0)
    const resta = partes.reduce((a, p) => a + p.resta, 0)
    const vencido = partes.some((p) => p.vencido)
    const estado = estadoCargoProveedor({
      resta,
      pagado,
      vencido,
      fecha_vencimiento: primera.fecha_vencimiento,
    })
    resultado.push({
      tipo: 'factura',
      clave,
      numeroRemito: primera.numero_remito,
      fecha: primera.fecha,
      fechaVencimiento: primera.fecha_vencimiento,
      moneda: primera.moneda,
      conResta: resta > 0,
      partes: [...partes].sort(
        (a, b) => (a.numero_parte ?? 1) - (b.numero_parte ?? 1),
      ),
      total,
      pagado,
      resta,
      estado,
    })
  }

  for (const ing of sinValorizar) {
    resultado.push({
      tipo: 'sin_valorizar',
      clave: `sv::${ing.id_ingreso}`,
      fecha: ing.fecha,
      conResta: true,
      ingreso: ing,
    })
  }

  return resultado.sort((a, b) => {
    if (a.conResta !== b.conResta) return a.conResta ? -1 : 1
    if (a.conResta) {
      // Pendientes: más viejo a más nuevo
      const cmp = a.fecha.localeCompare(b.fecha)
      return cmp !== 0 ? cmp : a.clave.localeCompare(b.clave)
    }
    // Pagados: más nuevo a más viejo
    const cmp = b.fecha.localeCompare(a.fecha)
    return cmp !== 0 ? cmp : a.clave.localeCompare(b.clave)
  })
}
