import 'server-only'

export type ActionResult<T = unknown> = { ok: true; data?: T } | { ok: false; reason: string }

export type Guarded =
  | { ok: true; tenantId: string; userId: string }
  | { ok: false; error: string }
