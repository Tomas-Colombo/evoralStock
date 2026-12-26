import 'server-only'

import type { Session } from '@/lib/dal/session'
import { hasModuleAccess } from '@/lib/dal/guard'
import { capacidades } from '@/lib/modulos/capacidades'

export type TipoBloqueFinanzas =
  | 'resultados'
  | 'flujo'
  | 'serie'
  | 'cobrar'
  | 'gastos'
  | 'mercaderia'
  | 'ranking'
  | 'proveedores'
  | 'revendedoras'

/**
 * REQ-APP-04: Mapeo de bloques a módulos y permisos requeridos para verlos
 */
export function bloquesVisibles(session: Session): TipoBloqueFinanzas[] {
  const cap = capacidades(session.modulosHabilitados)
  const visibles: TipoBloqueFinanzas[] = []

  // - resultados/flujo/serie/cobrar → módulo ventas
  if (hasModuleAccess(session, 'ventas', 'ver')) {
    visibles.push('resultados', 'flujo', 'serie', 'cobrar')
  }

  // - gastos → módulo gastos
  if (hasModuleAccess(session, 'gastos', 'ver')) {
    visibles.push('gastos')
  }

  // - mercaderia/ranking → módulo inventario
  if (hasModuleAccess(session, 'inventario', 'ver')) {
    visibles.push('mercaderia', 'ranking')
  }

  // - proveedores → consignación o cuenta corriente con su permiso respectivo
  const verConsignacion = cap.consignacionProveedor && hasModuleAccess(session, 'rendiciones', 'ver')
  const verCuentaCorriente = cap.cuentaCorriente && hasModuleAccess(session, 'cuenta_corriente', 'ver')
  if (verConsignacion || verCuentaCorriente) {
    visibles.push('proveedores')
  }

  // - revendedoras → módulo revendedoras
  if (hasModuleAccess(session, 'revendedoras', 'ver')) {
    visibles.push('revendedoras')
  }

  return visibles
}
