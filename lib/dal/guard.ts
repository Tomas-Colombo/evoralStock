import { AuthorizationError } from './errors'
import type { Session } from './session'

/**
 * Double-check gate required by spec REQ-AG-03 / REQ-AG-06:
 *   1. `tenant_modulo.habilitado = true` for the current tenant and module.
 *   2. `session.permisos[moduloCodigo]` contains `accion`.
 *
 * Fails closed on any missing piece:
 *   - `module-disabled`  → module row absent OR `habilitado = false`
 *   - `no-permission`    → module OK, role has no permission for `accion`
 *   - `no-session`       → session has no `rolId` at all
 *
 * MUST be called on every tenant-scoped route/handler/server-action BEFORE
 * any read or write. RLS is a defense in depth, not a substitute.
 *
 * Ambos chequeos son EN MEMORIA: `session.modulosHabilitados` y
 * `session.permisos` vienen cargados por `verifySession()` en el mismo
 * round-trip (`sp_session_context`, 00041). Antes el chequeo de módulo
 * habilitado era un query propio por cada layout de módulo.
 */
// Se mantiene `async` aunque ya no toque la DB: los ~35 call sites la
// esperan con `await` y no hay razón para tocarlos.
export async function requireModuleRole(
  session: Session,
  moduloCodigo: string,
  accion: string,
): Promise<void> {
  if (!session.rolId) {
    // Session verified but user has no role assigned yet — treat as
    // "no session" from a permissions standpoint. The UI should
    // redirect to an "awaiting-role" screen.
    throw new AuthorizationError('no-session')
  }

  if (!session.modulosHabilitados.includes(moduloCodigo)) {
    throw new AuthorizationError('module-disabled')
  }

  const acciones = session.permisos[moduloCodigo] ?? []
  if (!acciones.includes(accion)) {
    throw new AuthorizationError('no-permission')
  }
}

/**
 * Convenience helper for UI layers that need to gate a button/link
 * WITHOUT throwing (e.g. hide "Nuevo producto" when the role lacks
 * `crear`). Server-side only — DO NOT trust for actual writes.
 */
export function hasPermission(
  session: Session,
  moduloCodigo: string,
  accion: string,
): boolean {
  const acciones = session.permisos[moduloCodigo] ?? []
  return acciones.includes(accion)
}

/**
 * Checks if the current tenant has the module enabled and the user has
 * at least 'ver' permission for it. Used for rendering UI blocks.
 */
export function hasModuleAccess(
  session: Session,
  moduloCodigo: string,
  accion: string = 'ver',
): boolean {
  if (!session.modulosHabilitados.includes(moduloCodigo)) {
    return false
  }
  return hasPermission(session, moduloCodigo, accion)
}

/**
 * Indica si la sesión puede ver y seleccionar proveedores fuera de `/proveedores`
 * (consignaciones, rendiciones, ingresos, inventario, alta de producto y reglas).
 */
export function puedeVerProveedores(session: Session): boolean {
  return (
    hasModuleAccess(session, 'inventario', 'ver_proveedores') ||
    hasModuleAccess(session, 'consignaciones', 'ver') ||
    hasModuleAccess(session, 'rendiciones', 'ver') ||
    hasModuleAccess(session, 'cuenta_corriente', 'ver')
  )
}

/**
 * Indica si la sesión puede corregir costos ya cargados (DR-CORR-05). Hacen
 * falta los tres permisos: es la misma condición que exigen las Actions.
 */
export function puedeCorregirCostos(session: Session): boolean {
  return (['crear', 'cargar_costos', 'ver_costos'] as const).every((accion) =>
    hasModuleAccess(session, 'inventario', accion),
  )
}

/** Exige los tres permisos para actualizar precios junto con el costo (REQ-PRE-04). */
export function puedeActualizarPrecio(session: Session): boolean {
  return (
    hasModuleAccess(session, 'precios', 'editar') &&
    hasModuleAccess(session, 'inventario', 'ver_costos') &&
    hasModuleAccess(session, 'precios', 'ver_margenes')
  )
}

/**
 * Indica si la sesión puede ver el listado histórico y totales de ventas de
 * días anteriores. Sin `ventas.ver_historial`, solo ve las ventas de hoy y
 * puede buscar una venta puntual.
 */
export function puedeVerHistorialVentas(session: Session): boolean {
  return hasModuleAccess(session, 'ventas', 'ver_historial')
}

/**
 * Maps `AuthorizationError` to a stable HTTP-ish shape for Server Action
 * results (`{ ok: false, reason }`) and for `redirect()` targets in Server
 * Components. Callers decide what to do with the reason — this only
 * classifies it.
 */
export function classifyAuthError(error: unknown):
  | { kind: 'auth'; reason: AuthorizationError['reason'] }
  | { kind: 'unknown'; error: unknown } {
  if (error instanceof AuthorizationError) {
    return { kind: 'auth', reason: error.reason }
  }
  return { kind: 'unknown', error }
}
