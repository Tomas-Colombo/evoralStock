/**
 * CSS para que `window.print()` imprima SOLO la hoja marcada con `atributo`
 * (un `data-*`, no una utility de Tailwind: la regla es global al documento, y
 * apuntarla a `.grid` rompería la impresión el día que alguien use un `grid`
 * en el shell).
 *
 * El shell no se oculta con `visibility: hidden` porque eso conserva el
 * espacio: en rollo, con páginas de 20 × 11 mm, la altura del sidebar y del
 * header se partía en decenas de páginas en blanco (17 páginas para 3
 * etiquetas). Todo lo que no es la hoja ni un ancestro suyo va con
 * `display: none`, y a los ancestros se les saca padding, alto y overflow para
 * que el documento mida exactamente lo que mide la hoja.
 */
export function cssAislarHoja(atributo: string, reglaPage: string, extra = ''): string {
  return `
@media print {
  html, body {
    margin: 0;
    padding: 0;
    height: auto;
    min-height: 0;
    overflow: visible;
  }
  body *:not(:has([${atributo}])):not([${atributo}]):not([${atributo}] *) {
    display: none !important;
  }
  body *:has([${atributo}]) {
    display: block !important;
    position: static !important;
    margin: 0 !important;
    padding: 0 !important;
    width: auto !important;
    max-width: none !important;
    height: auto !important;
    min-height: 0 !important;
    overflow: visible !important;
    transform: none !important;
  }
  [${atributo}] {
    position: relative;
    left: 0;
    top: 0;
    margin: 0;
  }
  @page { ${reglaPage} }
  ${extra}
}
`
}
