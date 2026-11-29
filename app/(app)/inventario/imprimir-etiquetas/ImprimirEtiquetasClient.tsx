'use client'

import Link from 'next/link'
import { Button } from '@/components/ui/Button'
import { Etiqueta } from '@/components/etiquetas/Etiqueta'
import { calcularLayout } from '@/lib/etiquetas/layout'
import { mensajeDeError } from '@/lib/errores/mensajes'
import type { ItemParaEtiqueta } from '@/lib/dal/inventario/item'
import type { EtiquetaConfig, EtiquetaPlantilla } from '@/lib/dal/etiquetas/etiquetas'
import { SelectorPlantilla } from './SelectorPlantilla'

export interface PaginacionTandaClient {
  tandaActual: number
  totalTandas: number
  totalItems: number
  anteriorHref?: string | null
  siguienteHref?: string | null
}

/**
 * CSS de impresión.
 *
 * Está anclado a `[data-hoja-etiquetas]` y NO a `.grid`, que es una utility de
 * Tailwind usada en cuarenta y cinco archivos: la regla es global al documento
 * mientras esta página está montada, así que apuntarla a una utility significa
 * que el día que alguien ponga un `grid` en el shell o en un modal, la
 * impresión se rompe sin que nadie sepa por qué.
 *
 * Antes se ocultaba el shell con `visibility: hidden`, pero eso conserva el
 * espacio: en rollo, con páginas de 20 × 11 mm, la altura del sidebar y del
 * header se partía en decenas de páginas en blanco (17 páginas para 3
 * etiquetas). Ahora todo lo que no es la hoja ni un ancestro suyo va con
 * `display: none`, y a los ancestros se les saca padding, alto y overflow
 * para que el documento mida exactamente lo que miden las etiquetas.
 */
const cssImpresion = (reglaPage: string, impresoraTipo: string) => `
@media print {
  html, body {
    margin: 0;
    padding: 0;
    height: auto;
    min-height: 0;
    overflow: visible;
  }
  body *:not(:has([data-hoja-etiquetas])):not([data-hoja-etiquetas]):not([data-hoja-etiquetas] *) {
    display: none !important;
  }
  body *:has([data-hoja-etiquetas]) {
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
  [data-hoja-etiquetas] {
    position: relative;
    left: 0;
    top: 0;
    margin: 0;
  }
  @page { ${reglaPage} }
  ${
    impresoraTipo === 'rollo'
      ? `
    [data-etiqueta-wrap] {
      page-break-after: always;
      break-after: page;
    }
    [data-etiqueta-wrap]:last-child {
      page-break-after: auto;
      break-after: auto;
    }
  `
      : ''
  }
}
`

