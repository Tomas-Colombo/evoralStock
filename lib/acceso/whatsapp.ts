import { normalizarTelefonoWhatsapp } from '@/lib/utils/telefono'

export function linkWhatsappAcceso(input: {
  telefono: string
  nombre: string
  email: string
  password: string
  urlIngreso: string
}): string | null {
  const numero = normalizarTelefonoWhatsapp(input.telefono)
  if (!numero) return null

  const texto = [
    `Hola ${input.nombre}, ya tenés tu acceso.`,
    `Ingresá en ${input.urlIngreso}`,
    `Email: ${input.email}`,
    `Contraseña temporal: ${input.password}`,
    'Apenas entres te vamos a pedir que la cambies.',
  ].join('\n')

  return `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`
}
