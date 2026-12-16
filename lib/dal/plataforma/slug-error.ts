import 'server-only'

export type MutationResult<T = void> =
  | ({ ok: true } & (T extends void ? object : { data: T }))
  | { ok: false; reason: string }

/**
 * Traduce un error retornado por Postgres/PostgREST en un slug kebab-case
 * reconocido por el catálogo de errores, sin exponer volcados internos ni mensajes crudos.
 */
export function extraerSlugError(error: unknown): string {
  if (!error) return 'error-desconocido'
  const errObj = typeof error === 'object' ? (error as Record<string, unknown>) : null
  const msg = typeof errObj?.message === 'string' ? errObj.message : String(error)
  const code = typeof errObj?.code === 'string' ? errObj.code : ''

  if (code === '42501' || msg.includes('no-permission') || msg.includes('permission denied')) {
    return 'no-permission'
  }

  // Quitar prefijo sp_ o funciones si vinieran en el mensaje
  const cleaned = msg.replace(/^.*(?:sp_[a-zA-Z0-9_]+):\s*/, '').trim()
  const candidate = cleaned.split(/[:\n]/)[0]?.trim().toLowerCase() || ''
  const valido = /^[a-z0-9-]+$/

  if (candidate && valido.test(candidate)) {
    return candidate
  }

  const slugsConocidos = [
    'tenant-inexistente',
    'monto-invalido',
    'periodo-invalido',
    'concepto-invalido',
    'fecha-invalida',
    'medio-pago-invalido',
    'tipo-movimiento-invalido',
    'movimiento-inexistente',
    'movimiento-ya-anulado',
    'paquete-invalido',
    'subdominio-en-uso',
    'email-en-uso',
    'subdominio-invalido',
    'estado-invalido',
    'usuario-invalido',
    'nombre-invalido',
    'permisos-no-objeto',
    'modulo-nucleo',
    'modulo-con-estado-vivo',
    'modulo-desconocido',
    'no-permission',
  ]
  for (const slug of slugsConocidos) {
    if (msg.includes(slug)) return slug
  }

  return 'error-desconocido'
}