export function ImprimirEtiquetasClient({
  items,
  plantillas,
  plantillaSeleccionada,
  config,
  noEncontrados = [],
  recortadoEn = null,
  paginacion = null,
}: {
  items: ItemParaEtiqueta[]
  plantillas: EtiquetaPlantilla[]
  plantillaSeleccionada: EtiquetaPlantilla
  config: EtiquetaConfig
  noEncontrados?: string[]
  recortadoEn?: number | null
  paginacion?: PaginacionTandaClient | null
}) {
  const layout = calcularLayout({
    plantilla: plantillaSeleccionada,
    config,
    simbologia: config.metodo,
  })

  const tieneAvisoChico = layout.avisos.includes('etiqueta-chica-para-codigo')
  const puedeImprimir = layout.puedeImprimir && !tieneAvisoChico && items.length > 0

  return (
    <main className="flex-1 bg-white p-6 text-black">
      <div className="mx-auto max-w-5xl">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4 print:hidden">
          <div>
            <h1 className="font-display text-xl text-text">Impresión de etiquetas</h1>
            <p className="mt-0.5 font-mono text-xs text-muted">
              {plantillaSeleccionada.nombre} ({plantillaSeleccionada.ancho_mm} × {plantillaSeleccionada.alto_mm} mm) ·{' '}
              {config.impresora_tipo === 'rollo' ? 'Rollo continuo' : 'Hoja A4'} · Método: {config.metodo.toUpperCase()}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <SelectorPlantilla
              plantillas={plantillas}
              selectedId={plantillaSeleccionada.id_plantilla}
            />
            <Button onClick={() => window.print()} disabled={!puedeImprimir}>
              Imprimir ({items.length})
            </Button>
          </div>
        </div>

        {/* Regla operativa de pegado visible para el operador antes de imprimir */}
        <p className="mb-4 text-xs text-muted print:hidden">
          Pegá cada etiqueta en un artículo del mismo producto y variante; no importa en cuál.
        </p>

        {/* Navegación entre tandas cuando supera el tope */}
        {paginacion && paginacion.totalTandas > 1 && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-3 print:hidden">
            <span className="text-sm font-medium text-text">
              Tanda {paginacion.tandaActual} de {paginacion.totalTandas}
              <span className="ml-1 text-xs text-muted">({paginacion.totalItems} etiquetas en total)</span>
            </span>
            <div className="flex items-center gap-2">
              {paginacion.anteriorHref ? (
                <Link
                  href={paginacion.anteriorHref}
                  className="rounded border border-border px-3 py-1.5 text-xs font-semibold hover:bg-hover"
                >
                  ← Anterior
                </Link>
              ) : (
                <span className="cursor-not-allowed rounded border border-border px-3 py-1.5 text-xs text-muted opacity-50">
                  ← Anterior
                </span>
              )}
              {paginacion.siguienteHref ? (
                <Link
                  href={paginacion.siguienteHref}
                  className="rounded border border-border px-3 py-1.5 text-xs font-semibold hover:bg-hover"
                >
                  Siguiente →
                </Link>
              ) : (
                <span className="cursor-not-allowed rounded border border-border px-3 py-1.5 text-xs text-muted opacity-50">
                  Siguiente →
                </span>
              )}
            </div>
          </div>
        )}

        {/* Avisos de layout (etiqueta chica / no entra en hoja) */}
        {layout.avisos.map((aviso) => (
          <p
            key={aviso}
            role="alert"
            className="mb-3 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger print:hidden"
          >
            {mensajeDeError(aviso)}
          </p>
        ))}

        {/* Avisos de cantidad y no encontrados */}
        {recortadoEn !== null && (
          <p
            role="alert"
            className="mb-3 rounded-md border border-border bg-card-2 px-3 py-2 text-sm text-text print:hidden"
          >
            Se pidieron más etiquetas de las que entran en una tanda. Se imprimen las primeras{' '}
            {recortadoEn}; el resto va en otra hoja.
          </p>
        )}
        {noEncontrados.length > 0 && (
          <p
            role="alert"
            className="mb-3 rounded-md border border-border bg-card-2 px-3 py-2 text-sm text-text print:hidden"
          >
            {noEncontrados.length === 1
              ? 'Un código no corresponde a ningún ítem y queda sin etiqueta: '
              : `${noEncontrados.length} códigos no corresponden a ningún ítem y quedan sin etiqueta: `}
            <span className="font-mono text-xs">{noEncontrados.join(', ')}</span>
          </p>
        )}

        {/* Grilla u hoja de etiquetas */}
        <div
          data-hoja-etiquetas
          className={
            layout.impresoraTipo === 'hoja'
              ? 'grid items-start print:p-0'
              : 'flex flex-col items-start gap-4 print:gap-0 print:p-0'
          }
          style={
            layout.impresoraTipo === 'hoja'
              ? {
                  gridTemplateColumns: `repeat(${layout.columnas}, ${layout.anchoEtiquetaMm}mm)`,
                  gap: `${config.separacion_mm}mm`,
                }
              : undefined
          }
        >
          {items.map((item) => (
            <div
              key={item.qr_code}
              data-etiqueta-wrap
              style={
                layout.impresoraTipo === 'rollo'
                  ? { transform: `translate(${layout.offsets.xMm}mm, ${layout.offsets.yMm}mm)` }
                  : undefined
              }
              className={`break-inside-avoid ${layout.impresoraTipo === 'rollo' ? 'print:break-after-page' : ''}`}
            >
              <Etiqueta
                plantilla={plantillaSeleccionada}
                item={item}
                simbologia={config.metodo}
                tamanoCodigo={layout.tamanoCodigo}
                className="border border-gray-200 print:border-none"
              />
            </div>
          ))}
        </div>
      </div>

      <style
        dangerouslySetInnerHTML={{
          __html: cssImpresion(layout.reglaPage, layout.impresoraTipo),
        }}
      />
    </main>
  )
}
