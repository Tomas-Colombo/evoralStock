'use client'

import { useMemo, useState } from 'react'
import { BuscadorProductos, type SugerenciaProducto } from '@/components/inventario/BuscadorProductos'
import { QrScanner } from '@/components/inventario/QrScanner'
import { useFiltrosUrl, useValorSincronizado } from '@/components/filtros/useFiltrosUrl'
import { Button } from '@/components/ui/Button'
import { CameraIcon } from '@/components/ui/CameraIcon'
import { Modal } from '@/components/ui/Modal'
import type { ProductoBuscadorItem } from '@/lib/dal/inventario/producto'
import { rankearProductos } from '@/lib/inventario/dominio/producto-match'

// Primera sugerencia: buscar el texto tal cual. BuscadorProductos elige la
// sugerencia resaltada con Enter, así que sin esta fila un N° de venta o un
// cliente que coincide con un SKU terminaba buscando el producto.
const TEXTO_LIBRE = '__texto-libre__'

/**
 * Buscador único de ventas puntuales. Enter (o la primera sugerencia) busca el
 * texto por N° de venta, cliente y código QR/SKU; elegir un producto busca las
 * ventas que lo incluyen; la cámara manda el QR leído como texto. Todo viaja
 * por URL para que la resolución ocurra en el servidor.
 */
export function BuscadorVentas({
  productos,
  valorInicial,
  hayBusqueda,
}: {
  productos: ProductoBuscadorItem[]
  valorInicial: string
  hayBusqueda: boolean
}) {
  const { aplicar, pendiente } = useFiltrosUrl()
  const [texto, setTexto] = useValorSincronizado(valorInicial)
  const [camaraOpen, setCamaraOpen] = useState(false)

  const sugerencias = useMemo<SugerenciaProducto[]>(() => {
    const limpio = texto.trim()
    if (!limpio) return []
    return [
      { id: TEXTO_LIBRE, nombre: `Buscar “${limpio}”`, detalle: 'N° de venta, cliente, SKU o QR' },
      ...rankearProductos(productos, limpio).map((p) => ({
        id: p.id_producto,
        nombre: p.nombre,
        sku: p.sku,
      })),
    ]
  }, [productos, texto])

  function buscarTexto(valor: string) {
    const limpio = valor.trim()
    if (!limpio) return
    setTexto(limpio)
    aplicar({ q: limpio, producto: null, talle: null })
  }

  function elegir(s: SugerenciaProducto) {
    if (s.id === TEXTO_LIBRE) {
      buscarTexto(texto)
      return
    }
    setTexto(s.nombre)
    aplicar({ q: null, producto: s.id, talle: null })
  }

  function limpiar() {
    setTexto('')
    aplicar({ q: null, producto: null, talle: null })
  }

  return (
    <>
      <BuscadorProductos
        id="ventas-buscador"
        label="Buscar venta"
        placeholder="N° de venta, cliente, producto, SKU o QR"
        value={texto}
        onChange={setTexto}
        sugerencias={sugerencias}
        onElegir={elegir}
        onSubmit={buscarTexto}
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
              <CameraIcon />
            </Button>
            {hayBusqueda && (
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
            buscarTexto(code)
          }}
          onClose={() => setCamaraOpen(false)}
        />
      </Modal>
    </>
  )
}
