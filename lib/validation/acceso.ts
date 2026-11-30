import { z } from 'zod'

const payloadParams = {
  error: (issue: z.core.$ZodRawIssue) =>
    issue.code === 'unrecognized_keys' ? 'campo-desconocido' : 'payload-invalido',
}

export const invitarUsuarioSchema = z.strictObject(
  {
    email: z
      .string('email-invalido')
      .transform((s) => s.trim().toLowerCase())
      .refine((s) => s.includes('@') && s.length >= 5, 'email-invalido'),
    nombreCompleto: z
      .string('nombre-corto')
      .transform((s) => s.trim())
      .refine((s) => s.length >= 2, 'nombre-corto'),
    idRol: z.string('rol-requerido').min(1, 'rol-requerido'),
    password: z.string('password-corto').min(8, 'password-corto'),
  },
  payloadParams,
)

export const restablecerClaveSchema = z.strictObject({
  idUsuario: z.string().uuid('payload-invalido'),
  password: z.string().min(8, 'password-corto').max(72, 'payload-invalido'),
})

export const eliminarUsuarioSchema = z.strictObject({
  idUsuario: z.string().uuid('payload-invalido'),
})

export type InvitarUsuarioPayload = z.infer<typeof invitarUsuarioSchema>
export type RestablecerClavePayload = z.infer<typeof restablecerClaveSchema>
