import type { ReactNode } from 'react'

const BASE = {
  /** Bloques angostos (un número grande): entran tres por fila. */
  tercio: '*:basis-72',
  /** Bloques con tabla: entran dos por fila. */
  mitad: '*:basis-[26rem]',
} as const

/**
 * Fila que se reparte entre los bloques que haya. Con una grilla de columnas
 * fijas, un módulo apagado dejaba su lugar vacío.
 */
export function FilaBloques({
  ancho,
  children,
}: {
  ancho: keyof typeof BASE
  children: ReactNode
}) {
  return (
    <div className={`flex flex-wrap gap-6 empty:hidden *:min-w-0 *:grow ${BASE[ancho]}`}>
      {children}
    </div>
  )
}
