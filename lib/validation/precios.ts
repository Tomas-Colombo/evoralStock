import { z } from 'zod'

export const reglaIdSchema = z.strictObject({
  idRegla: z.uuid('payload-invalido'),
})

export type ReglaIdInput = z.infer<typeof reglaIdSchema>

export {
  resolverProductoCodigoSchema,
  type ResolverProductoCodigoInput,
} from './inventario'
