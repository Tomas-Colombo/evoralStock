import type { Moneda } from '@/lib/types/moneda'
import { partesMonto } from '@/lib/utils/moneda'

export interface MontoDeColumna {
  valor: number
  moneda?: Moneda
}

/** Slot widths, in characters, shared by every amount of one column. */
export interface AnchoMontos {
  /** Sign plus currency symbol: `$`, `-$`, `US$`, `-US$`. */
  prefijo: number
  numero: number
}

/**
 * Measures a column once, from the amounts it is going to show, so negatives
 * and dollars take room only where there are some.
 */
export function anchoMontos(montos: readonly MontoDeColumna[]): AnchoMontos {
  const ancho: AnchoMontos = { prefijo: 1, numero: 1 }
  for (const { valor, moneda = 'ARS' } of montos) {
    const partes = partesMonto(valor, moneda)
    ancho.prefijo = Math.max(ancho.prefijo, partes.signo.length + partes.simbolo.length)
    ancho.numero = Math.max(ancho.numero, partes.numero.length)
  }
  return ancho
}

/**
 * Amount inside a right-aligned column: every `$` falls on one vertical line,
 * the one in `US$` included; "US" and the minus sign stick out to its left. With
 * plain right-aligned text the symbol lands wherever the number's length leaves it.
 *
 * Widths are in `ch`, so the font is always mono, and every amount of a column
 * must share the same font size.
 */
export function MontoColumna({
  valor,
  moneda = 'ARS',
  ancho,
  className = '',
}: MontoDeColumna & { ancho: AnchoMontos; className?: string }) {
  const { signo, simbolo, numero } = partesMonto(valor, moneda)
  return (
    <span className={`inline-block whitespace-pre font-mono ${className}`}>
      <span className="inline-block text-right" style={{ width: `${ancho.prefijo}ch` }}>
        {`${signo}${simbolo}`}
      </span>{' '}
      <span className="inline-block text-right" style={{ width: `${ancho.numero}ch` }}>
        {numero}
      </span>
    </span>
  )
}
