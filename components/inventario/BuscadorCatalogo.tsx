'use client'

import { useMemo, type ReactNode } from 'react'
import { BuscadorProductos, type SugerenciaProducto } from '@/components/inventario/BuscadorProductos'
import { EscanearCodigoButton } from '@/components/inventario/EscanearCodigoButton'
import { Button } from '@/components/ui/Button'
import type { ProductoBuscadorItem } from '@/lib/dal/inventario/producto'
import { rankearProductos } from '@/lib/inventario/dominio/producto-match'

export function BuscadorCatalogo({
  id,
  hint,
  catalogo,
  value,
  onChange,
  onFiltrar,
  onCodigo,
  disabled = false,
  children,
}: {
  id: string
  hint: string
  catalogo: ProductoBuscadorItem[]
  value: string
  onChange: (texto: string) => void
  onFiltrar: (texto: string) => void
  onCodigo: (codigo: string) => void
  disabled?: boolean
  children?: ReactNode
}) {
  const sugerencias = useMemo<SugerenciaProducto[]>(
    () =>
      rankearProductos(catalogo, value).map((p) => ({
        id: p.id_producto,
        nombre: p.nombre,
        sku: p.sku,
      })),
    [catalogo, value],
  )

  return (
    <BuscadorProductos
      id={id}
      label="Buscar producto"
      hint={hint}
      placeholder="Buscar por nombre, SKU o QR"
      value={value}
      onChange={onChange}
      sugerencias={sugerencias}
      onElegir={(s) => {
        onChange(s.nombre)
        onFiltrar(s.nombre)
      }}
      onSubmit={onCodigo}
      disabled={disabled}
      actions={
        <>
          <EscanearCodigoButton onCodigo={onCodigo} disabled={disabled} />
          {children}
          <Button
            type="button"
            variant="neutral"
            onClick={() => onFiltrar(value)}
            disabled={disabled}
            className="shrink-0"
          >
            Aplicar
          </Button>
        </>
      }
    />
  )
}
