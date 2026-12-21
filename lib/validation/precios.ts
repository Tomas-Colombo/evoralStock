import { z } from 'zod'

export const reglaIdSchema = z.strictObject({
  idRegla: z.uuid('payload-invalido'),
})

export type ReglaIdInput = z.infer<typeof reglaIdSchema>

export const resolverProductoCodigoSchema = z.strictObject({
  codigo: z.string().trim().min(1, 'payload-invalido').max(100, 'payload-invalido'),
})

export type ResolverProductoCodigoInput = z.infer<typeof resolverProductoCodigoSchema>
