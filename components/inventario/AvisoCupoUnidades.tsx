'use client'

import { avisoCupoUnidades } from '@/lib/inventario/dominio/limites'

/** Avisa cuando la carga se acerca al máximo de unidades por operación, llega o se pasa. */
export function AvisoCupoUnidades({ total, className = '' }: { total: number; className?: string }) {
  const mensaje = avisoCupoUnidades(total)
  if (!mensaje) return null
  return (
    <p role="status" className={`text-xs font-medium text-alerta-ink ${className}`}>
      {mensaje}
    </p>
  )
}
