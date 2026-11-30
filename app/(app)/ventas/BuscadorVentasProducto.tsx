'use client'

import { useMemo, useState } from 'react'
import { BuscadorProductos, type SugerenciaProducto } from '@/components/inventario/BuscadorProductos'
import { QrScanner } from '@/components/inventario/QrScanner'
import { useFiltrosUrl, useValorSincronizado } from '@/components/filtros/useFiltrosUrl'
import { Button } from '@/components/ui/Button'
import { CameraIcon } from '@/components/ui/CameraIcon'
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
              <CameraIcon />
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
