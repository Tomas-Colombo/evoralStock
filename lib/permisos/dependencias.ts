import { CATALOGO_PERMISOS } from '@/lib/types/administracion'

/**
 * Dependencias entre permisos: una acción que no se puede ejecutar sin otra.
 * Cada pantalla de un módulo exige `ver` para entrar (su layout llama a
 * `requireModuleRole(..., 'ver')`), así que crear, editar o cualquier permiso
 * específico sin `ver` quedaba tildado pero inservible. La misma tabla la usan
 * el editor (tilda y destilda en cascada) y la validación del servidor.
 */

export type PermisosRol = Partial<Record<string, readonly string[]>>
export interface RefPermiso {
  modulo: string
  accion: string
}

// Acciones del portal de revendedoras: el rol Revendedora las tiene sin
// `revendedoras.ver` (mismo criterio que scripts/provision-tenant.mts).
export const ACCIONES_PORTAL: Readonly<Record<string, readonly string[]>> = {
  revendedoras: ['ver_propio', 'vender'],
}

const DEPENDENCIAS_EXTRA: ReadonlyArray<{ si: RefPermiso; requiere: RefPermiso }> = [
  // D-CPC-05: cargar un costo sin poder verlo no tiene sentido.
  { si: { modulo: 'inventario', accion: 'cargar_costos' }, requiere: { modulo: 'inventario', accion: 'ver_costos' } },
  // El tablero de reportes es financiero: sin ver costos quedaba lleno de "Sin permiso".
  { si: { modulo: 'reportes', accion: 'ver' }, requiere: { modulo: 'inventario', accion: 'ver_costos' } },
]

function accionesDe(modulo: string): readonly string[] {
  return Object.hasOwn(CATALOGO_PERMISOS, modulo) ? CATALOGO_PERMISOS[modulo] : []
}

export function esAccionPortal(modulo: string, accion: string): boolean {
  return ACCIONES_PORTAL[modulo]?.includes(accion) ?? false
}

/** Permisos que una acción necesita directamente (sin seguir la cadena). */
export function requisitosDirectos(modulo: string, accion: string): RefPermiso[] {
  const requisitos: RefPermiso[] = []
  if (accion !== 'ver' && accionesDe(modulo).includes('ver') && !esAccionPortal(modulo, accion)) {
    requisitos.push({ modulo, accion: 'ver' })
  }
  for (const d of DEPENDENCIAS_EXTRA) {
    if (d.si.modulo === modulo && d.si.accion === accion) requisitos.push(d.requiere)
  }
  return requisitos
}

const tiene = (permisos: PermisosRol, ref: RefPermiso) =>
  permisos[ref.modulo]?.includes(ref.accion) ?? false

/**
 * Requisitos que faltan. Un requisito de un módulo que el tenant no tiene
 * habilitado no cuenta: no habría forma de cumplirlo.
 */
export function requisitosFaltantes(
  permisos: PermisosRol,
  modulosVisibles: readonly string[],
): Array<{ si: RefPermiso; falta: RefPermiso }> {
  const faltantes: Array<{ si: RefPermiso; falta: RefPermiso }> = []
  for (const [modulo, acciones] of Object.entries(permisos)) {
    if (!modulosVisibles.includes(modulo)) continue
    for (const accion of acciones ?? []) {
      for (const falta of requisitosDirectos(modulo, accion)) {
        if (modulosVisibles.includes(falta.modulo) && !tiene(permisos, falta)) {
          faltantes.push({ si: { modulo, accion }, falta })
        }
      }
    }
  }
  return faltantes
}

/**
 * Tilda o destilda un permiso respetando las dependencias: tildar suma lo que
 * la acción necesita; destildar saca lo que dependía de ella. Devuelve un
 * objeto nuevo y borra los módulos que quedan vacíos.
 */
export function marcarPermiso(
  permisos: Record<string, string[]>,
  objetivo: RefPermiso,
  marcado: boolean,
  modulosVisibles: readonly string[],
): Record<string, string[]> {
  const resultado: Record<string, string[]> = {}
  for (const [modulo, acciones] of Object.entries(permisos)) resultado[modulo] = [...acciones]

  const agregar = (ref: RefPermiso) => {
    if (!modulosVisibles.includes(ref.modulo) || tiene(resultado, ref)) return
    resultado[ref.modulo] = [...(resultado[ref.modulo] ?? []), ref.accion]
    for (const requisito of requisitosDirectos(ref.modulo, ref.accion)) agregar(requisito)
  }

  const quitar = (ref: RefPermiso) => {
    if (!tiene(resultado, ref)) return
    resultado[ref.modulo] = resultado[ref.modulo].filter((a) => a !== ref.accion)
    for (const [modulo, acciones] of Object.entries(resultado)) {
      for (const accion of acciones) {
        const depende = requisitosDirectos(modulo, accion).some(
          (r) => r.modulo === ref.modulo && r.accion === ref.accion,
        )
        if (depende) quitar({ modulo, accion })
      }
    }
  }

  if (marcado) agregar(objetivo)
  else quitar(objetivo)

  for (const modulo of Object.keys(resultado)) {
    if (resultado[modulo].length === 0) delete resultado[modulo]
  }
  return resultado
}
