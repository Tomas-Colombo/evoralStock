import type { z } from 'zod'

/** Extrae el slug de error del primer issue de Zod. */
export function extraerReasonZod(error: z.ZodError): string {
  return error.issues[0]?.message || 'payload-invalido'
}
