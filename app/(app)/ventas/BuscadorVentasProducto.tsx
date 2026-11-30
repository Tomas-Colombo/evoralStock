'use client'

import { useMemo, useState } from 'react'
import { BuscadorProductos, type SugerenciaProducto } from '@/components/inventario/BuscadorProductos'
import { QrScanner } from '@/components/inventario/QrScanner'
import { useFiltrosUrl, useValorSincronizado } from '@/components/filtros/useFiltrosUrl'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import type { ProductoBuscadorItem } from '@/lib/dal/inventario/producto'
import { rankearProductos } from '@/lib/inventario/producto-match'

/**
 * Buscador puntual de ventas por producto, SKU (con o sin talle) o QR.
 * Reutiliza `BuscadorProductos` y `QrScanner` y sincroniza el filtro vía URL
 * para que la resolución de código y la consulta ocurran en el servidor.
 */
export function BuscadorVentasProducto({
  productos,
  valorInicial,
  hayFiltroProducto,
}: {
  productos: ProductoBuscadorItem[]
  valorInicial: string
  hayFiltroProducto: boolean
}) {
  const { aplicar, pendiente } = useFiltrosUrl()
  const [texto, setTexto] = useValorSincronizado(valorInicial)
  const [camaraOpen, setCamaraOpen] = useState(false)

  const sugerencias = useMemo<SugerenciaProducto[]>(
    () =>
      rankearProductos(productos, texto).map((p) => ({
        id: p.id_producto,
        nombre: p.nombre,
        sku: p.sku,
      })),
    [productos, texto],
  )

  function elegirSugerencia(s: SugerenciaProducto) {
    setTexto(s.nombre)
    aplicar({
      q: null,
      item: null,
      producto: s.id,
      talle: null,
      codigo: null,
    })
  }

  function enviarCodigo(codigo: string) {
    const limpio = codigo.trim()
    if (!limpio) return
    setTexto(limpio)
    aplicar({
      q: null,
      item: null,
      producto: null,
      talle: null,
      codigo: limpio,
    })
  }

  function limpiar() {
    setTexto('')
    aplicar({
      item: null,
      producto: null,
      talle: null,
      codigo: null,
    })
  }

  return (
    <>
      <BuscadorProductos
        id="ventas-buscador-producto"
        label="Producto o QR"
        placeholder="Nombre, SKU (ej: REM-0007-M) o QR"
        value={texto}
        onChange={setTexto}
        sugerencias={sugerencias}
        onElegir={elegirSugerencia}
        onSubmit={enviarCodigo}
        disabled={pendiente}
        actions={
          <>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setCamaraOpen(true)}
              aria-label="Escanear código con cámara"
              title="Escanear código con cámara"
            >
              <svg aria-hidden viewBox="0 0 16 16" fill="none" className="h-4 w-4">
                <path
                  d="M2 5.5A1.5 1.5 0 0 1 3.5 4h1.3l1-1.5h4.4l1 1.5h1.3A1.5 1.5 0 0 1 14 5.5v6a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5v-6Z"
                  stroke="currentColor"
                  strokeWidth="1.3"
                  strokeLinejoin="round"
                />
                <circle cx="8" cy="8.5" r="2.25" stroke="currentColor" strokeWidth="1.3" />
              </svg>
            </Button>
            {hayFiltroProducto && (
              <Button type="button" variant="ghost" onClick={limpiar} disabled={pendiente}>
                Limpiar
              </Button>
            )}
          </>
        }
      />

      <Modal open={camaraOpen} title="Escanear código" onClose={() => setCamaraOpen(false)}>
        <QrScanner
          onDetected={(code) => {
            setCamaraOpen(false)
            enviarCodigo(code)
          }}
          onClose={() => setCamaraOpen(false)}
        />
      </Modal>
    </>
  )
}
