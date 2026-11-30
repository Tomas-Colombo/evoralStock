import type { z } from 'zod'

export interface FalloValidacion {
  ok: false
  reason: string
  campo?: string
}

/**
 * Convierte un `ZodError` en una respuesta de falla estándar para Server Actions.
 * Devuelve el primer issue (`reason`) y, si `path[0]` es un string, el nombre
 * del campo (`campo`) para que la UI lo muestre sobre el `<Field>` correspondiente.
 */
export function falloDeValidacion(error: z.ZodError): FalloValidacion {
  const issue = error.issues[0]
  if (!issue) return { ok: false, reason: 'payload-invalido' }
  const campo = typeof issue.path[0] === 'string' ? issue.path[0] : undefined
  return campo
    ? { ok: false, reason: issue.message, campo }
    : { ok: false, reason: issue.message }
}
