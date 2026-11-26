/**
 * wa.me exige el número en formato internacional, solo dígitos. Los
 * teléfonos se cargan como los dicta la gente ("11 5555-1234", "0351 15..."):
 * sin código de país se asume Argentina, y los móviles llevan el 9 después
 * del 54 para que WhatsApp los encuentre.
 */
export function normalizarTelefonoWhatsapp(telefono: string): string | null {
  let digitos = telefono.replace(/\D/g, '').replace(/^0+/, '')
  if (digitos.length === 10) digitos = `549${digitos}`
  else if (digitos.length === 12 && digitos.startsWith('54')) digitos = `549${digitos.slice(2)}`
  return digitos.length >= 10 && digitos.length <= 15 ? digitos : null
}

/**
 * Teléfono tal como se guarda desde cualquier formulario: con el 549 delante
 * para que el botón de WhatsApp funcione sin retocarlo. Un número que no se
 * puede normalizar (extranjero raro, fijo incompleto) se guarda como vino:
 * rechazarlo bloquearía un alta que antes pasaba. `undefined` se respeta
 * para que un patch sin teléfono no lo borre.
 */
export function normalizarTelefono(
  telefono: string | null | undefined,
): string | null | undefined {
  if (telefono === undefined) return undefined
  const limpio = telefono?.trim()
  if (!limpio) return null
  return normalizarTelefonoWhatsapp(limpio) ?? limpio
}
