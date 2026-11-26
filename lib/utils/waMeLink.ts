import { normalizarTelefonoWhatsapp } from './telefono'

/**
 * Builds a wa.me link (Planificacion.txt Etapa 3 §66 "botón wa.me").
 * Returns null when there is no phone number. Does NOT validate the
 * format — a supplier may have an odd number and wa.me still works.
 *
 * Pure/isomorphic: no Supabase, no `next/headers`, no `server-only`.
 * Safe to import from both Server and Client Components.
 */
export function waMeLink(
  telefono: string | null | undefined,
  texto?: string,
): string | null {
  if (!telefono) return null
  // Los teléfonos cargados antes de normalizar en los formularios siguen sin
  // el 549: se normalizan acá también, y el que no se puede queda como vino.
  const digits = normalizarTelefonoWhatsapp(telefono) ?? telefono.replace(/\D/g, '')
  if (digits.length < 6) return null
  const base = `https://wa.me/${digits}`
  return texto ? `${base}?text=${encodeURIComponent(texto)}` : base
}
