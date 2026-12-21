import 'server-only'

/**
 * Contrato de Server Actions del módulo Inventario: cada acción devuelve
 * `{ ok: true, ... }` o `{ ok: false, reason: string }`. Nunca tira al
 * cliente — atrapamos AuthorizationError y devolvemos su `reason`.
 */
export type ActionResult<T = unknown> = { ok: true; data?: T } | { ok: false; reason: string }
